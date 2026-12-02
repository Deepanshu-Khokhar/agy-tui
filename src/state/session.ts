// Glue between AcpClient and the store. UI calls these actions; it never talks to ACP directly.
import { AcpClient, spawnAgy, type Transport } from "../acp/client"
import type { PermissionOutcome, SessionUpdate } from "../acp/types"
import { batch } from "solid-js"
import { createAppStore } from "./store"

export function createSession(cwd: string, transport: Transport = spawnAgy()) {
  const store = createAppStore(cwd)
  const { state, setState } = store
  // ACP can replay notifications before the session/load reply (and emit updates
  // just as session/new returns). Keep them separate until the switch succeeds.
  let incoming: Map<string, SessionUpdate[]> | undefined

  const client = new AcpClient(transport, {
    onUpdate: (sid, update) => {
      if (sid === state.sessionId) store.applyUpdate(update)
      else if (incoming) {
        const updates = incoming.get(sid)
        if (updates) updates.push(update)
        else incoming.set(sid, [update])
      }
    },
    onPermission: req => {
      if (incoming || req.sessionId !== state.sessionId || state.permission) return Promise.resolve({ outcome: "cancelled" })
      return new Promise<PermissionOutcome>(resolve => {
        setState("permission", {
          request: req,
          options: req.options,
          resolve: outcome => {
            setState("permission", null)
            resolve(outcome)
          },
        })
      })
    },
    onExit: (code, tail) => setState({ status: "error", error: `agy exited with code ${code}. ${tail.trim()}` }),
  })

  const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error)
  const disconnected = () => state.status === "error"

  async function switchSession(resumeId?: string): Promise<boolean> {
    if (incoming || state.permission || (state.status !== "starting" && state.status !== "ready")) return false
    if (resumeId && resumeId === state.sessionId) return false
    const updates = incoming = new Map<string, SessionUpdate[]>()
    if (state.status !== "starting") setState("status", "switching")
    try {
      const result = resumeId
        ? { ...await client.loadSession(resumeId, cwd), sessionId: resumeId }
        : await client.newSession(cwd)
      batch(() => {
        store.clearTranscript()
        setState({ sessionId: result.sessionId, config: [], commands: [], context: { used: 0, size: 0 } })
        for (const update of updates.get(result.sessionId) ?? []) store.applyUpdate(update)
        if (result.configOptions) setState("config", result.configOptions)
        setState("status", "ready")
      })
      return true
    } catch (error) {
      if (!disconnected()) {
        const message = errorMessage(error)
        if (state.sessionId) {
          store.addNotice(`${resumeId ? "Could not resume session" : "Could not start a new session"}: ${message}`, "error")
          setState("status", "ready")
        } else {
          setState({ status: "error", error: message })
        }
      }
      return false
    } finally {
      incoming = undefined
    }
  }

  const actions = {
    async start(resumeId?: string) {
      try {
        const info = await client.initialize()
        setState({
          agentVersion: info.agentInfo?.version ?? "",
          supportsSessionList: !!info.agentCapabilities?.sessionCapabilities?.list,
        })
        if (resumeId) await actions.load(resumeId)
        else await actions.newSession()
      } catch (e) {
        setState({ status: "error", error: errorMessage(e) })
      }
    },

    newSession: () => switchSession(),
    load: (sessionId: string) => switchSession(sessionId),

    async listSessions() {
      if (!state.supportsSessionList) throw new Error("This version of agy does not support listing saved sessions.")
      const result = await client.listSessions(cwd)
      return result.sessions.filter(summary => summary.cwd === cwd)
    },

    async send(text: string) {
      if (state.status !== "ready" || state.permission || !state.sessionId || !text.trim()) return
      store.addUser(text)
      setState("status", "busy")
      try {
        const res = await client.prompt(state.sessionId, [{ type: "text", text }])
        if (disconnected()) return
        setState({ status: "ready", lastUsage: res.usage ?? null })
        if (res.stopReason !== "end_turn") store.addNotice(`Stopped: ${res.stopReason}`)
      } catch (e) {
        if (!disconnected()) {
          store.addNotice(errorMessage(e), "error")
          setState("status", "ready")
        }
      }
    },

    interrupt() {
      if (state.sessionId && state.status === "busy") client.cancel(state.sessionId)
      state.permission?.resolve({ outcome: "cancelled" })
    },

    async setConfig(configId: "model" | "thought_level" | "mode", value: string) {
      const sessionId = state.sessionId
      if ((state.status !== "ready" && state.status !== "busy") || state.permission || !sessionId) return
      try {
        const res = await client.setConfigOption(sessionId, configId, value)
        if (sessionId === state.sessionId && res?.configOptions) setState("config", res.configOptions)
      } catch (e) {
        if (sessionId === state.sessionId) store.addNotice(errorMessage(e), "error")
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
