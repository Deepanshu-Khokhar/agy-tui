// Startup policy for the bundled engineering lead.
//
// Verification only reads the local `agy agents` listing (plain ids, one per
// line). It never starts a model or changes a definition. Installation is an
// explicit, global-only write through the exclusive helpers in ./agents.

import { lstat } from "node:fs/promises"
import { join } from "node:path"
import {
  AGENT_ID_PATTERN,
  MAX_DEFINITION_BYTES,
  agentPaths,
  canBePrimary,
  listAgents,
  parseDefinition,
  saveAgentDefinition,
  type AgentDraft,
} from "./agents"

/** The id used by `agy acp --agent <id>` for the bundled primary agent. */
export const DEFAULT_AGENT = "titan-lead"

const LISTING_TIMEOUT_MS = 4000
const MAX_LISTING_BYTES = 64 * 1024

/** Portable, host-agnostic guidance. No private or host-specific instructions. */
export const TITAN_LEAD_DRAFT: AgentDraft = {
  id: DEFAULT_AGENT,
  description: "Engineering lead: plan, delegate where useful, and verify the result",
  role: "primary",
  model: "inherit",
  body: [
    "You are the engineering lead for this workspace. Keep the user's goal explicit and make steady progress.",
    "",
    "- Gather evidence from the code, tests and tool output before deciding; say what you verified.",
    "- Use delegation only when it helps: split independent work, then integrate and review the results yourself. If no delegation tool is available, do the work directly.",
    "- Verify changes with the project's own checks. Do not claim success for an unchecked assumption.",
    "- Respect the host's permissions and instructions. Ask before destructive, external or out-of-scope actions.",
    "- Report concisely: what changed, what passed, and what remains open.",
  ].join("\n"),
}

export class DefaultAgentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "DefaultAgentError"
  }
}

const GUIDANCE = `Install it explicitly with "agy-tui --install-titan-lead", or start with the CLI's own default agent using "agy-tui --native-agent".`

export interface AgentsListing {
  stdout: string
  stderr: string
  exitCode: number
}

/** Injectable runner for `agy agents`; the default runs the real CLI with one timeout. */
export type AgentsRunner = () => AgentsListing

/** Run `agy agents` synchronously with a single timeout and a bounded stdout buffer. */
export function runAgentsCli(): AgentsListing {
  let result: ReturnType<typeof Bun.spawnSync>
  try {
    result = Bun.spawnSync(["agy", "agents"], {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      timeout: LISTING_TIMEOUT_MS,
      maxBuffer: MAX_LISTING_BYTES,
    })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new DefaultAgentError(
        `Could not run "agy agents": the Antigravity CLI (agy) was not found on PATH. Install the Antigravity CLI and make sure "agy" is on your PATH, then retry. ${GUIDANCE}`,
      )
    }
    const detail = error instanceof Error ? error.message : String(error)
    throw new DefaultAgentError(`Could not run "agy agents" (${detail}). ${GUIDANCE}`)
  }
  if (result.exitedDueToTimeout) {
    throw new DefaultAgentError(`"agy agents" did not finish within ${LISTING_TIMEOUT_MS} ms. ${GUIDANCE}`)
  }
  if (result.exitedDueToMaxBuffer) {
    throw new DefaultAgentError(`"agy agents" printed more than ${MAX_LISTING_BYTES} bytes. ${GUIDANCE}`)
  }
  return {
    stdout: result.stdout?.toString() ?? "",
    stderr: result.stderr?.toString() ?? "",
    exitCode: result.exitCode ?? -1,
  }
}

/**
 * Accept only whole lines that are a single agent id, optionally wrapped in
 * SGR color codes. Prose such as "missing agent: titan-lead" never matches.
 */
export function parseAgentIds(output: string): string[] {
  const line = new RegExp(`^\\s*(?:\\x1b\\[[0-9;]*m)*(${AGENT_ID_PATTERN})(?:\\x1b\\[[0-9;]*m)*\\s*$`)
  const ids = new Set<string>()
  for (const raw of output.split(/\r?\n/)) {
    const match = line.exec(raw)
    if (match) ids.add(match[1])
  }
  return [...ids]
}

/**
 * Verify the installed CLI lists the default agent. Read-only: throws a
 * DefaultAgentError with install and bypass guidance on any failure.
 */
