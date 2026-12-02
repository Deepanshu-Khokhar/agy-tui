// Black-box CLI and resolver tests for codebase-memory-mcp startup: each CLI test runs the real
// entry point in a child Bun process whose PATH holds only fake binaries. HOME and XDG are temp
// dirs, so no real account, prefs or secrets are touched.
import { afterEach, beforeEach, expect, test } from "bun:test"
import { existsSync, readFileSync, rmSync } from "node:fs"
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { CODEBASE_MEMORY_MCP_NAME, resolveCodebaseMemory } from "../src/acp/client"

const REPO = resolve(import.meta.dir, "..")
const CHILD_DEADLINE_MS = 10_000
const TEST_TIMEOUT_MS = 30_000

// POSIX sh fake for agy/bili: logs invocations, answers initialize + session/new + session/load
// so the real entry point reaches session start and sends its mcpServers list.
const FAKE_AGY = `#!/bin/sh
{ printf '%s\\0' "agy" "$@"; printf '\\n'; } >> "$AGY_TUI_TEST_LOG"
if [ "$1" = agents ]; then
  printf 'titan-lead\\nreviewer\\n'
  exit 0
fi
while IFS= read -r line; do
  printf '%s\\n' "$line" >> "$AGY_TUI_RPC_LOG"
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\\([0-9][0-9]*\\).*/\\1/p')
  case "$line" in
    *'"method":"initialize"'*)
      printf '{"jsonrpc":"2.0","id":%s,"result":{"protocolVersion":1}}\\n' "$id"
      ;;
    *'"method":"session/new"'*)
      printf '{"jsonrpc":"2.0","id":%s,"result":{"sessionId":"fake-1"}}\\n' "$id"
      exit 0
      ;;
    *'"method":"session/load"'*)
      printf '{"jsonrpc":"2.0","id":%s,"result":{}}\\n' "$id"
      exit 0
      ;;
  esac
done
exit 0
`

const FAKE_BILI = `#!/bin/sh
{ printf '%s\\0' "bili" "$@"; printf '\\n'; } >> "$AGY_TUI_TEST_LOG"
shift 3
exec agy acp "$@"
`

const FAKE_CBM = `#!/bin/sh
exit 0
`

let root: string
let bin: string
let xdg: string
let log: string
let rpcLog: string
let runs = 0
let savedPath: string | undefined

const prefsPath = () => join(xdg, "agy-tui", "prefs.json")
const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "")

beforeEach(async () => {
  savedPath = process.env.PATH
  root = await mkdtemp(join(tmpdir(), "agy-cbm-cli-test-"))
  bin = join(root, "bin")
  xdg = join(root, "xdg")
  log = join(root, "calls.log")
  rpcLog = join(root, "rpc.log")
  await mkdir(bin)
  await mkdir(join(root, "home"))
  await mkdir(join(xdg, "agy-tui"), { recursive: true })
  // Keep sed available inside the restricted PATH for FAKE_AGY.
  const sed = Bun.which("sed")!
  await writeFile(join(bin, "sed"), `#!/bin/sh\nexec ${JSON.stringify(sed)} "$@"\n`)
  await chmod(join(bin, "sed"), 0o755)
})

afterEach(async () => {
  if (savedPath === undefined) delete process.env.PATH
  else process.env.PATH = savedPath
  await rm(root, { recursive: true, force: true })
})

async function installFakes(options: { cbm?: boolean; bili?: boolean } = {}) {
  const { cbm = true, bili = true } = options
  await writeFile(join(bin, "agy"), FAKE_AGY)
  await chmod(join(bin, "agy"), 0o755)
  if (bili) {
    await writeFile(join(bin, "bili"), FAKE_BILI)
    await chmod(join(bin, "bili"), 0o755)
  }
  if (cbm) {
    await writeFile(join(bin, CODEBASE_MEMORY_MCP_NAME), FAKE_CBM)
    await chmod(join(bin, CODEBASE_MEMORY_MCP_NAME), 0o755)
  }
}

const savePrefs = (prefs: Record<string, unknown>) => writeFile(prefsPath(), JSON.stringify(prefs))

function readCalls(): { tool: string; args: string[] }[] {
  const lines = read(log).split("\n")
  lines.pop()
  return lines.filter(Boolean).map(record => {
    const [tool, ...args] = record.split("\0").slice(0, -1)
    return { tool, args }
  })
}

function readRpc(): any[] {
  return read(rpcLog)
    .split("\n")
    .filter(Boolean)
    .flatMap(line => {
      try {
        return [JSON.parse(line)]
      } catch {
        return []
      }
    })
}

async function launch(args: string[]) {
  const out = join(root, `stdout-${runs}.txt`)
  const err = join(root, `stderr-${runs++}.txt`)
  rmSync(log, { force: true })
  rmSync(rpcLog, { force: true })
  const child = Bun.spawn([process.execPath, join(REPO, "src", "index.tsx"), ...args], {
    cwd: REPO,
    stdin: "ignore",
    stdout: Bun.file(out),
    stderr: Bun.file(err),
    env: {
      PATH: bin,
      HOME: join(root, "home"),
      XDG_CONFIG_HOME: xdg,
      AGY_TUI_TEST_LOG: log,
      AGY_TUI_RPC_LOG: rpcLog,
      TERM: "xterm-256color",
    },
  })
  let exited = false
  void child.exited.then(() => (exited = true))
  const deadline = Date.now() + CHILD_DEADLINE_MS
  while (!exited && Date.now() < deadline && !readRpc().some(m => m.method === "session/new" || m.method === "session/load")) {
    await Bun.sleep(25)
  }
  if (!exited) child.kill("SIGKILL")
  const exitCode = await child.exited
  return { calls: readCalls(), rpc: readRpc(), exitCode, stdout: read(out).slice(-4000), stderr: read(err).slice(-4000) }
}

