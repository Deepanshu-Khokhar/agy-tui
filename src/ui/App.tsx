// The same composer is centered at home and docked below the conversation.
import { Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js"
import { useKeyboard, useRenderer, useTerminalDimensions } from "@opentui/solid"
import type { TextareaRenderable } from "@opentui/core"
import type { SessionSummary } from "../acp/types"
import type { Session } from "../state/session"
import { listWorkspaceFiles } from "../workspace-files"
import { commandLabel, localCommands } from "./commands"
import type { ConfigId } from "./config"
import { BootScreen, Home } from "./Home"
import { Prompt } from "./Prompt"
import { CONTEXT_MIN_COLUMNS, PANELS_MIN_ROWS, SESSIONS_MIN_COLUMNS, shellLayout } from "./layout"
import { SessionRail } from "./SessionRail"
import { Sidebar } from "./Sidebar"
import { StatusBar } from "./StatusBar"
import { Transcript } from "./transcript"
import { AgentsDialog } from "./dialogs/AgentsDialog"
import { PermissionDialog } from "./dialogs/PermissionDialog"
import { SelectDialog, type SelectItem } from "./dialogs/SelectDialog"
import { SettingsDialog, type SettingsTab } from "./dialogs/SettingsDialog"
import { MODE_ORDER, THOUGHT_ORDER, cycle, isCtrl, isEscape, isPress } from "./keys"
import { animations, contextPanel, sessionPanel, setAnimations, setContextPanel, setSessionPanel, setSidebar, sidebar } from "./prefs"
import { theme } from "./theme"

type SelectKind = "palette" | "sessions" | "history" | "files"
type DialogKind = SelectKind | "settings" | "agents" | "add-agent"

interface DialogState {
  seq: number
  kind: DialogKind
  sessions?: SessionSummary[]
  files?: Awaited<ReturnType<typeof listWorkspaceFiles>>
  error?: string
  tab?: SettingsTab
}

/** Fixed copy for the dialogs drawn by SelectDialog. Empty text and partial-list footers depend on state. */
const SELECT_COPY: Record<SelectKind, { title: string; placeholder: string; footer?: string }> = {
  palette: { title: "Commands", placeholder: "Filter commands…" },
  sessions: { title: "Sessions", placeholder: "Filter sessions…" },
  history: { title: "Prompt history", placeholder: "Find a previous prompt…", footer: "enter recall to edit · esc close" },
  files: { title: "Workspace files", placeholder: "Find a file by path…", footer: "enter insert path · esc close" },
}

const isSelectKind = (kind: DialogKind): kind is SelectKind => Object.hasOwn(SELECT_COPY, kind)

const LOCAL_PREFIX = "local:"
const AGY_PREFIX = "agy:"
const SESSION_PREFIX = "session:"

const relativeTime = (iso: string | undefined): string => {
  if (!iso) return ""
  const time = Date.parse(iso)
  if (Number.isNaN(time)) return ""
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000))
  if (seconds < 60) return "just now"
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Date(time).toLocaleDateString()
}

