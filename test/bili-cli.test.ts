// Black-box CLI tests for the billion-context switch: each test runs the real entry point in a
// child Bun process whose PATH holds only fake `agy` and `bili` scripts. HOME and XDG are temp
// dirs, so no real account, prefs or secrets are touched.
import { afterEach, beforeEach, expect, test } from "bun:test"
import { existsSync, readFileSync, rmSync } from "node:fs"
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const REPO = resolve(import.meta.dir, "..")
/** A child that reaches ACP is killed at once; others are killed at this deadline (bun:test's 5 s is too short). */
const CHILD_DEADLINE_MS = 10_000
const TEST_TIMEOUT_MS = 30_000

// POSIX sh only. Each record is the tool name and argv, NUL-separated, one per line.
const FAKE = `#!/bin/sh
{ printf '%s\\0' "\${0##*/}" "$@"; printf '\\n'; } >> "$AGY_TUI_TEST_LOG"
if [ "\${0##*/}" = agy ] && [ "$1" = agents ]; then printf 'titan-lead\\nreviewer\\n'; fi
exit 0
`

interface Call {
  tool: "agy" | "bili"
  args: string[]
}

const PREFLIGHT: Call = { tool: "agy", args: ["agents"] }
const AGY = (...args: string[]): Call => ({ tool: "agy", args: ["acp", ...args] })
const BILI = (...args: string[]): Call => ({ tool: "bili", args: ["--no-auto-update", "antigravity", "acp", ...args] })

/** One row per launch that reaches ACP. `saved` is written to the prefs file before the launch. */
const CASES: { name: string; saved?: boolean; args: string[]; calls: Call[] }[] = [
  { name: "plain agy-tui starts bili with titan-lead and no preferences file", args: [], calls: [PREFLIGHT, BILI("--agent", "titan-lead")] },
  { name: "plain agy-tui respects an explicit saved opt-out", saved: false, args: [], calls: [PREFLIGHT, AGY("--agent", "titan-lead")] },
  { name: "--no-billion-context overrides saved true for one launch", saved: true, args: ["--no-billion-context"], calls: [PREFLIGHT, AGY("--agent", "titan-lead")] },
  { name: "--billion-context overrides saved false for one launch", saved: false, args: ["--billion-context"], calls: [PREFLIGHT, BILI("--agent", "titan-lead")] },
  { name: "--billion-context --agent reviewer: bili with reviewer, no preflight", args: ["--billion-context", "--agent", "reviewer"], calls: [BILI("--agent", "reviewer")] },
  { name: "--billion-context --native-agent: bili with no --agent, no preflight", args: ["--billion-context", "--native-agent"], calls: [BILI()] },
  { name: "--no-billion-context --native-agent: agy acp with no --agent", args: ["--no-billion-context", "--native-agent"], calls: [AGY()] },
]

let root: string
let bin: string
let xdg: string
let log: string
let runs = 0
const prefsPath = () => join(xdg, "agy-tui", "prefs.json")
const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "")

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agy-bili-cli-test-"))
  bin = join(root, "bin")
  xdg = join(root, "xdg")
  log = join(root, "calls.log")
  await mkdir(bin)
  await mkdir(join(root, "home"))
  await mkdir(join(xdg, "agy-tui"), { recursive: true })
})

afterEach(() => rm(root, { recursive: true, force: true }))

/** Install fake CLIs. Pass `bili: false` to simulate a missing proxy. */
async function installFakes(bili = true) {
  for (const name of bili ? ["agy", "bili", "codebase-memory-mcp"] : ["agy", "codebase-memory-mcp"]) {
    await writeFile(join(bin, name), FAKE)
    await chmod(join(bin, name), 0o755)
  }
}

const savePrefs = (billionContext: boolean) => writeFile(prefsPath(), JSON.stringify({ billionContext }))

