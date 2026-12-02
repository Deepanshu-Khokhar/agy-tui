// Glue between AcpClient and the store. UI calls these actions; it never talks to ACP directly.
import { AcpClient, spawnAgy, type Transport } from "../acp/client"
import type { PermissionOutcome } from "../acp/types"
import { createAppStore } from "./store"

export function createSession(cwd: string, transport: Transport = spawnAgy()) {
  const store = createAppStore(cwd)
  const { state, setState } = store

  const client = new AcpClient(transport, {
    onUpdate: (sid, update) => {
      if (sid === state.sessionId) store.applyUpdate(update)
    },
    onPermission: req =>
      new Promise<PermissionOutcome>(resolve => {
        setState("permission", {
          request: req,
          options: req.options,
          resolve: outcome => {
            setState("permission", null)
            resolve(outcome)
          },
        })
      }),
    onExit: (code, tail) => setState({ status: "error", error: `agy exited with code ${code}. ${tail.trim()}` }),
  })

  const fail = (e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e)
    store.addNotice(msg, "error")
    setState("status", state.sessionId ? "ready" : "error")
  }

  const actions = {
    async start(resumeId?: string) {
      try {
        const info = await client.initialize()
        setState("agentVersion", info.agentInfo?.version ?? "")
        if (resumeId) await actions.load(resumeId)
        else await actions.newSession()
      } catch (e) {
        setState({ status: "error", error: e instanceof Error ? e.message : String(e) })
      }
    },

    async newSession() {
      if (state.sessionId && state.status === "busy") client.cancel(state.sessionId)
      store.clearTranscript()
      const res = await client.newSession(state.cwd)
      setState({ sessionId: res.sessionId, status: "ready", config: res.configOptions ?? state.config })
    },

    async load(sessionId: string) {
      store.clearTranscript()
      setState({ sessionId, status: "busy" })
      try {
        const res = await client.loadSession(sessionId, state.cwd)
        if (res?.configOptions) setState("config", res.configOptions)
        setState("status", "ready")
      } catch (e) {
        fail(e)
      }
    },

    listSessions: () => client.listSessions().then(r => r.sessions),

    async send(text: string) {
      if (!state.sessionId || !text.trim()) return
      store.addUser(text)
      setState("status", "busy")
      try {
        const res = await client.prompt(state.sessionId, [{ type: "text", text }])
        setState({ status: "ready", lastUsage: res.usage ?? null })
        if (res.stopReason !== "end_turn") store.addNotice(`Stopped: ${res.stopReason}`)
      } catch (e) {
        fail(e)
      }
    },

    interrupt() {
      if (state.sessionId && state.status === "busy") client.cancel(state.sessionId)
      state.permission?.resolve({ outcome: "cancelled" })
    },

    async setConfig(configId: "model" | "thought_level" | "mode", value: string) {
      if (!state.sessionId) return
      try {
        const res = await client.setConfigOption(state.sessionId, configId, value)
        if (res?.configOptions) setState("config", res.configOptions)
      } catch (e) {
        fail(e)
      }
    },

    answerPermission(optionId: string | null) {
      state.permission?.resolve(optionId ? { outcome: "selected", optionId } : { outcome: "cancelled" })
    },

    quit() {
      client.close()
    },
  }

  return { ...store, actions }
}

export type Session = ReturnType<typeof createSession>