export function App(props: { session: Session; agent?: string; viaBili?: boolean; withCodebaseMemory?: boolean; onQuit?: () => void }) {
  const renderer = useRenderer()
  const dimensions = useTerminalDimensions()
  const state = () => props.session.state
  const inSession = createMemo(() => state().items.length > 0)
  const layout = createMemo(() => shellLayout(dimensions().width, dimensions().height, inSession(), sessionPanel(), contextPanel()))
  const railVisible = createMemo(() => layout().left > 0)

  const [text, setText] = createSignal("")
  // The transcript is the source of truth, including ACP's replay on resume.
  // No second on-disk copy of prompts, and no leakage between conversations.
  const history = createMemo(() => [...new Set(state().items.flatMap(item =>
    item.kind === "user" && item.text.trim() ? [item.text] : [],
  ).reverse())])
  let historyIndex = -1
  const [dialog, setDialog] = createSignal<DialogState | null>(null)
  const [sessions, setSessions] = createSignal<SessionSummary[]>([])
  const blocked = () => !!dialog() || !!state().permission
  const canSwitch = () => state().status === "ready" && !blocked()

  let prompt: TextareaRenderable | undefined
  let seq = 0
  let pendingSessions: Promise<SessionSummary[]> | undefined

  const refreshSessions = () => {
    pendingSessions ??= props.session.actions.listSessions()
      .then(list => {
        setSessions(list)
        return list
      })
      .finally(() => { pendingSessions = undefined })
    return pendingSessions
  }

  createEffect(on([railVisible, () => state().sessionId, () => state().title], ([visible, id]) => {
    if (visible && id && state().supportsSessionList) void refreshSessions().catch(() => {})
  }))

  createEffect(on(() => dialog()?.seq, () => {
    const current = dialog()
    if (!current || current.kind !== "files") return
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    void listWorkspaceFiles(state().cwd, controller.signal).then(files => {
      if (!controller.signal.aborted && dialog()?.seq === current.seq) setDialog({ ...current, files })
    }, error => {
      if (!controller.signal.aborted && dialog()?.seq === current.seq) {
        setDialog({ ...current, error: error instanceof Error ? error.message : String(error) })
      }
    })
  }))

  const quit = () => {
    if (props.onQuit) {
      props.onQuit()
      return
    }
    renderer.destroy()
  }

  // A wedged agent never answers the cancel, so a second ctrl+c forces exit.
  // The window is short enough that ordinary editing cannot trigger it.
  const FORCE_QUIT_WINDOW_MS = 1500
  let lastInterruptAt = 0

  const interruptOrQuit = () => {
    if (state().status !== "busy") {
      lastInterruptAt = 0
      return false
    }
    const now = Date.now()
    if (now - lastInterruptAt <= FORCE_QUIT_WINDOW_MS) {
      quit()
      return true
    }
    lastInterruptAt = now
    props.session.actions.interrupt()
    return true
  }

  const clearPrompt = () => {
    prompt?.clear()
    setText("")
    historyIndex = -1
  }

  const insertPrompt = (value: string) => {
    prompt?.replaceText(value) // Keep the unsent draft in the editor's undo stack.
    prompt?.gotoBufferEnd()
    prompt?.focus()
    setText(value)
    historyIndex = -1
  }

  const insertPath = (path: string) => {
    if (!prompt) return
    const value = prompt.plainText
    const index = prompt.editBuffer.cellOffsetToStringIndex(prompt.cursorOffset)
    const before = /\S$/.test(value.slice(0, index)) ? " " : ""
    const after = /^\S/.test(value.slice(index)) ? " " : ""
    const reference = /[\s"\\]/u.test(path) ? JSON.stringify(path) : path
    prompt.insertText(before + reference + after)
    prompt.focus()
    historyIndex = -1
  }

  const open = (kind: DialogKind, tab?: SettingsTab): DialogState => {
    const next = { seq: ++seq, kind, tab }
    setDialog(next)
    return next
  }

  const openSettings = (tab: SettingsTab = "model") => {
    if (blocked() || (state().status !== "ready" && state().status !== "busy")) return
    open("settings", tab)
  }

  const openPalette = () => {
    if (blocked() || state().status === "switching") return
    open("palette")
  }

  const openAgents = (create = false) => {
    if (!canSwitch()) return
    open(create ? "add-agent" : "agents")
  }

  const newSession = async () => {
    if (canSwitch() && await props.session.actions.newSession()) clearPrompt()
  }

  const loadSession = async (sessionId: string) => {
    if (canSwitch() && await props.session.actions.load(sessionId)) clearPrompt()
  }

  const openSessions = async () => {
    if (!canSwitch()) return
    const current = open("sessions")
    try {
      const sessions = await refreshSessions()
      if (dialog()?.seq === current.seq) setDialog({ ...current, sessions })
    } catch (error) {
      if (dialog()?.seq === current.seq) {
        setDialog({ ...current, error: error instanceof Error ? error.message : String(error) })
      }
    }
  }

  const commandItems = (): SelectItem[] => {
    const local = localCommands.map(command => ({
      id: LOCAL_PREFIX + command.name,
      label: commandLabel(command),
      description: command.description,
      hint: "local",
    }))
    const localNames = new Set(localCommands.map(c => c.name))
    const agy = state()
      .commands.filter(command => !localNames.has(command.name))
      .map(command => ({
        id: AGY_PREFIX + command.name,
        label: commandLabel(command),
        description: command.description,
        hint: "agy",
      }))
    return [...local, ...agy]
  }

  const dialogItems = createMemo<SelectItem[]>(() => {
    const current = dialog()
    if (!current) return []
    switch (current.kind) {
      case "palette":
        return commandItems()
      case "history":
        return history().map((value, i) => ({ id: String(i), label: value.replace(/\s+/g, " ") }))
      case "files":
        return (current.files?.paths ?? []).map(path => ({ id: path, label: path }))
      case "sessions":
        return (current.sessions ?? []).map(summary => ({
          id: SESSION_PREFIX + summary.sessionId,
          label: summary.title ?? summary.sessionId,
          description: summary.cwd,
          hint: relativeTime(summary.updatedAt),
        }))
      default:
        return []
    }
  })

  /** Title, placeholder, empty text and footer of the open select dialog, or undefined for other dialogs. */
  const selectCopy = createMemo(() => {
    const current = dialog()
    if (!current || !isSelectKind(current.kind)) return undefined
    const copy = SELECT_COPY[current.kind]
    switch (current.kind) {
      case "sessions":
        return { ...copy, empty: current.error ?? (current.sessions ? "No matching sessions" : "Loading sessions…") }
      case "history":
        return { ...copy, empty: history().length ? "No matching prompts" : "No prompts in this conversation yet" }
      case "files":
        return {
          ...copy,
          empty: current.error ?? (current.files ? "No matching workspace files" : "Finding workspace files…"),
          footer: current.files?.truncated ? "Partial list · enter insert · esc close" : copy.footer,
        }
      default:
        return { ...copy, empty: current.error }
    }
  })

  const runLocal = (name: string) => {
    setDialog(null)
    switch (name) {
      case "new":
        void newSession()
        return
      case "sessions":
        void openSessions()
        return
      case "history":
      case "files":
        if (canSwitch()) open(name)
        return
      case "custom-agents":
        openAgents()
        return
      case "add-agent":
        openAgents(true)
        return
      case "model":
      case "effort":
      case "mode":
      case "theme":
      case "keys":
        openSettings(name as SettingsTab)
        return
      case "settings":
        openSettings("model")
        return
      case "animations":
        setAnimations(!animations())
        return
      case "sidebar":
        setSidebar(!sidebar())
        return
      case "sessions-panel":
        setSessionPanel(!sessionPanel())
        return
      case "context-panel":
        setContextPanel(!contextPanel())
        return
      case "clear":
        if (state().status === "ready") props.session.clearTranscript()
        return
      case "quit":
        quit()
        return
    }
  }

  const pick = (item: SelectItem) => {
    const current = dialog()
    if (!current || state().permission) return

    if (current.kind === "palette") {
      if (prompt?.plainText === "/") clearPrompt()
      if (item.id.startsWith(LOCAL_PREFIX)) {
        runLocal(item.id.slice(LOCAL_PREFIX.length))
      } else if (item.id.startsWith(AGY_PREFIX)) {
        setDialog(null)
        insertPrompt(`/${item.id.slice(AGY_PREFIX.length)} `)
      }
      return
    }

    setDialog(null)
    if (current.kind === "history") {
      const value = history()[Number(item.id)]
      if (value !== undefined) insertPrompt(value)
    } else if (current.kind === "files") {
      insertPath(item.id)
    } else if (current.kind === "sessions" && item.id.startsWith(SESSION_PREFIX)) {
      void loadSession(item.id.slice(SESSION_PREFIX.length))
    }
  }

  const submit = (value: string) => {
    if (!canSwitch() || !state().sessionId) return false
    const command = localCommands.find(command => commandLabel(command) === value)
    if (command) {
      runLocal(command.name)
      return true
    }
    historyIndex = -1
    setText("")
    void props.session.actions.send(value)
    return true
  }

  const recall = (direction: -1 | 1, draft: string): string | undefined => {
    const items = history()
    if (!items.length || (draft !== "" && draft !== items[historyIndex])) {
      historyIndex = -1
      return undefined
    }
    if (direction > 0 && historyIndex < 0) return undefined
    historyIndex = Math.max(-1, Math.min(items.length - 1, historyIndex - direction))
    return items[historyIndex] ?? ""
  }

  const cycleConfig = (id: ConfigId, fallback: readonly string[], direction = 1) => {
    const option = state().config.find(c => c.id === id)
    const values = option?.options.map(item => item.value)
    const list = values && values.length > 0 ? values : fallback
    const next = cycle(list, option?.currentValue, direction)
    if (next) void props.session.actions.setConfig(id, next)
  }

  useKeyboard(key => {
    if (!isPress(key) || blocked()) return

    if (isEscape(key)) {
      if (state().status === "busy") {
        key.preventDefault()
        props.session.actions.interrupt()
      }
      return
    }

    if (isCtrl(key, "c")) {
      key.preventDefault()
      if (interruptOrQuit()) return
      if (text().length > 0) clearPrompt()
      else quit()
      return
    }

    if (isCtrl(key, "p")) {
      key.preventDefault()
      openPalette()
      return
    }

    if (isCtrl(key, "r") || isCtrl(key, "f")) {
      key.preventDefault()
      if (canSwitch()) open(isCtrl(key, "r") ? "history" : "files")
      return
    }

    if (key.name === "tab") {
      key.preventDefault()
      if (key.shift) openAgents()
      else cycleConfig("mode", MODE_ORDER)
      return
    }

    if (isCtrl(key, "t")) {
      key.preventDefault()
      cycleConfig("thought_level", THOUGHT_ORDER)
      return
    }

    if (isCtrl(key, "n")) {
      key.preventDefault()
      void newSession()
      return
    }

    if (isCtrl(key, "l")) {
      key.preventDefault()
      void openSessions()
      return
    }

    if (isCtrl(key, "s")) {
      key.preventDefault()
      openSettings("model")
      return
    }

    if (isCtrl(key, "b")) {
      key.preventDefault()
      setSidebar(!sidebar())
    }
  })

  const closing = () => setDialog(null)
  const agentsOpen = () => !state().permission && (dialog()?.kind === "agents" || dialog()?.kind === "add-agent")

  return (
    <box width="100%" height="100%" flexDirection="column" backgroundColor={theme().bg}>
      <Show when={state().status === "error"} fallback={
        <Show when={state().status === "starting"} fallback={
          <box flexGrow={1} minHeight={0} flexDirection="row">
            <Show when={railVisible()}>
              <SessionRail session={props.session} sessions={sessions()} width={layout().left}
                onNew={newSession} onSelect={loadSession} onHide={() => setSessionPanel(false)} />
            </Show>
            <box
              flexGrow={1}
              minWidth={0}
              minHeight={0}
              flexDirection="column"
              alignItems="center"
              paddingLeft={layout().inset}
              paddingRight={layout().inset}
              paddingBottom={inSession() && dimensions().height >= 12 ? 1 : 0}
            >
              <Show when={inSession()} fallback={<>
                <box flexGrow={1} minHeight={0} />
                <Show when={dimensions().height >= 15 && layout().composer >= 12}>
                  <box flexShrink={0} marginBottom={dimensions().height >= 24 ? 2 : 1}>
                    <Home />
                  </box>
                </Show>
              </>}>
                <box flexGrow={1} minHeight={0} width="100%" flexDirection="column" paddingTop={dimensions().height >= 16 ? 1 : 0}>
                  <Transcript session={props.session} width={layout().content} />
                </box>
              </Show>
              <box width={layout().composer} minWidth={0} flexShrink={0} flexDirection="column"
                gap={dimensions().height >= 16 ? 1 : 0}>
                <Prompt
                  session={props.session}
                  variant={inSession() ? "session" : "home"}
                  columns={layout().composer}
                  agent={props.agent}
                  focused={!blocked() && state().status !== "switching"}
                  textareaRef={element => (prompt = element)}
                  onInput={setText}
                  onPalette={openPalette}
                  onRecall={recall}
                  onSubmit={submit}
                  onSettings={openSettings}
                />
                <StatusBar session={props.session} columns={layout().composer} showContext={inSession() && !layout().right}
                  restoreSessions={!sessionPanel() && dimensions().width >= SESSIONS_MIN_COLUMNS && dimensions().height >= PANELS_MIN_ROWS ? () => setSessionPanel(true) : undefined}
                  restoreContext={!contextPanel() && inSession() && dimensions().width >= CONTEXT_MIN_COLUMNS && dimensions().height >= PANELS_MIN_ROWS ? () => setContextPanel(true) : undefined}
                  onAgents={openAgents} onPalette={openPalette} />
              </box>
              <Show when={!inSession()}><box flexGrow={1} minHeight={0} /></Show>
            </box>
            <Show when={layout().right > 0}>
              <Sidebar session={props.session} width={layout().right} onHide={() => setContextPanel(false)} />
            </Show>
          </box>
        }>
          <BootScreen message={props.viaBili ? "Connecting to agy via bili…" : "Connecting to agy acp…"} />
        </Show>
      }>
        <box flexGrow={1} alignItems="center" justifyContent="center">
          <box
            width="70%"
            maxWidth={80}
            border
            borderColor={theme().error}
            backgroundColor={theme().panel}
            flexDirection="column"
            padding={1}
            gap={1}
          >
            <text fg={theme().text} wrapMode="word">
              {state().error ?? "agy exited unexpectedly."}
            </text>
            <text fg={theme().muted} wrapMode="word">
              {[
                "Press ctrl+c to quit.",
                ...(props.viaBili ? ["Direct launch: agy-tui --no-billion-context"] : []),
                ...(props.withCodebaseMemory ? ["Without codebase-memory-mcp: agy-tui --no-codebase-memory"] : []),
              ].join("\n")}
            </text>
          </box>
        </box>
      </Show>

      <Show when={state().permission}>
        <PermissionDialog session={props.session} />
      </Show>

      <Show when={!state().permission && dialog()?.kind === "settings"}>
        <SettingsDialog
          session={props.session}
          viaBili={props.viaBili}
          withCodebaseMemory={props.withCodebaseMemory}
          tab={dialog()?.tab ?? "model"}
          resetKey={String(dialog()?.seq ?? "")}
          onClose={closing}
        />
      </Show>

      <Show when={agentsOpen()}>
        <AgentsDialog cwd={state().cwd} create={dialog()?.kind === "add-agent"} onClose={closing} />
      </Show>

      <Show when={!state().permission && selectCopy()}>
        <SelectDialog
          title={selectCopy()?.title ?? ""}
          items={dialogItems()}
          placeholder={selectCopy()?.placeholder}
          emptyText={selectCopy()?.empty}
          footer={selectCopy()?.footer}
          resetKey={String(dialog()?.seq ?? "")}
          onSelect={pick}
          onClose={closing}
        />
      </Show>
    </box>
  )
}
