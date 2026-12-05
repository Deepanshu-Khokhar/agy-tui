import { expect, test } from "bun:test"
import { createSession } from "../src/state/session"
import { fakeAgent } from "./fake-agent"

test("an early launcher exit keeps its code and stderr when initialize fails", async () => {
  let exit!: (code: number, tail: string) => void
  const session = createSession("/work", {
    ...fakeAgent().transport,
    write: () => {}, // initialize is still pending when the child exits
    onClose: cb => { exit = cb },
  })
  const starting = session.actions.start()
  exit(42, "proxy could not start\n")
  await starting
  expect(session.state.status).toBe("error")
  expect(session.state.error).toBe("ACP process exited (code 42). proxy could not start")
})

test("a launcher that exited before the screen mounted is not written to", async () => {
  const fake = fakeAgent()
  let exit!: (code: number, tail: string) => void
  const session = createSession("/work", { ...fake.transport, onClose: cb => { exit = cb } })
  exit(1, "launcher stopped")
  await session.actions.start()
  expect(fake.sent).toHaveLength(0)
  expect(session.state.error).toContain("launcher stopped")
})

test("quit waits for the launcher to finish closing its session", async () => {
  const stopped = Promise.withResolvers<void>()
  const session = createSession("/work", { ...fakeAgent().transport, close: () => stopped.promise })
  let done = false
  const quitting = Promise.resolve(session.actions.quit()).then(() => { done = true })
  await Promise.resolve()
  expect(done).toBe(false)
  stopped.resolve()
  await quitting
  expect(done).toBe(true)
})

test("prompt turn fills the transcript from recorded agy traffic", async () => {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  expect(s.state.sessionId).toBe("fake-session")
  expect(s.state.config.map(c => c.id)).toEqual(["model", "thought_level", "mode"])

  await s.actions.send("edit a.txt")
  expect(s.state.status).toBe("ready")
  expect(s.state.title).toBe("Edit File And Count Lines")

  const kinds = s.state.items.map(i => i.kind)
  expect(kinds[0]).toBe("user")
  expect(kinds).toContain("assistant")
  const tools = s.state.items.filter(i => i.kind === "tool")
  expect(tools.length).toBe(2) // tool_call + tool_call_update merge into one item each
  const edit = tools[0]!
  if (edit.kind !== "tool") throw new Error()
  expect(edit.tool.status).toBe("completed")
  expect(edit.tool.content?.[0]).toMatchObject({ type: "diff", newText: "line one\nline 2\n" })
})

test("setConfig sends set_config_option and stores the result", async () => {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  await s.actions.setConfig("thought_level", "xhigh")
  expect(s.configValue("thought_level")).toBe("xhigh")
  expect(fake.sent.at(-1)).toMatchObject({ method: "session/set_config_option", params: { configId: "thought_level", value: "xhigh" } })
})

test("permission request waits for the user and returns the chosen option", async () => {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  const answer = fake.requestPermission({
    sessionId: "fake-session",
    toolCall: { toolCallId: "t1", title: "rm -rf build", kind: "execute" },
    options: [
      { optionId: "allow", name: "Allow once", kind: "allow_once" },
      { optionId: "deny", name: "Deny", kind: "reject_once" },
    ],
  })
  await Bun.sleep(5)
  expect(s.state.permission?.request.toolCall.title).toBe("rm -rf build")
  s.actions.answerPermission("deny")
  expect(await answer).toEqual({ outcome: { outcome: "selected", optionId: "deny" } })
  expect(s.state.permission).toBeNull()
})

test("session list is scoped to the working directory", async () => {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  expect((await s.actions.listSessions()).map(summary => summary.sessionId)).toEqual(["saved-session"])
  expect(fake.sent.at(-1)).toMatchObject({ method: "session/list", params: { cwd: "/work" } })
})

test("session list is newest first; sessions without a valid time go last", async () => {
  const s = createSession("/work", fakeAgent(undefined, {
    sessions: [
      { sessionId: "old", cwd: "/work", updatedAt: "2026-11-01T00:00:00Z" },
      { sessionId: "undated", cwd: "/work" },
      { sessionId: "new", cwd: "/work", updatedAt: "2026-12-01T00:00:00Z" },
      { sessionId: "bad-date", cwd: "/work", updatedAt: "yesterday" },
    ],
  }).transport)
  await s.actions.start()
  const ids = (await s.actions.listSessions()).map(summary => summary.sessionId)
  expect(ids.slice(0, 2)).toEqual(["new", "old"])
  expect(ids.slice(2).sort()).toEqual(["bad-date", "undated"])
})

