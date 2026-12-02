import { afterEach, beforeEach, expect, test } from "bun:test"
import { existsSync, mkdirSync, rmSync } from "node:fs"
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import {
  type AgentDraft,
  agentPaths,
  canBePrimary,
  findWorkspaceRoot,
  isAgentId,
  listAgents,
  parseDefinition,
  renderAgentMarkdown,
  saveAgentDefinition,
  startupHint,
  validateDraft,
} from "../src/agents"

let root: string
let home: string
let cwd: string
const dirs: string[] = []

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agy-agents-test-"))
  dirs.push(root)
  home = join(root, "home")
  cwd = join(root, "proj", "nested", "deep")
  await mkdir(cwd, { recursive: true })
})

afterEach(async () => {
  const path = dirs.pop()
  if (path) await rm(path, { recursive: true, force: true })
})

const draft = (overrides: Partial<AgentDraft> = {}): AgentDraft => ({
  id: "reviewer",
  description: "Reviews code for correctness",
  role: "both",
  model: "inherit",
  body: "Read the diff. Report concrete bugs only.",
  ...overrides,
})

const opts = () => ({ cwd, home })

async function writeMarkdown(file: string, name: string, extra: string[], body: string, description = `Description for ${name}`) {
  await mkdir(resolve(file, ".."), { recursive: true })
  await writeFile(file, ["---", `name: "${name}"`, `description: "${description}"`, ...extra, "---", "", body].join("\n"))
}

test("isAgentId enforces the safe CLI/filename policy", () => {
  for (const id of ["a", "reviewer", "Reviewer-2", "a_b", "A".repeat(64)]) expect(isAgentId(id)).toBe(true)
  for (const id of ["", "-lead", "_lead", "a.b", "has space", "é", "a/b", "a\n", "A".repeat(65)]) {
    expect(isAgentId(id)).toBe(false)
  }
})

test("workspace root: nested cwd resolves to nearest .git root, else stays at cwd", () => {
  const gitRoot = join(root, "proj")
  expect(findWorkspaceRoot(cwd)).toBe(cwd) // no .git yet
  expect(agentPaths(opts()).workspaceDir).toBe(join(cwd, ".agents", "agents"))
  // create both an outer and an inner .git: nearest wins
  writeFileSyncDir(join(root, "proj", ".git"))
  writeFileSyncDir(join(cwd, ".git"))
  expect(findWorkspaceRoot(cwd)).toBe(cwd)
  expect(agentPaths(opts()).workspaceDir).toBe(join(cwd, ".agents", "agents"))
  // remove inner: outer is now nearest
  requireRmSync(join(cwd, ".git"))
  expect(findWorkspaceRoot(cwd)).toBe(gitRoot)
  expect(agentPaths(opts()).workspaceDir).toBe(join(gitRoot, ".agents", "agents"))
})

function writeFileSyncDir(path: string) {
  mkdirSync(path)
}
function requireRmSync(path: string) {
  rmSync(path, { recursive: true })
}

test("save roundtrip in workspace scope with role, tier and startup hint", async () => {
  const saved = await saveAgentDefinition(draft({ role: "primary", model: "flash" }), "workspace", opts())
  const file = join(cwd, ".agents", "agents", "reviewer.md")
  expect(saved.path).toBe(file)
  expect(saved.scope).toBe("workspace")
  expect(canBePrimary(saved.role)).toBe(true)
  expect(startupHint("reviewer")).toBe("agy-tui --agent reviewer")

  const text = await readFile(file, "utf8")
  expect(text).toContain('name: "reviewer"')
  expect(text).toContain('description: "Reviews code for correctness"')
  expect(text).toContain("mainAgent: true")
  expect(text).toContain("subagent: false")
  expect(text).toContain('model: "flash"')
  expect(text.trimEnd().endsWith("Read the diff. Report concrete bugs only.")).toBe(true)

  const listed = await listAgents(opts())
  expect(listed.length).toBe(1)
  expect(listed[0]).toMatchObject({ id: "reviewer", role: "primary", model: "flash", scope: "workspace" })

  // subagent tier with inherit omits the model key
  await saveAgentDefinition(draft({ id: "sub", role: "subagent", model: "inherit" }), "workspace", opts())
  expect(await readFile(join(cwd, ".agents", "agents", "sub.md"), "utf8")).not.toContain("model:")
})

test("save roundtrip in global scope uses injected home, not the real HOME", async () => {
  await saveAgentDefinition(draft({ id: "global-one" }), "global", opts())
  const file = join(home, ".gemini", "config", "agents", "global-one.md")
  expect(await readFile(file, "utf8")).toContain("global-one")
  const listed = await listAgents(opts())
  expect(listed).toHaveLength(1)
  expect(listed[0].scope).toBe("global")
  // Workspace directory was never created.
  await expect(readFile(join(cwd, ".agents", "agents", "global-one.md"), "utf8")).rejects.toThrow()
})

test("validation rejects invalid ids, control characters, duplicates and empty fields", async () => {
  expect(validateDraft(draft({ id: "has space" }), [])).toContain("Invalid id")
  expect(validateDraft(draft({ id: "" }), [])).toContain("required")
  expect(validateDraft(draft({ description: "  " }), [])).toContain("Description")
  expect(validateDraft(draft({ body: "\n \t" }), [])).toContain("Instructions")
  expect(validateDraft(draft({ description: "ok\u0007bad" }), [])).toContain("control")
  const existing = [{ id: "reviewer" } as any]
  expect(validateDraft(draft(), existing)).toContain("already exists")
  await expect(saveAgentDefinition(draft({ id: "bad/id" }), "workspace", opts())).rejects.toThrow(/Invalid agent id/)
})