/** Complete records only; the fake ends each record with a newline, so a partial tail is skipped. */
function readCalls(): Call[] {
  const lines = read(log).split("\n")
  lines.pop()
  return lines.filter(Boolean).map(record => {
    const [tool, ...args] = record.split("\0").slice(0, -1)
    return { tool: tool as Call["tool"], args }
  })
}

/** Run the real CLI with a minimal env and output sent to files. Stops at the first ACP launch or exit. */
async function launch(args: string[]) {
  const out = join(root, `stdout-${runs}.txt`)
  const err = join(root, `stderr-${runs++}.txt`)
  rmSync(log, { force: true })
  const child = Bun.spawn([process.execPath, join(REPO, "src", "index.tsx"), ...args], {
    cwd: REPO,
    stdin: "ignore",
    stdout: Bun.file(out),
    stderr: Bun.file(err),
    env: { PATH: bin, HOME: join(root, "home"), XDG_CONFIG_HOME: xdg, AGY_TUI_TEST_LOG: log, TERM: "xterm-256color" },
  })
  let exited = false
  void child.exited.then(() => (exited = true))
  const deadline = Date.now() + CHILD_DEADLINE_MS
  while (!exited && Date.now() < deadline && !readCalls().some(c => c.args.includes("acp"))) await Bun.sleep(25)
  if (!exited) child.kill("SIGKILL")
  const exitCode = await child.exited
  return { calls: readCalls(), exitCode, stdout: read(out).slice(-4000), stderr: read(err).slice(-4000) }
}

const cliTest = (name: string, fn: () => Promise<void>) => test(name, fn, TEST_TIMEOUT_MS)

for (const c of CASES) {
  cliTest(c.name, async () => {
    await installFakes()
    if (c.saved !== undefined) await savePrefs(c.saved)
    const before = read(prefsPath())
    const r = await launch(c.args)
    expect(r.calls).toEqual(c.calls)
    // A flag applies to one launch only, so the saved preference must be unchanged.
    expect(read(prefsPath())).toBe(before)
  })
}

cliTest("a one-launch bypass does not persist: the next plain launch starts bili", async () => {
  await installFakes()
  expect((await launch(["--no-billion-context"])).calls).toEqual([PREFLIGHT, AGY("--agent", "titan-lead")])
  expect((await launch([])).calls).toEqual([PREFLIGHT, BILI("--agent", "titan-lead")])
})

cliTest("contradictory flags exit 2 before any child starts, in either order, even with saved true", async () => {
  await installFakes()
  await savePrefs(true)
  for (const args of [
    ["--billion-context", "--no-billion-context"],
    ["--no-billion-context", "--billion-context"],
  ]) {
    const r = await launch(args)
    expect(r.exitCode).toBe(2)
    expect(r.stderr).toContain("Choose either --billion-context or --no-billion-context, not both.")
    expect(r.calls).toEqual([])
  }
})

cliTest("bili missing fails closed: exit 1, diagnostic names bili and --no-billion-context, no agy fallback", async () => {
  await installFakes(false)
  const r = await launch([])
  expect(r.exitCode).toBe(1)
  expect(r.stderr).toContain("bili")
  expect(r.stderr).toContain("--no-billion-context")
  expect(r.calls).toEqual([PREFLIGHT])
  expect((await launch(["--no-billion-context"])).calls).toEqual([PREFLIGHT, AGY("--agent", "titan-lead")])
})

cliTest("--help exits 0 and starts no child, even when billionContext is saved true", async () => {
  await installFakes()
  await savePrefs(true)
  const r = await launch(["--help"])
  expect(r.exitCode).toBe(0)
  expect(r.stdout).toMatch(/bili[^\n]*by default/i)
  expect(r.calls).toEqual([])
})

cliTest("--install-titan-lead exits 0 with no agy or bili call", async () => {
  await installFakes()
  const r = await launch(["--install-titan-lead"])
  expect(r.exitCode).toBe(0)
  expect(r.calls).toEqual([])
})