test("an agent exit cancels an open permission request so the error screen is not hidden", async () => {
  const fake = fakeAgent()
  let exit!: (code: number, tail: string) => void
  const s = createSession("/work", { ...fake.transport, onClose: cb => { exit = cb } })
  await s.actions.start()
  const answer = fake.requestPermission({
    sessionId: "fake-session",
    toolCall: { toolCallId: "t1", title: "rm -rf build", kind: "execute" },
    options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }],
  })
  await Bun.sleep(5)
  expect(s.state.permission).not.toBeNull()
  exit(1, "agent crashed")
  expect(s.state.permission).toBeNull()
  expect(s.state.status).toBe("error")
  expect(await answer).toEqual({ outcome: { outcome: "cancelled" } })
})

test("no session list request is sent without the advertised capability", async () => {
  const fake = fakeAgent(undefined, { noSessionList: true })
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  await expect(s.actions.listSessions()).rejects.toThrow("does not support listing saved sessions")
  expect(fake.sent.some(message => message.method === "session/list")).toBe(false)
})

test("saved history is committed after a successful load and cleared for a new session", async () => {
  const s = createSession("/work", fakeAgent().transport)
  await s.actions.start()
  s.addUser("Keep until we finish switching")
  const loading = s.actions.load("saved-session")
  expect(s.state.status).toBe("switching")
  expect(s.state.sessionId).toBe("fake-session")
  expect(s.state.items[0]).toMatchObject({ text: "Keep until we finish switching" })
  expect(await loading).toBe(true)
  expect(s.state.sessionId).toBe("saved-session")
  expect(s.state.title).toBe("Saved conversation")
  expect(s.state.items.map(item => item.kind === "user" || item.kind === "assistant" ? item.text : item.kind))
    .toEqual(["A previous request", "A previous reply"])
  expect(s.state.context).toEqual({ used: 12_345, size: 100_000 })
  expect(await s.actions.newSession()).toBe(true)
  expect(s.state.items.length).toBe(0)
  expect(s.state.context).toEqual({ used: 0, size: 0 })
  expect(s.state.title).toBe("New session")
})

test("failed load (even after replay) and failed new session keep the current conversation", async () => {
  const s = createSession("/work", fakeAgent(undefined, { failNewAfterStart: true }).transport)
  await s.actions.start()
  s.addUser("Keep this conversation")
  expect(await s.actions.load("partially-replayed")).toBe(false)
  expect(await s.actions.newSession()).toBe(false)
  expect(s.state.sessionId).toBe("fake-session")
  expect(s.state.status).toBe("ready")
  expect(s.state.items.map(({ id, ...item }) => item)).toEqual([
    { kind: "user", text: "Keep this conversation" },
    { kind: "notice", tone: "error", text: "Could not resume session: test load failure after replay" },
    { kind: "notice", tone: "error", text: "Could not start a new session: test new-session failure" },
  ])
})

test("session switches and duplicate sends are blocked while a reply is running", async () => {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  const run = s.actions.send("first")
  const load = s.actions.load("saved-session")
  const create = s.actions.newSession()
  await s.actions.send("second")
  expect(await load).toBe(false)
  expect(await create).toBe(false)
  await run
  expect(fake.sent.filter(message => message.method === "session/prompt").length).toBe(1)
  expect(s.state.sessionId).toBe("fake-session")
})

test("a permission request for a different session cannot affect the visible session", async () => {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  const answer = await fake.requestPermission({ sessionId: "different-session", toolCall: { toolCallId: "t9" }, options: [] })
  expect(answer).toEqual({ outcome: { outcome: "cancelled" } })
  expect(s.state.permission).toBeNull()
})

