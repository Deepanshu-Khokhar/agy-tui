// Bounded, read-only workspace file index for the path picker.
//
// Returns local names only (relative to the workspace root); file bodies are
// never read. Inside a Git worktree, `git ls-files` (tracked + untracked, minus
// ignored) streams NUL-separated records. Every record is checked with lstat,
// so deleted files, symlinks (including through a symlinked parent) and
// submodules are dropped. Outside a worktree, a streaming, depth- and
// count-bounded walk is used. Git failures inside a worktree fail closed
// rather than falling back to an unignored walk.

import { lstat, opendir, realpath } from "node:fs/promises"
import { dirname, isAbsolute, join, resolve } from "node:path"

/** Result cap for the picker. */
export const MAX_WORKSPACE_FILES = 1000
/** Budget on entries examined (Git records or walk entries). */
const MAX_CANDIDATES = 20_000
const MAX_DEPTH = 12
const MAX_PATH = 1024 // characters
const MAX_RECORD = 4096 // bytes, PATH_MAX-sized; longer records are dropped
// Raw control characters are rejected, never stripped (C0, DEL, C1).
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/

// Tooling, dependency and build output: not source the user picks from.
const SKIP = new Set([
  "node_modules", "bun_modules", "vendor", "dist", "build", "out", "coverage",
  ".next", ".nuxt", ".turbo", ".cache", "target", "venv", "__pycache__",
  "Thumbs.db", "bun.lockb", // .DS_Store is already excluded as a dotfile
])

export interface WorkspaceFileList {
  paths: string[]
  /** True when the list is incomplete: result cap, budget or depth limit. */
  truncated: boolean
}

export class WorkspaceFilesError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "WorkspaceFilesError"
  }
}

/**
 * A relative, forward-slash path that is safe to show and list. Rejects
 * absolute paths, `..`/`.` segments, dotfiles and dotdirs, skipped
 * directories or files (any segment, including the last), colons, and
 * control characters.
 */
export function isSafeRelativePath(value: string): boolean {
  if (value.length === 0 || value.length > MAX_PATH || CONTROL.test(value)) return false
  if (isAbsolute(value) || value.includes(":")) return false
  return value.split("/").every(part => part.length > 0 && !part.startsWith(".") && !SKIP.has(part))
}

const byName = (a: string, b: string): number => a.localeCompare(b)

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new WorkspaceFilesError("Workspace file listing was cancelled")
}

/** Resolve the root and verify it is a readable, real directory. */
async function workspaceRoot(cwd: string): Promise<string> {
  const requested = resolve(cwd)
  let root: string
  try {
    root = await realpath(requested)
    if (!(await lstat(root)).isDirectory()) throw new Error("not a directory")
  } catch (error) {
    throw new WorkspaceFilesError(`Cannot access workspace ${requested}: ${(error as Error).message}`)
  }
  try {
    await (await opendir(root)).close()
  } catch (error) {
    throw new WorkspaceFilesError(`Cannot read workspace ${root}: ${(error as Error).message}`)
  }
  return root
}

const EMPTY: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(0))

function concat(a: Uint8Array, b: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(a.length + b.length))
  out.set(a)
  out.set(b, a.length)
  return out
}

/**
 * Yield NUL-terminated records from a stream without buffering the whole
 * output. An overlong record is dropped up to its terminator.
 */
