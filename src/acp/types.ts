// Shapes observed from `agy acp` 1.5.22 (see test/fixtures/*.ndjson).
// Only the fields the UI reads are typed; everything else stays `unknown`.

export type ContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string }
  | { type: "resource_link"; uri: string; name?: string }

export interface McpServer {
  name: string
  command: string
  args: string[]
  env: { name: string; value: string }[]
}

export type ToolStatus = "pending" | "in_progress" | "completed" | "failed"

export type ToolKind =
  | "read"
  | "edit"
  | "delete"
  | "move"
  | "search"
  | "execute"
  | "think"
  | "fetch"
  | "other"

export type ToolContent =
  | { type: "diff"; path: string; oldText?: string | null; newText: string }
  | { type: "content"; content: ContentBlock }
  | { type: "terminal"; terminalId: string }

export interface ToolCallUpdate {
  toolCallId: string
  name?: string
  title?: string
  kind?: ToolKind
  status?: ToolStatus
  args?: Record<string, unknown>
  rawInput?: Record<string, unknown>
  rawOutput?: { output?: string; exit_code?: number } & Record<string, unknown>
  content?: ToolContent[]
  locations?: { path: string; line?: number }[]
}

export interface ConfigOption {
  id: string // "model" | "thought_level" | "mode"
  name: string
  category: string
  type: "select"
  currentValue: string
  options: { value: string; name: string; description?: string }[]
}

export interface SlashCommand {
  name: string
  description: string
}

export type SessionUpdate =
  | { sessionUpdate: "agent_message_chunk"; content: ContentBlock }
  | { sessionUpdate: "agent_thought_chunk"; content: ContentBlock }
  | { sessionUpdate: "user_message_chunk"; content: ContentBlock }
  | ({ sessionUpdate: "tool_call" } & ToolCallUpdate)
  | ({ sessionUpdate: "tool_call_update" } & ToolCallUpdate)
  | { sessionUpdate: "plan"; entries: { content: string; status: string; priority?: string }[] }
  | { sessionUpdate: "usage_update"; used: number; size: number }
  | { sessionUpdate: "session_info_update"; title?: string }
  | { sessionUpdate: "config_option_update"; configOptions: ConfigOption[] }
  | { sessionUpdate: "current_mode_update"; currentModeId: string }
  | { sessionUpdate: "available_commands_update"; availableCommands: SlashCommand[] }

export interface PermissionOption {
  optionId: string
  name: string
  kind: "allow_once" | "allow_always" | "reject_once" | "reject_always"
}

export interface PermissionRequest {
  sessionId: string
  toolCall: ToolCallUpdate
  options: PermissionOption[]
}

export type PermissionOutcome =
  | { outcome: "selected"; optionId: string }
  | { outcome: "cancelled" }

export interface SessionSummary {
  sessionId: string
  cwd: string
  title?: string
  updatedAt?: string
}

export interface InitializeResult {
  agentInfo?: { name: string; version: string }
  agentCapabilities?: { sessionCapabilities?: { list?: object } }
}

export interface NewSessionResult {
  sessionId: string
  configOptions?: ConfigOption[]
}

export interface PromptUsage {
  inputTokens?: number
  outputTokens?: number
  cachedReadTokens?: number
  cachedWriteTokens?: number
  thoughtTokens?: number
  totalTokens?: number
}

export interface PromptResult {
  stopReason: "end_turn" | "max_tokens" | "max_turn_requests" | "refusal" | "cancelled"
  usage?: PromptUsage
}