// Wraps the fake agent so agy's lines can be rewritten, dropped or extended without editing the shared fake.
// `reply` rewrites the session/prompt reply (null drops it). `update` receives each session/update and
// delivers whatever lines it chooses; it may move the timeline between deliveries.
type Line = any
function scriptedAgent(
  fake: ReturnType<typeof fakeAgent>,
  options: { reply?: (reply: Line) => object | null; update?: (line: Line, deliver: (line: Line) => void) => void } = {},
) {
  let promptId: number | undefined
  let clientLine: (line: string) => void = () => {}
  const deliver = (line: Line) => clientLine(JSON.stringify(line))
  return {
    ...fake.transport,
    write(line: string) {
      const message = JSON.parse(line)
      if (message.method === "session/prompt") promptId = message.id
      fake.transport.write(line)
    },
    onLine(cb: (line: string) => void) {
      clientLine = cb
      fake.transport.onLine(raw => {
        const message = JSON.parse(raw)
        if (message.method === "session/update") {
          if (options.update) options.update(message, deliver)
          else deliver(message)
          return
        }
        if (message.id === undefined || message.id !== promptId) return clientLine(raw)
        const next = options.reply ? options.reply(message) : message
        if (next) deliver(next)
      })
    },
  }
}

/** Test clock. The scripted agent moves it between deliveries, so each line is timed exactly. */
function timeline() {
  let ms = 0
  return { now: () => ms, at: (value: number) => void (ms = value) }
}

const text = (sessionId: string, sessionUpdate: string, value: string): Line => ({
  jsonrpc: "2.0",
  method: "session/update",
  params: { sessionId, update: { sessionUpdate, content: { type: "text", text: value } } },
})
const updateKind = (message: Line) => message.params.update.sessionUpdate as string

const fixtureUsage = { inputTokens: 18888, outputTokens: 661, cachedReadTokens: 24504, cachedWriteTokens: 0, thoughtTokens: 320, totalTokens: 44053 }

test("a completed live reply adds turn stats from dispatch to reply and keeps the raw usage", async () => {
  const tl = timeline()
  const transport = scriptedAgent(fakeAgent(), {
    update: (message, deliver) => {
      tl.at(1400)
      deliver(message)
    },
    reply: message => {
      tl.at(4000)
      return { ...message, result: { stopReason: "end_turn", usage: fixtureUsage } }
    },
  })
  const s = createSession("/work", transport, { now: tl.now })
  await s.actions.start()
  tl.at(1000)
  await s.actions.send("edit a.txt")
  const stats = s.state.items.at(-1)
  expect(stats).toMatchObject({ kind: "turn_stats", stats: { durationMs: 3000, firstTextMs: 400, usage: fixtureUsage } })
  if (stats?.kind !== "turn_stats") throw new Error()
  expect(stats.stats.outputPerSecond).toBeCloseTo(661 / 3, 10)
  expect(stats.stats.cacheHitPercent).toBeCloseTo((24504 / 43392) * 100, 10)
  expect(s.state.lastUsage).toEqual(fixtureUsage)
  expect(s.state.status).toBe("ready")
})

test("thought chunks before the reply do not set firstTextMs", async () => {
  // The fixture's first update is agent_thought_chunk (at 1100). Only assistant text (at 1400) may set first text.
  const tl = timeline()
  const transport = scriptedAgent(fakeAgent(), {
    update: (message, deliver) => {
      tl.at(updateKind(message) === "agent_thought_chunk" ? 1100 : 1400)
      deliver(message)
    },
    reply: message => {
      tl.at(4000)
      return { ...message, result: { stopReason: "end_turn", usage: fixtureUsage } }
    },
  })
  const s = createSession("/work", transport, { now: tl.now })
  await s.actions.start()
  tl.at(1000)
  await s.actions.send("edit a.txt")
  expect(s.state.items.at(-1)).toMatchObject({ kind: "turn_stats", stats: { firstTextMs: 400, durationMs: 3000 } })
})

test("empty assistant chunks never count as first text", async () => {
  // An empty chunk at 1200 must be ignored; the real text at 1400 sets first text (400, not 200).
  const tl = timeline()
  const transport = scriptedAgent(fakeAgent(), {
    update: (message, deliver) => {
      if (updateKind(message) === "agent_message_chunk") {
        tl.at(1200)
        deliver(text("fake-session", "agent_message_chunk", ""))
        tl.at(1400)
      }
      deliver(message)
    },
    reply: message => {
      tl.at(4000)
      return { ...message, result: { stopReason: "end_turn", usage: fixtureUsage } }
    },
  })
  const s = createSession("/work", transport, { now: tl.now })
  await s.actions.start()
  tl.at(1000)
  await s.actions.send("edit a.txt")
  expect(s.state.items.at(-1)).toMatchObject({ kind: "turn_stats", stats: { firstTextMs: 400, durationMs: 3000 } })
})