export function verifyDefaultAgent(run: AgentsRunner = runAgentsCli): void {
  const listing = run()
  if (listing.exitCode !== 0) {
    const detail = listing.stderr.trim() || listing.stdout.trim() || `exit code ${listing.exitCode}`
    throw new DefaultAgentError(`"agy agents" failed (${detail}). ${GUIDANCE}`)
  }
  if (!parseAgentIds(listing.stdout).includes(DEFAULT_AGENT)) {
    throw new DefaultAgentError(`The default agent "${DEFAULT_AGENT}" is not listed by "agy agents". ${GUIDANCE}`)
  }
}

/** Return the path of an occupied global location, or undefined if both are free. */
async function occupiedGlobalPath(options: { cwd?: string; home?: string }): Promise<{ path: string; dirForm: boolean } | undefined> {
  const dir = agentPaths(options).globalDir
  const flat = join(dir, `${DEFAULT_AGENT}.md`)
  const nested = join(dir, DEFAULT_AGENT)
  const flatInfo = await lstatOrUndefined(flat)
  const dirInfo = await lstatOrUndefined(nested)
  if (flatInfo && dirInfo) throw new DefaultAgentError(`Both ${flat} and ${nested} exist. Remove one, then retry. Nothing was changed.`)
  if (flatInfo) return { path: flat, dirForm: false }
  if (dirInfo) return { path: nested, dirForm: true }
  return undefined
}

async function lstatOrUndefined(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined
    throw error
  }
}

/**
 * Explicitly install the bundled lead in the global (user) scope. Existing
 * global definitions are never overwritten: a valid primary is idempotent, and
 * anything else stops with a message. A workspace-only definition is not an
 * install, so it is reported instead of claiming success.
 */
export async function installTitanLead(options: { cwd?: string; home?: string } = {}): Promise<string> {
  const occupied = await occupiedGlobalPath(options)
  if (occupied) {
    const info = await lstat(occupied.path)
    if (info.isSymbolicLink()) throw new DefaultAgentError(`${occupied.path} is a symlink. It was left untouched. Remove or rename it, then retry.`)
    const file = occupied.dirForm ? join(occupied.path, "agent.md") : occupied.path
    if (occupied.dirForm && !info.isDirectory()) throw new DefaultAgentError(`${occupied.path} is not a directory. It was left untouched.`)
    const fileInfo = await lstatOrUndefined(file)
    if (!fileInfo || !fileInfo.isFile()) throw new DefaultAgentError(`${file} is missing or not a regular file. It was left untouched.`)
    if (fileInfo.size > MAX_DEFINITION_BYTES) throw new DefaultAgentError(`${file} is too large to be a valid agent. It was left untouched.`)
    const definition = parseDefinition(await Bun.file(file).text(), "global", occupied.dirForm, file)
    if (!definition || definition.id !== DEFAULT_AGENT) {
      throw new DefaultAgentError(`${file} exists but is malformed. It was left untouched. Move or rename it, then retry.`)
    }
    if (!canBePrimary(definition.role)) {
      throw new DefaultAgentError(`${file} exists but is not a primary agent. It was left untouched. Move or rename it, then retry.`)
    }
    return `${DEFAULT_AGENT} is already installed as a global primary agent at ${file}.`
  }

  // Native identity comes from YAML, not the filename. Preserve aliased
  // definitions as well as the two canonical paths checked above.
  const existing = (await listAgents(options)).find(agent => agent.id === DEFAULT_AGENT)
  if (existing?.scope === "global") {
    if (!canBePrimary(existing.role)) throw new DefaultAgentError(`${existing.path} is not a primary agent. It was left untouched.`)
    return `${DEFAULT_AGENT} is already installed as a global primary agent at ${existing.path}.`
  }
  if (existing) {
    throw new DefaultAgentError(
      `Only a workspace "${DEFAULT_AGENT}" definition is visible (${existing.path}). No global agent was installed. Check the scopes before retrying.`,
    )
  }

  const saved = await saveAgentDefinition(TITAN_LEAD_DRAFT, "global", options)
  return `Installed ${DEFAULT_AGENT} as a global primary agent at ${saved.path}. Its model is inherited from the session.`
}
