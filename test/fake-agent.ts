// In-memory Transport that acts like `agy acp`: answers requests and replays
// recorded session/update notifications from a fixture on session/prompt.
import { readFileSync } from "node:fs"
import type { Transport } from "../src/acp/client"
import type { SessionSummary } from "../src/acp/types"

export function loadFixture(name: string): any[] {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")
    .split("\n")
    .filter(Boolean)
    .map(l => JSON.parse(l))
}

export function fakeAgent(
  fixture = "edit-and-shell.ndjson",
  options: { failNewAfterStart?: boolean; noSessionList?: boolean; sessions?: SessionSummary[]; holdPrompt?: boolean } = {},
) {
  const msgs = loadFixture(fixture)
  const updates = msgs.filter(m => m.method === "session/update").map(m => m.params.update)
  const config = msgs.find(m => m.result?.configOptions)?.result.configOptions ?? []
  const promptResult = msgs.find(m => m.result?.stopReason)?.result ?? { stopReason: "end_turn" }
  const sent: any[] = []
  let lineCb: (l: string) => void = () => {}
  const emit = (o: object) => queueMicrotask(() => lineCb(JSON.stringify(o)))
  let newest = 0
  const saved: SessionSummary[] = options.sessions ?? [
    { sessionId: "saved-session", cwd: "/work", title: "Saved conversation", updatedAt: "2026-11-01T12:00:00Z" },
    { sessionId: "other-workspace", cwd: "/elsewhere", title: "Unrelated project" },
  ]
  /** Requests the fake agent sends to the client (e.g. permission); resolves with the client's reply. */
  const waiting = new Map<number, (r: any) => void>()

  const transport: Transport = {
    write(line) {
      const m = JSON.parse(line)
      sent.push(m)
      if (m.id != null && !m.method) return waiting.get(m.id)?.(m.result ?? m.error)
      const reply = (result: object) => emit({ jsonrpc: "2.0", id: m.id, result })
      const fail = (message: string) => emit({ jsonrpc: "2.0", id: m.id, error: { code: -32603, message } })
      const update = (sessionId: string, u: object) =>
        emit({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update: u } })
      switch (m.method) {
        case "initialize":
          return reply({
            protocolVersion: 1,
            agentInfo: { name: "fake", version: "0.0.0" },
            agentCapabilities: options.noSessionList ? {} : { sessionCapabilities: { list: {} } },
          })
        case "session/new": {
          if (newest > 0 && options.failNewAfterStart) return fail("test new-session failure")
          const sessionId = newest++ === 0 ? "fake-session" : `fake-session-${newest}`
          return reply({ sessionId, configOptions: config })
        }
        case "session/list":
          return reply({ sessions: saved })
        case "session/load": {
          const sessionId = m.params.sessionId
          if (sessionId !== "saved-session" && sessionId !== "partially-replayed") return fail("session not found")
          update(sessionId, { sessionUpdate: "session_info_update", title: "Saved conversation" })
          update(sessionId, { sessionUpdate: "user_message_chunk", content: { type: "text", text: "A previous request" } })
          update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "A previous reply" } })
          update(sessionId, { sessionUpdate: "usage_update", used: 12_345, size: 100_000 })
          return sessionId === "partially-replayed" ? fail("test load failure after replay") : reply({ configOptions: config })
        }
        case "session/set_config_option":
          return reply({
            configOptions: config.map((c: any) => (c.id === m.params.configId ? { ...c, currentValue: m.params.value } : c)),
          })
        case "session/prompt":
          for (const u of updates) update(m.params.sessionId, u)
          // A stuck agent: the request stays open so tests can exercise interrupts.
          if (options.holdPrompt) return
          return queueMicrotask(() => reply(promptResult))
        case "session/cancel":
          return
        default:
          if (m.id != null) emit({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "unsupported" } })
      }
    },
    onLine: cb => (lineCb = cb),
    onClose: () => {},
    close: () => {},
  }

  let reqId = 1000
  return {
    transport,
    sent,
    /** Ask the client for permission the way agy does. */
    requestPermission(params: object) {
      const id = ++reqId
      return new Promise(resolve => {
        waiting.set(id, result => {
          waiting.delete(id)
          resolve(result)
        })
        emit({ jsonrpc: "2.0", id, method: "session/request_permission", params })
      })
    },
  }
}
