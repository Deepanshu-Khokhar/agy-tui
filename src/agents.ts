// Native Antigravity agent definitions.
//
// Antigravity discovers agents from Markdown files in two documented places:
//   workspace: <workspace>/.agents/agents/<name>.md  (also <name>/agent.md)
//   global:    ~/.gemini/config/agents/<name>.md     (also <name>/agent.md)
//
// A definition is YAML frontmatter (`name`, `description`, `mainAgent`,
// `subagent`, optional `model`) followed by a Markdown body of instructions.
// This module only reads metadata and writes definitions. It never executes
// instructions and makes no network or account calls.
//
// This is configuration only: saving a file does not activate it in the
// running process, and no tool or permission settings are changed here.

import { existsSync } from "node:fs"
import { lstat, mkdir, open, readdir, realpath, unlink } from "node:fs/promises"
import { homedir } from "node:os"
import { join, relative, resolve, sep } from "node:path"

/** The agent id grammar without anchors, for embedding in larger patterns. */
export const AGENT_ID_PATTERN = "[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}"
/** Safe as a CLI argument to `agy acp --agent <id>` and as a filename stem. */
export const AGENT_ID = new RegExp(`^${AGENT_ID_PATTERN}$`)

export function isAgentId(value: string): boolean {
  return typeof value === "string" && AGENT_ID.test(value)
}

export type AgentScope = "workspace" | "global"
export type AgentRole = "primary" | "subagent" | "both"
export type AgentTier = "inherit" | "flash" | "pro"

/** We store one tier; `inherit` omits the YAML `model` key. */
export const AGENT_TIERS: readonly AgentTier[] = ["inherit", "flash", "pro"]

export interface AgentDefinition {
  /** The frontmatter `name`; it need not match the file or directory name. */
  id: string
  description: string
  role: AgentRole | "disabled"
  model: AgentTier
  body: string
  scope: AgentScope
  /** Absolute path when discovered on disk. */
  path?: string
  /** True for the documented `<name>/agent.md` layout. */
  dirForm?: boolean
}

export interface AgentDraft {
  id: string
  description: string
  role?: AgentRole
  model?: AgentTier
  body: string
}

export interface AgentPaths {
  cwd: string
  home: string
  workspaceDir: string
  globalDir: string
  /** Root used as the symlink/boundary check for writes in each scope. */
  workspaceRoot: string
  globalRoot: string
}

export class AgentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "AgentError"
  }
}

const hasControl = (value: string): boolean => /[\u0000-\u001f\u007f]/.test(value)
const clean = (value: unknown): string => (typeof value === "string" ? value.trim() : "")
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))
/** Largest definition file this module reads or writes. */
export const MAX_DEFINITION_BYTES = 64 * 1024

const ROLE_TO_FLAGS: Record<AgentRole, { mainAgent: boolean; subagent: boolean }> = {
  primary: { mainAgent: true, subagent: false },
  subagent: { mainAgent: false, subagent: true },
  both: { mainAgent: true, subagent: true },
}

function flagsToRole(mainAgent: unknown, subagent: unknown): AgentDefinition["role"] {
  const primary = mainAgent !== false
  const background = subagent !== false
  return primary ? (background ? "both" : "primary") : (background ? "subagent" : "disabled")
}

/**
 * Nearest Git root when cwd is inside a repository, otherwise cwd itself.
 * A file named `.git` (worktrees/submodules) counts as well as a directory.
 */
export function findWorkspaceRoot(cwd: string): string {
  let current = resolve(cwd)
  for (;;) {
    if (existsSync(join(current, ".git"))) return current
    const parent = resolve(current, "..")
    if (parent === current) return resolve(cwd)
    current = parent
  }
}

/** Resolve the documented definition directories, allowing injected home/cwd. */
export function agentPaths(options: { cwd?: string; home?: string } = {}): AgentPaths {
  const cwd = resolve(options.cwd ?? process.cwd())
  const home = resolve(options.home ?? homedir())
  const workspaceRoot = findWorkspaceRoot(cwd)
  return {
    cwd,
    home,
    workspaceRoot,
    globalRoot: home,
    workspaceDir: join(workspaceRoot, ".agents", "agents"),
    globalDir: join(home, ".gemini", "config", "agents"),
  }
}

