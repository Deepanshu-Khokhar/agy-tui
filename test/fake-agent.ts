// In-memory Transport that acts like `agy acp`: answers requests and replays
// recorded session/update notifications from a fixture on session/prompt.
import { readFileSync } from "node:fs"
import type { Transport } from "../src/acp/client"

export function loadFixture(name: string): any[] {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")
    .split("\n")
    .filter(Boolean)
    .map(l => JSON.parse(l))
}

export function fakeAgent(fixture = "edit-and-shell.ndjson") {
  const msgs = loadFixture(fixture)
  const updates = msgs.filter(m => m.method === "session/update").map(m => m.params.update)
  const config = msgs.find(m => m.result?.configOptions)?.result.configOptions ?? []
  const sent: any[] = []
  let lineCb: (l: string) => void = () => {}
  const emit = (o: object) => queueMicrotask(() => lineCb(JSON.stringify(o)))
  const sid = "fake-session"
  /** Requests the fake agent sends to the client (e.g. permission); resolves with the client's reply. */
  const waiting = new Map<number, (r: any) => void>()

  const transport: Transport = {
    write(line) {
      const m = JSON.parse(line)
      sent.push(m)
      if (m.id != null && !m.method) return waiting.get(m.id)?.(m.result ?? m.error)
      const reply = (result: object) => emit({ jsonrpc: "2.0", id: m.id, result })
      switch (m.method) {
        case "initialize":
          return reply({ protocolVersion: 1, agentInfo: { name: "fake", version: "0.0.0" } })
        case "session/new":
          return reply({ sessionId: sid, configOptions: config })
        case "session/list":
          return reply({ sessions: [{ sessionId: sid, cwd: "/work", title: "Edit File And Count Lines" }] })
        case "session/set_config_option":
          return reply({
            configOptions: config.map((c: any) => (c.id === m.params.configId ? { ...c, currentValue: m.params.value } : c)),
          })
        case "session/prompt":
          for (const u of updates) emit({ jsonrpc: "2.0", method: "session/update", params: { sessionId: sid, update: u } })
          return queueMicrotask(() => reply({ stopReason: "end_turn", usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } }))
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
        waiting.set(id, resolve)
        emit({ jsonrpc: "2.0", id, method: "session/request_permission", params })
      })
    },
  }
}