async function* nulRecords(stream: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<Uint8Array> {
  const reader = stream.getReader()
  let carry = EMPTY
  let dropping = false
  try {
    for (;;) {
      throwIfAborted(signal)
      const { done, value } = await reader.read()
      if (done) break
      let start = 0
      for (let end = value.indexOf(0); end !== -1; end = value.indexOf(0, start)) {
        const piece = value.subarray(start, end)
        start = end + 1
        if (dropping) {
          dropping = false
        } else if (carry.length + piece.length <= MAX_RECORD) {
          yield concat(carry, piece)
        }
        carry = EMPTY
      }
      const tail = value.subarray(start)
      if (dropping) continue
      if (carry.length + tail.length > MAX_RECORD) {
        carry = EMPTY
        dropping = true
      } else {
        carry = concat(carry, tail)
      }
    }
    if (!dropping && carry.length > 0) yield carry
  } finally {
    await reader.cancel().catch(() => {})
  }
}

/** True only for a regular file reached without following any symlink. */
async function isRegularFile(root: string, rel: string, dirs: Map<string, boolean>): Promise<boolean> {
  const parts = rel.split("/")
  let dir = ""
  for (const part of parts.slice(0, -1)) {
    dir = dir ? `${dir}/${part}` : part
    let real = dirs.get(dir)
    if (real === undefined) {
      real = await lstat(join(root, dir)).then(info => info.isDirectory(), () => false)
      dirs.set(dir, real)
    }
    if (!real) return false
  }
  return lstat(join(root, rel)).then(info => info.isFile(), () => false)
}

// Detect both ordinary .git directories and linked-worktree .git files.
// Do not infer a non-Git workspace from a failed or missing executable.
async function inWorktree(root: string): Promise<boolean> {
  if (process.env.GIT_DIR || process.env.GIT_WORK_TREE) return true
  for (let dir = root; ; dir = dirname(dir)) {
    try {
      await lstat(join(dir, ".git"))
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    }
    if (dirname(dir) === dir) return false
  }
}

async function gitList(root: string, signal?: AbortSignal): Promise<WorkspaceFileList> {
  throwIfAborted(signal)
  let proc
  try {
    proc = Bun.spawn(
      ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "."],
      { cwd: root, stdout: "pipe", stderr: "ignore", signal },
    )
  } catch {
    throwIfAborted(signal)
    throw new WorkspaceFilesError("Cannot list this Git workspace. Check that git is available on PATH.")
  }
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
  const dirs = new Map<string, boolean>()
  const seen = new Set<string>()
  const paths: string[] = []
  let examined = 0
  let truncated = false
  let complete = false
  try {
    for await (const record of nulRecords(proc.stdout, signal)) {
      throwIfAborted(signal)
      if (++examined > MAX_CANDIDATES) {
        truncated = true
        break
      }
      let rel: string
      try {
        rel = decoder.decode(record) // invalid UTF-8 is rejected, not replaced
      } catch {
        continue
      }
      if (seen.has(rel) || !isSafeRelativePath(rel)) continue
      if (!(await isRegularFile(root, rel, dirs))) continue
      if (paths.length >= MAX_WORKSPACE_FILES) {
        truncated = true
        break
      }
      seen.add(rel)
      paths.push(rel)
    }
    complete = !truncated
  } finally {
    // Early exit (cap, budget, abort, error): stop git and reap it. A full
    // read is left alone so its exit status can be checked below.
    if (!complete) proc.kill()
    await proc.exited.catch(() => {})
  }
  throwIfAborted(signal)
  if (truncated) return { paths: paths.sort(byName), truncated }
  const code = await proc.exited
  if (code !== 0) {
    throw new WorkspaceFilesError(`git ls-files failed (exit ${code}) in ${root}`)
  }
  return { paths: paths.sort(byName), truncated: false }
}

interface WalkDir {
  abs: string
  rel: string
  depth: number
}

/**
 * Non-Git walk: streaming opendir, explicit stack, no symlink following.
 * Stops all traversal when the candidate budget or the result cap is hit,
 * and flags truncated when a directory beyond the depth limit exists.
 */
async function walkFiles(root: string, signal?: AbortSignal): Promise<WorkspaceFileList> {
  const paths: string[] = []
  const stack: WalkDir[] = [{ abs: root, rel: "", depth: 0 }]
  let examined = 0
  let truncated = false
  let stop = false
  while (stack.length > 0 && !stop) {
    throwIfAborted(signal)
    const dir = stack.pop()!
    const handle = await opendir(dir.abs).catch(() => undefined)
    if (!handle) continue // unreadable child: skip
    try {
      for await (const entry of handle) {
        throwIfAborted(signal)
        if (++examined > MAX_CANDIDATES) {
          stop = true
          truncated = true
          break
        }
        const rel = dir.rel ? `${dir.rel}/${entry.name}` : entry.name
        if (entry.isSymbolicLink() || !isSafeRelativePath(rel)) continue
        if (entry.isDirectory()) {
          if (dir.depth >= MAX_DEPTH) truncated = true
          else stack.push({ abs: join(dir.abs, entry.name), rel, depth: dir.depth + 1 })
        } else if (entry.isFile()) {
          if (paths.length >= MAX_WORKSPACE_FILES) {
            stop = true
            truncated = true
            break
          }
          paths.push(rel)
        }
      }
    } catch (error) {
      if (error instanceof WorkspaceFilesError) throw error
      // Unreadable mid-listing: keep what this directory produced.
    } finally {
      await handle.close().catch(() => {}) // already closed when broken out of
    }
  }
  return { paths: paths.sort(byName), truncated }
}

/**
 * List candidate workspace files relative to `cwd` for the `/files` prompt
 * and Ctrl+F picker. Local names only; no file bodies are read.
 * Throws WorkspaceFilesError for an unusable root, a Git failure inside a
 * worktree, or cancellation.
 */
export async function listWorkspaceFiles(cwd: string, signal?: AbortSignal): Promise<WorkspaceFileList> {
  throwIfAborted(signal)
  const root = await workspaceRoot(cwd)
  const files = await (await inWorktree(root) ? gitList(root, signal) : walkFiles(root, signal))
  throwIfAborted(signal)
  return files
}