test("only the first assistant text sets firstTextMs; later chunks do not move it", async () => {
  // Assistant chunks arrive at 1400, then 1900 and 2500. First text must stay 400, not the last chunk's time.
  const tl = timeline()
  let chunks = 0
  const transport = scriptedAgent(fakeAgent(), {
    update: (message, deliver) => {
      if (updateKind(message) === "agent_message_chunk") tl.at(++chunks === 1 ? 1400 : chunks === 2 ? 1900 : 2500)
      deliver(message)
    },
    reply: message => {
      tl.at(4000)
      return { ...message, result: { stopReason: "end_turn", usage: fixtureUsage } }
    },
  })
  const s = createSession("/work", transport, { now: tl.now })
  await s.actions.start()
  tl.at(1000)
  await s.actions.send("edit a.txt")
  expect(chunks).toBeGreaterThan(2)
  expect(s.state.items.at(-1)).toMatchObject({ kind: "turn_stats", stats: { firstTextMs: 400, durationMs: 3000 } })
})

test("a reply with no assistant text has null firstTextMs", async () => {
  const tl = timeline()
  const transport = scriptedAgent(fakeAgent(), {
    update: (message, deliver) => {
      if (updateKind(message) !== "agent_message_chunk") deliver(message)
    },
    reply: message => {
      tl.at(4000)
      return { ...message, result: { stopReason: "end_turn", usage: fixtureUsage } }
    },
  })
  const s = createSession("/work", transport, { now: tl.now })
  await s.actions.start()
  tl.at(1000)
  await s.actions.send("tools only")
  expect(s.state.items.at(-1)).toMatchObject({ kind: "turn_stats", stats: { firstTextMs: null, durationMs: 3000 } })
})

test("assistant text from another session never sets firstTextMs", async () => {
  // A foreign chunk at 1200 must not count; the visible chunk at 1400 is first text (400, not 200).
  const tl = timeline()
  const transport = scriptedAgent(fakeAgent(), {
    update: (message, deliver) => {
      if (updateKind(message) === "agent_message_chunk") {
        tl.at(1200)
        deliver(text("other-session", "agent_message_chunk", "foreign"))
        tl.at(1400)
      }
      deliver(message)
    },
    reply: message => {
      tl.at(4000)
      return { ...message, result: { stopReason: "end_turn", usage: fixtureUsage } }
    },
  })
  const s = createSession("/work", transport, { now: tl.now })
  await s.actions.start()
  tl.at(1000)
  await s.actions.send("edit a.txt")
  expect(s.state.items.at(-1)).toMatchObject({ kind: "turn_stats", stats: { firstTextMs: 400 } })
  expect(s.state.items.some(i => i.kind === "assistant" && i.text.includes("foreign"))).toBe(false)
})

test("loaded history never sets firstTextMs or adds turn stats", async () => {
  const tl = timeline()
  const s = createSession("/work", scriptedAgent(fakeAgent(), { update: (m, deliver) => (tl.at(500), deliver(m)) }), { now: tl.now })
  await s.actions.start()
  expect(await s.actions.load("saved-session")).toBe(true)
  expect(s.state.items.some(i => i.kind === "turn_stats")).toBe(false)
  expect(s.state.items.some(i => i.kind === "assistant" && i.text === "A previous reply")).toBe(true)
})

test("a reply without usage still gets time-only stats and leaves lastUsage unset", async () => {
  const tl = timeline()
  const transport = scriptedAgent(fakeAgent(), {
    update: (message, deliver) => {
      tl.at(100)
      deliver(message)
    },
    reply: message => {
      tl.at(250)
      return { ...message, result: { stopReason: "end_turn" } }
    },
  })
  const s = createSession("/work", transport, { now: tl.now })
  await s.actions.start()
  tl.at(0)
  await s.actions.send("hi")
  expect(s.state.items.at(-1)).toEqual({
    kind: "turn_stats",
    id: expect.any(String),
    stats: { durationMs: 250, firstTextMs: 100, outputPerSecond: null, cacheHitPercent: null },
  })
  expect(s.state.lastUsage).toBeNull()
})