export function scopeDirectory(scope: AgentScope, paths: AgentPaths): string {
  return scope === "workspace" ? paths.workspaceDir : paths.globalDir
}

/** A hint only — never a launch action. */
export function startupHint(id: string): string {
  return `agy-tui --agent ${id}`
}

/** True when the definition may be selected as the startup primary agent. */
export function canBePrimary(role: AgentDefinition["role"]): boolean {
  return role === "primary" || role === "both"
}

function frontmatter(fields: Array<[string, string | boolean | undefined]>): string {
  const lines = ["---"]
  for (const [key, value] of fields) {
    if (value === undefined) continue
    // A JSON string literal is a valid YAML scalar and quotes ':' '#' etc.
    lines.push(`${key}: ${typeof value === "string" ? JSON.stringify(value) : String(value)}`)
  }
  lines.push("---", "", "")
  return lines.join("\n")
}

/** Serialize a definition to the documented native Markdown format. */
export function renderAgentMarkdown(draft: AgentDraft): string {
  const id = draft.id
  if (!isAgentId(id)) throw new AgentError(`Invalid agent id: ${JSON.stringify(id)}`)
  const description = clean(draft.description)
  if (!description) throw new AgentError("Description is required")
  if (hasControl(description)) throw new AgentError("Description cannot contain control characters")
  const body = draft.body.trim()
  if (!body) throw new AgentError("Instructions are required")
  const role = draft.role ?? "both"
  if (!Object.hasOwn(ROLE_TO_FLAGS, role)) throw new AgentError(`Invalid role: ${role}`)
  const model = draft.model ?? "inherit"
  if (!AGENT_TIERS.includes(model)) throw new AgentError(`Invalid model tier: ${model}`)
  const flags = ROLE_TO_FLAGS[role]
  const text = frontmatter([
    ["name", id],
    ["description", description],
    ["mainAgent", flags.mainAgent],
    ["subagent", flags.subagent],
    ["model", model === "inherit" ? undefined : model],
  ]) + body + "\n"
  if (Buffer.byteLength(text) > MAX_DEFINITION_BYTES) throw new AgentError("Agent definitions must be 64 KiB or smaller")
  return text
}

/**
 * Resolve the user's workspace or home directory once, then reject symlinks
 * below it. Do not silently write through a linked .agents or .gemini tree.
 */
async function ensureDirectory(dir: string, boundary: string): Promise<string> {
  await mkdir(boundary, { recursive: true })
  let current = await realpath(boundary)
  for (const part of relative(boundary, dir).split(sep)) {
    current = join(current, part)
    try {
      await mkdir(current)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
    }
    const info = await lstat(current)
    if (info.isSymbolicLink()) throw new AgentError(`Refusing to follow symlink ${current}`)
    if (!info.isDirectory()) throw new AgentError(`${current} is not a directory`)
  }
  if (await realpath(current) !== current) throw new AgentError("Agents directory changed while preparing the save")
  return current
}

/** Create a native definition exclusively; never overwrite an existing file. */
export async function saveAgentDefinition(
  draft: AgentDraft,
  scope: AgentScope,
  options: { cwd?: string; home?: string } = {},
): Promise<AgentDefinition> {
  if (scope !== "workspace" && scope !== "global") throw new AgentError(`Invalid scope: ${scope}`)
  const markdown = renderAgentMarkdown(draft)
  const id = draft.id
  const paths = agentPaths(options)
  const dir = scopeDirectory(scope, paths)
  const boundary = scope === "workspace" ? paths.workspaceRoot : paths.globalRoot
  const existing = await listAgents(options)
  if (existing.some(agent => agent.id === id)) throw new AgentError(`An agent named ${id} already exists`)
  const root = await ensureDirectory(dir, boundary)

  const file = join(root, `${id}.md`)
  let handle
  try {
    handle = await open(file, "wx", 0o600) // exclusive: never truncate an existing file
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new AgentError(`An agent named ${id} already exists in ${scope} scope`)
    }
    throw new AgentError(`Could not create ${file}: ${message(error)}`)
  }

  try {
    if (await realpath(file) !== file) throw new AgentError("Agents directory changed while preparing the save")
    await handle.writeFile(markdown, "utf8")
  } catch (error) {
    // Best effort: remove a partial file only if it is still the one we opened.
    try {
      const [created, current] = await Promise.all([handle.stat(), lstat(file)])
      if (created.dev === current.dev && created.ino === current.ino && await realpath(file) === file) await unlink(file)
    } catch {}
    throw new AgentError(`Could not save ${file}: ${message(error)}`)
  } finally {
    await handle.close()
  }

  return {
    id,
    description: clean(draft.description),
    role: draft.role ?? "both",
    model: draft.model ?? "inherit",
    body: draft.body.trim(),
    scope,
    path: file,
  }
}