const cliTest = (name: string, fn: () => Promise<void>) => test(name, fn, TEST_TIMEOUT_MS)

test("resolveCodebaseMemory resolves binary on PATH and fails closed when absent", async () => {
  await installFakes({ cbm: true })
  process.env.PATH = bin
  expect(resolveCodebaseMemory(true)).toEqual([
    { name: CODEBASE_MEMORY_MCP_NAME, command: join(bin, CODEBASE_MEMORY_MCP_NAME), args: [], env: [] },
  ])
  expect(resolveCodebaseMemory(false)).toEqual([])

  rmSync(join(bin, CODEBASE_MEMORY_MCP_NAME))
  expect(() => resolveCodebaseMemory(true)).toThrow(/codebase-memory-mcp.*--no-codebase-memory/)
  expect(resolveCodebaseMemory(false)).toEqual([])
})

cliTest("plain agy-tui attaches codebase-memory-mcp on session/new with no preferences file", async () => {
  await installFakes()
  const r = await launch([])
  const sessionNew = r.rpc.find(m => m.method === "session/new")
  expect(sessionNew?.params.mcpServers).toEqual([
    { name: CODEBASE_MEMORY_MCP_NAME, command: join(bin, CODEBASE_MEMORY_MCP_NAME), args: [], env: [] },
  ])
  expect(existsSync(prefsPath())).toBe(false)
})

cliTest("agy-tui -r <id> attaches codebase-memory-mcp on session/load", async () => {
  await installFakes()
  const r = await launch(["-r", "saved-123"])
  const sessionLoad = r.rpc.find(m => m.method === "session/load")
  expect(sessionLoad?.params.sessionId).toBe("saved-123")
  expect(sessionLoad?.params.mcpServers).toEqual([
    { name: CODEBASE_MEMORY_MCP_NAME, command: join(bin, CODEBASE_MEMORY_MCP_NAME), args: [], env: [] },
  ])
})

cliTest("plain agy-tui respects saved codebaseMemory: false even when binary is absent", async () => {
  await installFakes({ cbm: false })
  await savePrefs({ codebaseMemory: false })
  const r = await launch([])
  const sessionNew = r.rpc.find(m => m.method === "session/new")
  expect(sessionNew?.params.mcpServers).toEqual([])
})

cliTest("--no-codebase-memory overrides saved true for one launch only", async () => {
  await installFakes()
  await savePrefs({ codebaseMemory: true })
  const before = read(prefsPath())
  const skipped = await launch(["--no-codebase-memory"])
  expect(skipped.rpc.find(m => m.method === "session/new")?.params.mcpServers).toEqual([])
  expect(read(prefsPath())).toBe(before)

  const next = await launch([])
  expect(next.rpc.find(m => m.method === "session/new")?.params.mcpServers).toEqual([
    { name: CODEBASE_MEMORY_MCP_NAME, command: join(bin, CODEBASE_MEMORY_MCP_NAME), args: [], env: [] },
  ])
})

cliTest("--codebase-memory overrides saved false for one launch only", async () => {
  await installFakes()
  await savePrefs({ codebaseMemory: false })
  const before = read(prefsPath())
  const forced = await launch(["--codebase-memory"])
  expect(forced.rpc.find(m => m.method === "session/new")?.params.mcpServers).toEqual([
    { name: CODEBASE_MEMORY_MCP_NAME, command: join(bin, CODEBASE_MEMORY_MCP_NAME), args: [], env: [] },
  ])
  expect(read(prefsPath())).toBe(before)
})

cliTest("contradictory flags exit 2 before any child starts, in either order", async () => {
  await installFakes()
  await savePrefs({ codebaseMemory: true })
  for (const args of [
    ["--codebase-memory", "--no-codebase-memory"],
    ["--no-codebase-memory", "--codebase-memory"],
  ]) {
    const r = await launch(args)
    expect(r.exitCode).toBe(2)
    expect(r.stderr).toContain("Choose either --codebase-memory or --no-codebase-memory, not both.")
    expect(r.calls).toEqual([])
  }
})

cliTest("missing codebase-memory-mcp fails closed: exit 1, names --no-codebase-memory, never launches bili or agy acp", async () => {
  await installFakes({ cbm: false })
  const r = await launch([])
  expect(r.exitCode).toBe(1)
  expect(r.stderr).toContain("codebase-memory-mcp")
  expect(r.stderr).toContain("--no-codebase-memory")
  expect(r.calls).toEqual([{ tool: "agy", args: ["agents"] }])

  const bypassed = await launch(["--no-codebase-memory"])
  expect(bypassed.rpc.find(m => m.method === "session/new")?.params.mcpServers).toEqual([])
})

cliTest("--help exits 0 and documents codebase-memory-mcp without starting any child", async () => {
  await installFakes({ cbm: false })
  const r = await launch(["--help"])
  expect(r.exitCode).toBe(0)
  expect(r.stdout).toMatch(/codebase-memory-mcp[^\n]*by default/i)
  expect(r.stdout).toContain("--no-codebase-memory")
  expect(r.calls).toEqual([])
})

cliTest("--install-titan-lead exits 0 even when codebase-memory-mcp is missing", async () => {
  await installFakes({ cbm: false })
  const r = await launch(["--install-titan-lead"])
  expect(r.exitCode).toBe(0)
  expect(r.calls).toEqual([])
})
