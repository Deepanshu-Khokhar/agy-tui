import { afterEach, expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, rm, symlink, unlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { MAX_WORKSPACE_FILES, WorkspaceFilesError, isSafeRelativePath, listWorkspaceFiles } from "../src/workspace-files"

const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

async function temp(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "agy-workspace-files-"))
  dirs.push(dir)
  return dir
}

async function put(root: string, rel: string, body = "x"): Promise<void> {
  await mkdir(dirname(join(root, rel)), { recursive: true })
  await writeFile(join(root, rel), body)
}

async function git(root: string, ...args: string[]): Promise<void> {
  const proc = Bun.spawn(["git", ...args], { cwd: root, stdout: "ignore", stderr: "ignore" })
  expect(await proc.exited).toBe(0)
}

async function hasGit(): Promise<boolean> {
  try {
    return (await Bun.spawn(["git", "--version"], { stdout: "ignore", stderr: "ignore" }).exited) === 0
  } catch {
    return false
  }
}

async function repo(): Promise<string> {
  const root = await temp()
  await git(root, "init", "-q")
  return root
}

test("isSafeRelativePath rejects escapes, dot segments, skipped names and control characters", () => {
  for (const ok of ["a.txt", "src/index.ts", "sub/deep/f.ts", "spaced name.ts"]) expect(isSafeRelativePath(ok)).toBe(true)
  for (const bad of [
    "", "/etc/passwd", "C:\\x", "../x", "a/../b", "./a", "a/./b", ".env", "a/.git/config",
    "node_modules/x", "dist/a.js", "a\nb", "a\u0000b", "a\u007fb", "a\u009bb", "x:y",
  ]) expect(isSafeRelativePath(bad)).toBe(false)
})

test("non-Git root lists visible regular files and skips dotdirs, deps, builds and symlinks", async () => {
  const root = await temp()
  await put(root, "alpha.txt")
  await put(root, "nested/beta.ts")
  await put(root, ".hidden/secret.txt")
  await put(root, "node_modules/pkg/i.js")
  await put(root, "dist/bundle.js")
  await symlink(join(root, "nested"), join(root, "link-dir"))
  await symlink(join(root, "alpha.txt"), join(root, "link-file"))
  const result = await listWorkspaceFiles(root)
  expect(result).toEqual({ paths: ["alpha.txt", "nested/beta.ts"], truncated: false })
})

test("Git worktree respects ignore rules and nested cwd relative paths", async () => {
  if (!(await hasGit())) return
  const root = await repo()
  await put(root, ".gitignore", "ignored.txt\n*.log\n")
  await put(root, "tracked.ts")
  await put(root, "untracked.md")
  await put(root, "ignored.txt")
  await put(root, "sub/keep.ts")
  await put(root, "sub/noisy.log")
  expect((await listWorkspaceFiles(root)).paths).toEqual(["sub/keep.ts", "tracked.ts", "untracked.md"])
  expect((await listWorkspaceFiles(join(root, "sub"))).paths).toEqual(["keep.ts"])
})

test("Git regression: deleted tracked files are dropped", async () => {
  if (!(await hasGit())) return
  const root = await repo()
  await put(root, "gone.txt")
  await put(root, "kept.txt")
  await git(root, "add", "gone.txt", "kept.txt")
  await unlink(join(root, "gone.txt"))
  expect((await listWorkspaceFiles(root)).paths).toEqual(["kept.txt"])
})

test("Git regression: tracked symlinks and files behind a tracked symlinked parent are dropped", async () => {
  if (!(await hasGit())) return
  const root = await repo()
  await put(root, "real/file.txt")
  await put(root, "ok.txt")
  await symlink(join(root, "real", "file.txt"), join(root, "file-link"))
  await symlink(join(root, "real"), join(root, "dir-link"))
  await git(root, "add", "real/file.txt", "ok.txt", "file-link", "dir-link")
  await put(root, "replaced/outside.txt")
  await git(root, "add", "replaced/outside.txt")
  const outside = await temp()
  await put(outside, "outside.txt")
  await rm(join(root, "replaced"), { recursive: true })
  await symlink(outside, join(root, "replaced"))
  const paths = (await listWorkspaceFiles(root)).paths
  expect(paths).toEqual(["ok.txt", "real/file.txt"])
  expect(paths.some(p => p.startsWith("dir-link/") || p === "file-link")).toBe(false)
})