test("a non end_turn stop keeps the stats and adds a separate notice", async () => {
  const tl = timeline()
  const transport = scriptedAgent(fakeAgent(), {
    update: (message, deliver) => {
      tl.at(10)
      deliver(message)
    },
    reply: message => {
      tl.at(1000)
      return { ...message, result: { stopReason: "max_tokens", usage: fixtureUsage } }
    },
  })
  const s = createSession("/work", transport, { now: tl.now })
  await s.actions.start()
  tl.at(0)
  await s.actions.send("long")
  const kinds = s.state.items.map(i => i.kind)
  expect(kinds.slice(-2)).toEqual(["turn_stats", "notice"])
  expect(s.state.items.at(-1)).toMatchObject({ kind: "notice", text: "Stopped: max_tokens" })
})

test("partial and malformed usage does not leak invalid or stale counts into the next footer or sidebar", async () => {
  let n = 0
  const s = createSession("/work", scriptedAgent(fakeAgent(), { reply: m => ({ ...m, result: {
    stopReason: "end_turn", usage: ++n === 1 ? fixtureUsage : { outputTokens: "unknown", inputTokens: 2 },
  } }) }))
  await s.actions.start()
  await s.actions.send("first")
  await s.actions.send("second")
  const rows = s.state.items.filter(item => item.kind === "turn_stats")
  expect(rows).toHaveLength(2)
  expect(rows[0]!.stats.usage?.outputTokens).toBe(661)
  expect(rows[1]!.stats.usage).toEqual({ inputTokens: 2 })
  expect(rows[1]!.stats.cacheHitPercent).toBeNull()
  expect(s.state.lastUsage).toEqual({ inputTokens: 2 })
})

test("a failed request adds no turn stats", async () => {
  const tl = timeline()
  const transport = scriptedAgent(fakeAgent(), {
    update: (message, deliver) => {
      tl.at(10)
      deliver(message)
    },
    reply: message => {
      tl.at(500)
      return { jsonrpc: "2.0", id: message.id, error: { code: -32603, message: "boom" } }
    },
  })
  const s = createSession("/work", transport, { now: tl.now })
  await s.actions.start()
  tl.at(0)
  await s.actions.send("fail")
  expect(s.state.items.some(i => i.kind === "turn_stats")).toBe(false)
  expect(s.state.items.at(-1)).toMatchObject({ kind: "notice", tone: "error", text: "boom" })
  expect(s.state.status).toBe("ready")
})

test("a disconnect during a reply adds no stale turn stats", async () => {
  const tl = timeline()
  let closeCb: (code: number | null, tail: string) => void = () => {}
  const base = scriptedAgent(fakeAgent(), { reply: () => null })
  const transport = {
    ...base,
    onClose(cb: (code: number | null, tail: string) => void) {
      closeCb = cb
    },
  }
  const s = createSession("/work", transport, { now: tl.now })
  await s.actions.start()
  tl.at(0)
  const sending = s.actions.send("hang")
  closeCb(1, "gone")
  await sending
  expect(s.state.status).toBe("error")
  expect(s.state.items.some(i => i.kind === "turn_stats")).toBe(false)
})

test("configured MCP servers are forwarded to both session/new and session/load", async () => {
  const fake = fakeAgent()
  const servers = [{ name: "codebase-memory-mcp", command: "/bin/codebase-memory-mcp", args: [], env: [] }]
  const s = createSession("/work", fake.transport, { mcpServers: servers })
  await s.actions.start()
  await s.actions.load("saved-session")
  await s.actions.newSession()

  const newCalls = fake.sent.filter(m => m.method === "session/new")
  const loadCalls = fake.sent.filter(m => m.method === "session/load")
  expect(newCalls).toHaveLength(2)
  expect(loadCalls).toHaveLength(1)
  for (const call of [...newCalls, ...loadCalls]) {
    expect(call.params.mcpServers).toEqual(servers)
  }
})
