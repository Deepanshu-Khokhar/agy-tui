// The same composer is centered at home and docked below the conversation.
import { Show, createEffect, createMemo, createSignal, on } from "solid-js"
import { useKeyboard, useRenderer, useTerminalDimensions } from "@opentui/solid"
import type { TextareaRenderable } from "@opentui/core"
import type { SessionSummary } from "../acp/types"
import type { Session } from "../state/session"
import { commandLabel, localCommands } from "./commands"
import type { ConfigId } from "./config"
import { BootScreen, Home } from "./Home"
import { Prompt } from "./Prompt"
import { shellLayout } from "./layout"
import { SessionRail } from "./SessionRail"
import { Sidebar } from "./Sidebar"
import { StatusBar } from "./StatusBar"
import { Transcript } from "./transcript"
import { AgentsDialog } from "./dialogs/AgentsDialog"
import { PermissionDialog } from "./dialogs/PermissionDialog"
import { SelectDialog, type SelectItem } from "./dialogs/SelectDialog"
import { SettingsDialog, type SettingsTab } from "./dialogs/SettingsDialog"
import { MODE_ORDER, THOUGHT_ORDER, cycle, isCtrl, isEscape, isPress } from "./keys"
import { animations, setAnimations, setSidebar, sidebar } from "./prefs"
import { theme } from "./theme"

type DialogKind = "palette" | "sessions" | "settings" | "agents" | "add-agent"

interface DialogState {
  seq: number
  kind: DialogKind
  sessions?: SessionSummary[]
  error?: string
  tab?: SettingsTab
}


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

export function App(props: { session: Session; agent?: string; onQuit?: () => void }) {
  const renderer = useRenderer()
  const dimensions = useTerminalDimensions()
  const state = () => props.session.state
  const inSession = createMemo(() => state().items.length > 0)
  const layout = createMemo(() => shellLayout(dimensions().width, dimensions().height, inSession(), sidebar()))
  const railVisible = createMemo(() => layout().left > 0)

  const [text, setText] = createSignal("")
  const [history, setHistory] = createSignal<string[]>([])
  const [historyIndex, setHistoryIndex] = createSignal(-1)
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
        const time = (summary: SessionSummary) => Date.parse(summary.updatedAt ?? "") || 0
        const sorted = [...list].sort((a, b) => time(b) - time(a))
        setSessions(sorted)
        return sorted
      })
      .finally(() => { pendingSessions = undefined })
    return pendingSessions
  }

  createEffect(on([railVisible, () => state().sessionId, () => state().title], ([visible, id]) => {
    if (visible && id && state().supportsSessionList) void refreshSessions().catch(() => {})
  }))

  const quit = () => {
    if (props.onQuit) {
      props.onQuit()
      return
    }
    props.session.actions.quit()
    renderer.destroy()
    process.exit(0)
  }

  const clearPrompt = () => {
    prompt?.clear()
    setText("")
    setHistoryIndex(-1)
  }

  const insertPrompt = (value: string) => {
    prompt?.setText(value)
    prompt?.focus()
    setText(value)
    setHistoryIndex(-1)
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

  const dialogTitle = (): string => {
    switch (dialog()?.kind) {
      case "palette":
        return "Commands"
      case "sessions":
        return "Sessions"
      default:
        return "Select"
    }
  }

  const dialogPlaceholder = (): string => {
    switch (dialog()?.kind) {
      case "palette":
        return "Filter commands…"
      case "sessions":
        return "Filter sessions…"
      default:
        return "Filter…"
    }
  }

  const runLocal = (name: string) => {
    setDialog(null)
    switch (name) {
      case "new":
        void newSession()
        return
      case "sessions":
        void openSessions()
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
      if (item.id.startsWith(LOCAL_PREFIX)) {
        runLocal(item.id.slice(LOCAL_PREFIX.length))
      } else if (item.id.startsWith(AGY_PREFIX)) {
        setDialog(null)
        insertPrompt(`/${item.id.slice(AGY_PREFIX.length)} `)
      }
      return
    }

    setDialog(null)
    if (current.kind === "sessions" && item.id.startsWith(SESSION_PREFIX)) {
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
    setHistory(items => [...items, value])
    setHistoryIndex(-1)
    setText("")
    void props.session.actions.send(value)
    return true
  }

  const recall = (direction: -1 | 1): string | undefined => {
    const items = history()
    if (items.length === 0) return undefined
    const index = historyIndex()
    if (direction < 0) {
      const next = index === -1 ? items.length - 1 : Math.max(0, index - 1)
      setHistoryIndex(next)
      return items[next]
    }
    if (index === -1) return undefined
    const next = index + 1
    if (next >= items.length) {
      setHistoryIndex(-1)
      return ""
    }
    setHistoryIndex(next)
    return items[next]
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
      if (state().status === "busy") props.session.actions.interrupt()
      else if (text().length > 0) clearPrompt()
      else quit()
      return
    }

    if (isCtrl(key, "p")) {
      key.preventDefault()
      openPalette()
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
                onNew={newSession} onSelect={loadSession} />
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
                  onAgents={openAgents} onPalette={openPalette} />
              </box>
              <Show when={!inSession()}><box flexGrow={1} minHeight={0} /></Show>
            </box>
            <Show when={layout().right > 0}>
              <Sidebar session={props.session} width={layout().right} />
            </Show>
          </box>
        }>
          <BootScreen message="Connecting to agy acp…" />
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
            <text fg={theme().muted} wrapMode="none">
              Press ctrl+c to quit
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
          tab={dialog()?.tab ?? "model"}
          resetKey={String(dialog()?.seq ?? "")}
          onClose={closing}
        />
      </Show>

      <Show when={agentsOpen()}>
        <AgentsDialog cwd={state().cwd} create={dialog()?.kind === "add-agent"} onClose={closing} />
      </Show>

      <Show when={!state().permission && (dialog()?.kind === "palette" || dialog()?.kind === "sessions")}>
        <SelectDialog
          title={dialogTitle()}
          items={dialogItems()}
          placeholder={dialogPlaceholder()}
          emptyText={dialog()?.kind === "sessions" ? dialog()?.error ?? (dialog()?.sessions ? "No matching sessions" : "Loading sessions…") : undefined}
          resetKey={String(dialog()?.seq ?? "")}
          onSelect={pick}
          onClose={closing}
        />
      </Show>
    </box>
  )
}