/** Parse frontmatter metadata only. Returns undefined for malformed definitions. */
export function parseDefinition(
  text: string,
  scope: AgentScope,
  dirForm = false,
  path?: string,
): AgentDefinition | undefined {
  try {
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text)
    if (!match) return undefined
    const meta = Bun.YAML.parse(match[1]) as Record<string, unknown> | undefined
    if (!meta || typeof meta !== "object" || Array.isArray(meta)) return undefined
    const name = clean(meta.name)
    const description = clean(meta.description)
    if (!isAgentId(name) || !description || hasControl(name) || hasControl(description)) return undefined
    const model: AgentTier = meta.model === "flash" || meta.model === "pro" ? meta.model : "inherit"
    return {
      id: name,
      description,
      role: flagsToRole(meta.mainAgent, meta.subagent),
      model,
      body: match[2].trim(),
      scope,
      path,
      dirForm,
    }
  } catch {
    return undefined
  }
}

/** Read one definition; skip malformed, oversized, symlinked or missing files. */
async function readDefinitionFile(
  file: string,
  scope: AgentScope,
  dirForm: boolean,
): Promise<AgentDefinition | undefined> {
  try {
    const info = await lstat(file)
    if (!info.isFile() || info.size > MAX_DEFINITION_BYTES) return undefined
    return parseDefinition(await Bun.file(file).text(), scope, dirForm, file)
  } catch {
    return undefined
  }
}

/** Collect both documented layouts from one directory. */
async function definitionsIn(dir: string, scope: AgentScope): Promise<AgentDefinition[]> {
  const out: AgentDefinition[] = []
  let entries: import("node:fs").Dirent[] = []
  try {
    entries = await readdir(dir, { withFileTypes: true, encoding: "utf8" })
  } catch {
    return out // missing or unreadable directory is normal
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith(".")) continue
    if (entry.isFile() && entry.name.endsWith(".md")) {
      const def = await readDefinitionFile(join(dir, entry.name), scope, false)
      if (def) out.push(def)
    } else if (entry.isDirectory()) {
      const def = await readDefinitionFile(join(dir, entry.name, "agent.md"), scope, true)
      if (def) out.push(def)
    }
  }
  return out
}

/**
 * Local, read-only discovery. Workspace definitions shadow global ones by id;
 * within a scope directory order decides. No network, account or CLI use.
 */
export async function listAgents(options: { cwd?: string; home?: string } = {}): Promise<AgentDefinition[]> {
  const paths = agentPaths(options)
  const [workspace, global] = await Promise.all([
    definitionsIn(paths.workspaceDir, "workspace"),
    definitionsIn(paths.globalDir, "global"),
  ])
  const seen = new Set<string>()
  const out: AgentDefinition[] = []
  for (const def of [...workspace, ...global]) {
    if (seen.has(def.id)) continue
    seen.add(def.id)
    out.push(def)
  }
  return out.sort((a, b) => a.id.localeCompare(b.id))
}

/** Inline validation for the create form; returns a message or undefined. */
export function validateDraft(draft: AgentDraft, existing: AgentDefinition[]): string | undefined {
  if (!isAgentId(draft.id)) {
    return draft.id.length === 0
      ? "A name is required"
      : "Invalid id: use 1–64 letters, digits, - or _, starting with a letter or digit"
  }
  if (existing.some(agent => agent.id === draft.id)) return `An agent named ${draft.id} already exists`
  if (!clean(draft.description)) return "Description is required"
  if (hasControl(draft.description)) return "Description cannot contain control characters"
  if (!draft.body.trim()) return "Instructions are required"
  return undefined
}