test("duplicate save is exclusive and never overwrites or truncates", async () => {
  const before = await saveAgentDefinition(draft(), "workspace", opts())
  const original = await readFile(before.path!, "utf8")
  await expect(saveAgentDefinition(draft({ body: "different body" }), "workspace", opts())).rejects.toThrow(/already exists/)
  expect(await readFile(before.path!, "utf8")).toBe(original)
})

test("existing .md is never overwritten, even with a different draft", async () => {
  const file = join(cwd, ".agents", "agents", "reviewer.md")
  await writeMarkdown(file, "reviewer", [], "Existing instructions")
  await expect(saveAgentDefinition(draft({ body: "new" }), "workspace", opts())).rejects.toThrow(/already exists/)
  expect(await readFile(file, "utf8")).toContain("Existing instructions")
})

test("frontmatter names control discovery and duplicate checks for both native layouts", async () => {
  const paths = agentPaths(opts())
  await writeMarkdown(join(paths.workspaceDir, "my folder/agent.md"), "reviewer", ["mainAgent: false"], "Directory body")
  await writeMarkdown(join(paths.globalDir, "notes-and-rules.md"), "writer", ["subagent: false"], "Flat body")
  expect((await listAgents(opts())).map(agent => [agent.id, agent.role])).toEqual([
    ["reviewer", "subagent"], ["writer", "primary"],
  ])
  await expect(saveAgentDefinition(draft(), "workspace", opts())).rejects.toThrow(/already exists/)
  await expect(saveAgentDefinition(draft({ id: "writer" }), "workspace", opts())).rejects.toThrow(/already exists/)
  expect(existsSync(join(paths.workspaceDir, "reviewer.md"))).toBe(false)
  expect(existsSync(join(paths.workspaceDir, "writer.md"))).toBe(false)
})

test("symlink file and symlinked agents directory cannot be followed or escaped", async () => {
  const agentsDir = join(cwd, ".agents", "agents")
  await mkdir(agentsDir, { recursive: true })

  // symlink at target file -> outside file must not be written
  const outside = join(root, "outside.md")
  await writeFile(outside, "keep me")
  await symlink(outside, join(agentsDir, "reviewer.md"))
  await expect(saveAgentDefinition(draft(), "workspace", opts())).rejects.toThrow(/already exists/)
  expect(await readFile(outside, "utf8")).toBe("keep me")

  // symlinked agents dir -> outside directory must not be used
  await rm(join(agentsDir, "reviewer.md"))
  await rm(agentsDir, { recursive: true })
  const escape = join(root, "escape")
  await mkdir(escape, { recursive: true })
  await symlink(escape, agentsDir)
  await expect(saveAgentDefinition(draft(), "workspace", opts())).rejects.toThrow(/symlink|outside/i)
  expect(await readdirSafe(escape)).toEqual([])
})

async function readdirSafe(path: string): Promise<string[]> {
  const { readdir } = await import("node:fs/promises")
  return readdir(path)
}

test("list handles malformed definitions, legacy dir form, missing scopes and duplicate ids", async () => {
  mkdirSync(join(root, "proj", ".git")) // make the workspace root the project
  const ws = join(root, "proj", ".agents", "agents")
  const gl = join(home, ".gemini", "config", "agents")
  await writeMarkdown(join(ws, "zebra.md"), "zebra", ["mainAgent: true", "subagent: false"], "Zebra body")
  await writeMarkdown(join(ws, "old.md"), "old", [], "Legacy body") // no flags
  await writeMarkdown(join(ws, "legacy/agent.md"), "legacy", ["mainAgent: false", "subagent: true"], "Dir form")
  await writeMarkdown(join(ws, "not-an-agent.md"), "not an agent", [], "bad id") // skipped
  await writeFile(join(ws, "broken.md"), "no frontmatter here")
  await writeMarkdown(join(gl, "zebra.md"), "zebra", ["mainAgent: true", "subagent: true"], "Global shadow")
  await writeMarkdown(join(gl, "solo.md"), "solo", ["mainAgent: false", "subagent: true"], "Global only")

  const listed = await listAgents(opts())
  const ids = listed.map(a => a.id)
  expect(ids).toEqual(["legacy", "old", "solo", "zebra"])
  expect(listed.find(a => a.id === "zebra")?.scope).toBe("workspace") // workspace shadows global
  expect(listed.find(a => a.id === "legacy")?.dirForm).toBe(true)
  expect(listed.find(a => a.id === "old")?.role).toBe("both") // legacy default
  expect(canBePrimary(listed.find(a => a.id === "solo")!.role)).toBe(false)
  // body is metadata-only preview; instructions are never executed
  expect(listed.find(a => a.id === "zebra")?.body).toBe("Zebra body")
})

test("list tolerates missing directories entirely", async () => {
  expect(await listAgents(opts())).toEqual([])
})

test("parseDefinition skips control chars, oversized and malformed YAML", () => {
  expect(parseDefinition("no frontmatter", "workspace")).toBeUndefined()
  expect(parseDefinition("---\nname: a\u0001b\ndescription: ok\n---\nbody", "workspace")).toBeUndefined()
  expect(parseDefinition("---\nname: ok\ndescription: ok\nmodel: ultrapro\n---\nbody", "workspace")?.model).toBe("inherit")
  const invalid = renderAgentMarkdown(draft({ description: "ok" }))
  expect(parseDefinition(invalid, "workspace")?.role).toBe("both")
  expect(parseDefinition(renderAgentMarkdown(draft()).replaceAll(": true", ": false"), "workspace")?.role).toBe("disabled")
  expect(() => renderAgentMarkdown(draft({ body: "x".repeat(64 * 1024) }))).toThrow("64 KiB")
})
