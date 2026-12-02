// Single source of UI state. The ACP layer writes here; UI components only read
// `state` and call `actions`.
import { createStore, produce } from "solid-js/store"
import type {
  ConfigOption,
  PermissionOption,
  PermissionOutcome,
  PermissionRequest,
  PromptUsage,
  SessionUpdate,
  SlashCommand,
  ToolCallUpdate,
} from "../acp/types"
import type { TurnStats } from "./turn-stats"

export type TranscriptItem =
  | { kind: "user"; id: string; text: string }
  | { kind: "assistant"; id: string; text: string }
  | { kind: "thought"; id: string; text: string }
  | { kind: "tool"; id: string; tool: ToolCallUpdate }
  | { kind: "plan"; id: string; entries: { content: string; status: string }[] }
  | { kind: "notice"; id: string; text: string; tone: "info" | "error" }
  | { kind: "turn_stats"; id: string; stats: TurnStats }

export interface PendingPermission {
  request: PermissionRequest
  options: PermissionOption[]
  resolve(outcome: PermissionOutcome): void
}

export interface AppState {
  status: "starting" | "ready" | "busy" | "switching" | "error"
  agentVersion: string
  supportsSessionList: boolean
  cwd: string
  sessionId: string | null
  title: string
  items: TranscriptItem[]
  config: ConfigOption[]
  commands: SlashCommand[]
  context: { used: number; size: number }
  lastUsage: PromptUsage | null
  permission: PendingPermission | null
  error: string | null
}

export function createAppStore(cwd: string) {
  const [state, setState] = createStore<AppState>({
    status: "starting",
    agentVersion: "",
    supportsSessionList: false,
    cwd,
    sessionId: null,
    title: "New session",
    items: [],
    config: [],
    commands: [],
    context: { used: 0, size: 0 },
    lastUsage: null,
    permission: null,
    error: null,
  })
  let seq = 0
  const nid = () => `i${++seq}`

  /** Append text to the last item when it has the same kind; otherwise start a new item. */
  const appendText = (kind: "assistant" | "thought" | "user", text: string) =>
    setState(
      produce(s => {
        const last = s.items[s.items.length - 1]
        if (last && last.kind === kind) last.text += text
        else s.items.push({ kind, id: nid(), text })
      }),
    )

  function applyUpdate(u: SessionUpdate) {
    switch (u.sessionUpdate) {
      case "agent_message_chunk":
        if (u.content.type === "text") appendText("assistant", u.content.text)
        return
      case "agent_thought_chunk":
        if (u.content.type === "text") appendText("thought", u.content.text)
        return
      case "user_message_chunk":
        if (u.content.type === "text") appendText("user", u.content.text)
        return
      case "tool_call":
      case "tool_call_update": {
        const { sessionUpdate: _, ...tool } = u
        setState(
          produce(s => {
            const found = s.items.find(i => i.kind === "tool" && i.id === tool.toolCallId)
            if (found && found.kind === "tool") Object.assign(found.tool, tool)
            else s.items.push({ kind: "tool", id: tool.toolCallId, tool })
          }),
        )
        return
      }
      case "plan":
        setState(
          produce(s => {
            const last = s.items[s.items.length - 1]
            if (last?.kind === "plan") last.entries = u.entries
            else s.items.push({ kind: "plan", id: nid(), entries: u.entries })
          }),
        )
        return
      case "usage_update":
        setState("context", { used: u.used, size: u.size })
        return
      case "session_info_update":
        if (u.title) setState("title", u.title)
        return
      case "config_option_update":
        setState("config", u.configOptions)
        return
      case "current_mode_update":
        setState(
          produce(s => {
            const mode = s.config.find(c => c.id === "mode")
            if (mode) mode.currentValue = u.currentModeId
          }),
        )
        return
      case "available_commands_update":
        setState("commands", u.availableCommands)
        return
    }
  }

  return {
    state,
    setState,
    applyUpdate,
    addUser: (text: string) => setState("items", items => [...items, { kind: "user", id: nid(), text }]),
    addNotice: (text: string, tone: "info" | "error" = "info") =>
      setState("items", items => [...items, { kind: "notice", id: nid(), text, tone }]),
    /** Appended when a live prompt reply arrives. Never used for replayed history. */
    addTurnStats: (stats: TurnStats) => setState("items", items => [...items, { kind: "turn_stats", id: nid(), stats }]),
    clearTranscript: () => setState({ items: [], title: "New session", lastUsage: null }),
    configValue: (id: string) => state.config.find(c => c.id === id)?.currentValue,
  }
}

export type AppStore = ReturnType<typeof createAppStore>
