// Transport tests for spawnAgy. Fake `bili` and `agy` shell scripts sit first on PATH, so no real agent,
// proxy or model traffic runs. Each fake records what it saw under AGY_TEST_DIR. The fakes model the real
// shutdown contract: bili reacts to stdin EOF by cleaning up its own children (FAKE_BILI_MODE unset).
import { afterEach, beforeEach, expect, test } from "bun:test"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { AcpClient, CLOSE_GRACE_MS, KILL_ESCALATION_MS, spawnAgy, type Transport } from "../src/acp/client"

const CLIENT_MODULE = fileURLToPath(new URL("../src/acp/client.ts", import.meta.url))

// bili: verifies the wrapper argv, optionally starts a background member in the same group, runs agy in the
// foreground, and on return (stdin EOF reached agy) kills its own background member, like the real bili.
// Its TERM trap records the signal, so tests can tell graceful EOF shutdown from a TERM fallback.
const FAKE_BILI = `#!/bin/sh
d="$AGY_TEST_DIR"
printf '%s\\n' "$@" > "$d/bili.argv"
if [ "$1" != "--no-auto-update" ] || [ "$2" != "antigravity" ] || [ "$3" != "acp" ]; then echo "bad argv" >&2; exit 4; fi
trap 'echo TERM >> "$d/signals"; exit 143' TERM
case "$FAKE_BILI_MODE" in
  fail) echo boom >&2; exit 3 ;;
  orphan) sleep 60 >/dev/null 2>&1 & echo $! > "$d/orphan.pid" ;;
  stubborn) sh -c 'trap "" TERM; exec sleep 60' >/dev/null 2>&1 & echo $! > "$d/orphan.pid" ;;
esac
shift 3
agy acp "$@"
if [ -f "$d/orphan.pid" ]; then kill "$(cat "$d/orphan.pid")" 2>/dev/null; fi
echo eof > "$d/eof"
exit 0
`

// agy: records argv and its pid, then answers each JSON-RPC request line with a matching id until stdin EOF.
// FAKE_AGY_MODE=stuck makes it hang after EOF, so only a signal can end it.
// FAKE_AGY_MODE=unterminated answers the first request without a trailing newline, then exits.
const FAKE_AGY = `#!/bin/sh
d="$AGY_TEST_DIR"
printf '%s\\n' "$@" > "$d/agy.argv"
echo $$ > "$d/agy.pid"
if [ "$FAKE_AGY_MODE" = unterminated ]; then
  IFS= read -r line
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\\([0-9][0-9]*\\).*/\\1/p')
  printf '{"jsonrpc":"2.0","id":%s,"result":{"protocolVersion":1}}' "$id"
  exit 0
fi
while IFS= read -r line; do
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\\([0-9][0-9]*\\).*/\\1/p')
  [ -n "$id" ] && printf '{"jsonrpc":"2.0","id":%s,"result":{"protocolVersion":1}}\\n' "$id"
done
if [ "$FAKE_AGY_MODE" = stuck ]; then sleep 60; fi
exit 0
`

let root = ""
let bin = ""
let saved: Record<string, string | undefined> = {}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "agy-tui-bili-transport-"))
  bin = join(root, "bin")
  mkdirSync(bin)
  saved = {
    PATH: process.env.PATH,
    AGY_TEST_DIR: process.env.AGY_TEST_DIR,
    FAKE_BILI_MODE: process.env.FAKE_BILI_MODE,
    FAKE_AGY_MODE: process.env.FAKE_AGY_MODE,
  }
  process.env.AGY_TEST_DIR = root
  // Don't fall through to an actual agy or bili installed in a system directory.
  for (const cmd of ["sh", "cat", "sed", "sleep"]) symlinkSync(Bun.which(cmd)!, join(bin, cmd))
  process.env.PATH = bin
  delete process.env.FAKE_BILI_MODE
  delete process.env.FAKE_AGY_MODE
  writeBin("bili", FAKE_BILI)
  writeBin("agy", FAKE_AGY)
})

afterEach(() => {
  // Only pids recorded by this test's fakes are signalled, as cleanup for failing runs.
  for (const f of ["orphan.pid", "agy.pid"]) {
    const p = join(root, f)
    if (!existsSync(p)) continue
    try {
      const pid = Number(readFileSync(p, "utf8").trim())
      if (Number.isSafeInteger(pid) && pid > 1 && alive(pid)) process.kill(pid, "SIGKILL")
    } catch {}
  }
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  rmSync(root, { recursive: true, force: true })
})