test("Git regression: newline or control-character names are rejected, never stripped into false paths", async () => {
  if (!(await hasGit())) return
  const root = await repo()
  await put(root, "ok.txt")
  await put(root, "weird\nname.txt")
  await put(root, "ctl\u0001name.txt")
  await put(root, "bell\u007fname.txt")
  const paths = (await listWorkspaceFiles(root)).paths
  expect(paths).toEqual(["ok.txt"])
  expect(paths.some(p => p.includes("weirdname") || p.includes("ctlname"))).toBe(false)
})

test("Git regression: a git failure inside a worktree fails closed, not an unignored walk", async () => {
  if (!(await hasGit())) return
  const root = await repo()
  await put(root, ".gitignore", "secret.txt\n")
  await put(root, "secret.txt")
  // Corrupt the index so git ls-files exits non-zero inside a real worktree.
  await writeFile(join(root, ".git", "index"), "not an index")
  await expect(listWorkspaceFiles(root)).rejects.toThrow(WorkspaceFilesError)
})

test("a missing git executable cannot expose ignored paths in a worktree", async () => {
  if (!(await hasGit())) return
  const root = await repo()
  await put(root, ".gitignore", "ignored.txt\n")
  await put(root, "ignored.txt")
  // Bun caches executable lookups in-process. A fresh process with no git
  // on PATH is the actual first-launch environment we want to exercise.
  const src = JSON.stringify(import.meta.resolve("../src/workspace-files.ts"))
  const probe = `import {listWorkspaceFiles} from ${src}; try { await listWorkspaceFiles(process.cwd()) } catch (e) { console.error(e.message); process.exit(1) }`
  const proc = Bun.spawn([process.execPath, "-e", probe], {
    cwd: root, env: { ...process.env, PATH: join(root, "empty-bin") }, stdout: "ignore", stderr: "pipe",
  })
  const diagnostic = await new Response(proc.stderr).text()
  expect(await proc.exited).toBe(1)
  expect(diagnostic).toContain("Cannot list this Git workspace")
})

test("cap at 1000 flags truncated on the Git path and the walk path", async () => {
  const many = Array.from({ length: MAX_WORKSPACE_FILES + 5 }, (_, i) => `files/f${String(i).padStart(4, "0")}.txt`)
  const walk = await temp()
  for (const rel of many) await put(walk, rel)
  const walked = await listWorkspaceFiles(walk)
  expect(walked.paths.length).toBe(MAX_WORKSPACE_FILES)
  expect(walked.truncated).toBe(true)
  if (!(await hasGit())) return
  const root = await repo()
  for (const rel of many) await put(root, rel)
  const listed = await listWorkspaceFiles(root)
  expect(listed.paths.length).toBe(MAX_WORKSPACE_FILES)
  expect(listed.truncated).toBe(true)
})

test("missing or non-directory root is an actionable error", async () => {
  const root = await temp()
  await expect(listWorkspaceFiles(join(root, "missing"))).rejects.toThrow(/Cannot access workspace/)
  await put(root, "file.txt")
  await expect(listWorkspaceFiles(join(root, "file.txt"))).rejects.toThrow(WorkspaceFilesError)
})

test("non-Git walk skips an unreadable subdirectory instead of failing", async () => {
  if (process.getuid?.() === 0) return // root reads chmod 000 directories
  const root = await temp()
  await put(root, "readable.txt")
  await put(root, "locked/secret.txt")
  await chmod(join(root, "locked"), 0o000)
  try {
    expect((await listWorkspaceFiles(root)).paths).toEqual(["readable.txt"])
  } finally {
    await chmod(join(root, "locked"), 0o755)
  }
})

test("an already-aborted signal rejects before listing", async () => {
  const controller = new AbortController()
  controller.abort()
  await expect(listWorkspaceFiles(await temp(), controller.signal)).rejects.toThrow("cancelled")
})

test("a real abort during a Git listing rejects and does not return partial results", async () => {
  if (!(await hasGit())) return
  const root = await repo()
  for (let i = 0; i < 3000; i++) await put(root, `many/f${i}.txt`)
  const controller = new AbortController()
  const pending = listWorkspaceFiles(root, controller.signal)
  // Abort after the listing has started, not before the first check.
  const timer = setTimeout(() => controller.abort(), 2)
  try {
    await expect(pending).rejects.toThrow("cancelled")
  } finally {
    clearTimeout(timer)
  }
})