function writeBin(name: string, body: string) {
  const p = join(bin, name)
  writeFileSync(p, body)
  chmodSync(p, 0o755)
}

/** True while the pid exists and is not a zombie. */
function alive(pid: number): boolean {
  try {
    return !/\) Z /.test(readFileSync(`/proc/${pid}/stat`, "utf8"))
  } catch {
    return false
  }
}

async function waitFor(cond: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (cond()) return true
    await Bun.sleep(20)
  }
  return cond()
}

const read = (f: string) => readFileSync(join(root, f), "utf8")
const pidOf = (f: string) => Number(read(f).trim())
const exists = (f: string) => existsSync(join(root, f))

function client(t: Transport, onExit?: (code: number | null) => void) {
  return new AcpClient(t, {
    onUpdate() {},
    onPermission: () => Promise.reject(new Error("unused")),
    onExit,
  })
}

test("direct spawnAgy runs `agy acp` with args and round-trips without a wrapper", async () => {
  const c = client(spawnAgy(["--agent", "x"], false))
  expect(await c.initialize()).toMatchObject({ protocolVersion: 1 })
  expect(read("agy.argv")).toBe("acp\n--agent\nx\n")
  expect(exists("bili.argv")).toBe(false)
  c.close()
})

test("a final reply without a trailing newline is still delivered", async () => {
  process.env.FAKE_AGY_MODE = "unterminated"
  const c = client(spawnAgy([], false))
  expect(await c.initialize()).toMatchObject({ protocolVersion: 1 })
  await c.close()
})

test("direct close kills the child without a graceful wait", async () => {
  let exitCode: number | null | undefined
  const c = client(spawnAgy([], false), code => (exitCode = code))
  await c.initialize()
  const agy = pidOf("agy.pid")
  const started = Date.now()
  await c.close()
  expect(await waitFor(() => exitCode !== undefined, 3000)).toBe(true)
  expect(Date.now() - started).toBeLessThan(CLOSE_GRACE_MS)
  expect(await waitFor(() => !alive(agy), 2000)).toBe(true)
})

test("the default transport wraps antigravity acp with --no-auto-update and passes args literally", async () => {
  const hostile = "a b;c"
  const c = client(spawnAgy(["--agent", hostile]))
  expect(await c.initialize()).toMatchObject({ protocolVersion: 1 })
  expect(read("bili.argv")).toBe(`--no-auto-update\nantigravity\nacp\n--agent\n${hostile}\n`)
  expect(read("agy.argv")).toBe(`acp\n--agent\n${hostile}\n`)
  await c.close()
})

test("close sends stdin EOF and lets bili clean up its own children; no TERM is needed", async () => {
  process.env.FAKE_BILI_MODE = "orphan"
  const c = client(spawnAgy([], true))
  await c.initialize()
  const orphan = pidOf("orphan.pid")
  const agy = pidOf("agy.pid")
  expect(alive(orphan)).toBe(true)
  const started = Date.now()
  await c.close()
  expect(Date.now() - started).toBeLessThan(CLOSE_GRACE_MS)
  expect(exists("eof")).toBe(true) // bili got EOF and ran its cleanup
  expect(exists("signals")).toBe(false) // nothing was signalled
  expect(await waitFor(() => !alive(orphan), 2000)).toBe(true)
  expect(await waitFor(() => !alive(agy), 2000)).toBe(true)
}, 20000)

test("close is idempotent: repeated calls share one shutdown and onClose fires once", async () => {
  let exits = 0
  const c = client(spawnAgy([], true), () => exits++)
  await c.initialize()
  const first = c.close()
  const second = c.close()
  c.close()
  await Promise.all([first, second])
  expect(await waitFor(() => exits === 1, 3000)).toBe(true)
  await Bun.sleep(100)
  expect(exits).toBe(1)
}, 20000)

test("a wrapper that ignores stdin EOF is TERMed after the grace period", async () => {
  process.env.FAKE_AGY_MODE = "stuck"
  const c = client(spawnAgy([], true))
  await c.initialize()
  const agy = pidOf("agy.pid")
  const started = Date.now()
  await c.close()
  const elapsed = Date.now() - started
  expect(elapsed).toBeGreaterThanOrEqual(CLOSE_GRACE_MS - 200)
  expect(elapsed).toBeLessThan(CLOSE_GRACE_MS + KILL_ESCALATION_MS)
  expect(read("signals")).toContain("TERM") // bili's TERM trap ran
  expect(await waitFor(() => !alive(agy), 2000)).toBe(true)
}, 20000)

test("a group member that ignores TERM is SIGKILLed after the TERM grace period", async () => {
  process.env.FAKE_BILI_MODE = "stubborn"
  process.env.FAKE_AGY_MODE = "stuck"
  const c = client(spawnAgy([], true))
  await c.initialize()
  const stubborn = pidOf("orphan.pid")
  const started = Date.now()
  await c.close()
  expect(Date.now() - started).toBeGreaterThanOrEqual(CLOSE_GRACE_MS + KILL_ESCALATION_MS - 200)
  expect(await waitFor(() => !alive(stubborn), 2000)).toBe(true)
}, 30000)

test("early bili failure surfaces the exit code and stderr tail and never runs agy", async () => {
  process.env.FAKE_BILI_MODE = "fail"
  const t = spawnAgy([], true)
  const closed = new Promise<{ code: number | null; tail: string }>(resolve =>
    t.onClose((code, tail) => resolve({ code, tail })),
  )
  const result = await closed
  expect(result.code).toBe(3)
  expect(result.tail).toContain("boom")
  expect(exists("agy.argv")).toBe(false)
  await t.close() // already exited: must return without waiting for the grace period
})

test("missing bili fails early with a --no-billion-context recovery and does not start agy", () => {
  rmSync(join(bin, "bili"))
  expect(() => spawnAgy([], true)).toThrow(/bili.*--no-billion-context/)
  expect(exists("agy.argv")).toBe(false)
})

test("missing agy fails early when billionContext is requested and does not start bili", () => {
  rmSync(join(bin, "agy"))
  expect(() => spawnAgy([], true)).toThrow(/agy/)
  expect(exists("bili.argv")).toBe(false)
})

// Parent-termination cases run in a child Bun process. The child never calls close(). Its death must end
// the wrapper through stdin EOF alone, so bili and its children clean up without any signal from us.
async function parentCase(mode: "exit" | "sigterm" | "sigkill") {
  process.env.FAKE_BILI_MODE = "orphan"
  const go = join(root, "go")
  writeFileSync(
    join(root, "child.ts"),
    `import { AcpClient, spawnAgy } from ${JSON.stringify(CLIENT_MODULE)}
const c = new AcpClient(spawnAgy([], true), { onUpdate() {}, onPermission: () => Promise.reject(new Error("unused")) })
await c.initialize()
await Bun.write(${JSON.stringify(join(root, "ready"))}, "1")
${mode === "exit" ? `while (!(await Bun.file(${JSON.stringify(go)}).exists())) await Bun.sleep(10)\nprocess.exit(0)` : "await new Promise(() => {})"}
`,
  )
  const child = Bun.spawn([process.execPath, join(root, "child.ts")], {
    env: process.env,
    stdout: "ignore",
    stderr: "ignore",
  })
  expect(await waitFor(() => exists("ready"), 8000)).toBe(true)
  const orphan = pidOf("orphan.pid")
  const agy = pidOf("agy.pid")
  expect(alive(orphan)).toBe(true)
  expect(alive(agy)).toBe(true)
  if (mode === "exit") await Bun.write(go, "1")
  else child.kill(mode === "sigterm" ? "SIGTERM" : "SIGKILL")
  await child.exited
  expect(await waitFor(() => exists("eof"), 5000)).toBe(true)
  expect(await waitFor(() => !alive(orphan), 3000)).toBe(true)
  expect(await waitFor(() => !alive(agy), 3000)).toBe(true)
  expect(exists("signals")).toBe(false)
}

test("parent process.exit ends the wrapper through stdin EOF with no orphan left", async () => {
  await parentCase("exit")
}, 20000)

test("parent SIGTERM ends the wrapper through stdin EOF with no orphan left", async () => {
  await parentCase("sigterm")
}, 20000)

test("parent SIGKILL ends the wrapper through stdin EOF with no orphan left", async () => {
  await parentCase("sigkill")
}, 20000)
