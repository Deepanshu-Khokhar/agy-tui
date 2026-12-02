// Full-screen app shell: header, home or transcript, prompt, status bar,
// sidebar, dialogs and global keybindings. All state comes from the session contract.
import { Show, createMemo, createSignal } from "solid-js"
import { useKeyboard, useRenderer, useTerminalDimensions } from "@opentui/solid"
import type { TextareaRenderable } from "@opentui/core"
import type { SessionSummary } from "../acp/types"
import type { Session } from "../state/session"
import { commandLabel, localCommands } from "./commands"
import type { ConfigId } from "./config"
import { Header } from "./Header"
import { BootScreen, Home } from "./Home"
import { Prompt } from "./Prompt"
import { Sidebar } from "./Sidebar"
import { StatusBar } from "./StatusBar"
import { Transcript } from "./transcript"
import { PermissionDialog } from "./dialogs/PermissionDialog"
import { SelectDialog, type SelectItem } from "./dialogs/SelectDialog"
import { SettingsDialog, type SettingsTab } from "./dialogs/SettingsDialog"
import { MODE_ORDER, THOUGHT_ORDER, cycle, isCtrl, isEscape, isPress } from "./keys"
import { animations, setAnimations, setSidebar, sidebar } from "./prefs"
import { theme } from "./theme"

type DialogKind = "palette" | "sessions" | "settings"

interface DialogState {
  seq: number
  kind: DialogKind
  sessions?: SessionSummary[]
  tab?: SettingsTab
}

/** The sidebar shows only when the terminal is at least this wide. */
export const SIDEBAR_MIN_COLUMNS = 110
export const SIDEBAR_WIDTH = 36

const LOCAL_PREFIX = "local:"
const AGY_PREFIX = "agy:"
const LOADING_ID = "__loading"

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

export function App(props: { session: Session; onQuit?: () => void }) {
  const renderer = useRenderer()
  const dimensions = useTerminalDimensions()
  const state = () => props.session.state
  const showSidebar = () => sidebar() && dimensions().width >= SIDEBAR_MIN_COLUMNS

  const [text, setText] = createSignal("")
  const [history, setHistory] = createSignal<string[]>([])
  const [historyIndex, setHistoryIndex] = createSignal(-1)
  const [dialog, setDialog] = createSignal<DialogState | null>(null)

  let prompt: TextareaRenderable | undefined
  let seq = 0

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
  }

  const open = (kind: DialogKind, tab?: SettingsTab): DialogState => {
    const next = { seq: ++seq, kind, tab }
    setDialog(next)
    return next
  }

  const openSettings = (tab: SettingsTab = "model") => {
    if (state().permission) return
    open("settings", tab)
  }

  const openPalette = () => {
    if (dialog() || state().permission) return
    open("palette")
  }

  const openSessions = async () => {
    const current = open("sessions")
    try {
      const sessions = await props.session.actions.listSessions()
      if (dialog()?.seq === current.seq) setDialog({ ...current, sessions })
    } catch (error) {
      if (dialog()?.seq === current.seq) setDialog(null)
      props.session.addNotice(error instanceof Error ? error.message : String(error), "error")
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
      case "settings":
        return []
      case "sessions":
        if (!current.sessions) return [{ id: LOADING_ID, label: "Loading sessions…" }]
        return current.sessions.map(summary => ({
          id: summary.sessionId,
          label: summary.title ?? summary.sessionId,
          description: summary.cwd,
          hint: relativeTime(summary.updatedAt),
        }))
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
        clearPrompt()
        void props.session.actions.newSession()
        return
      case "sessions":
        void openSessions()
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
        props.session.addNotice(`Animations ${animations() ? "on" : "off"}`)
        return
      case "sidebar":
        setSidebar(!sidebar())
        return
      case "clear":
        props.session.clearTranscript()
        return
      case "quit":
        quit()
        return
    }
  }

  const pick = (item: SelectItem) => {
    const current = dialog()
    if (!current || item.id === LOADING_ID) return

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
    if (current.kind === "sessions") void props.session.actions.load(item.id)
  }

  const submit = (value: string) => {
    if (!state().sessionId) return
    setHistory(items => [...items, value])
    setHistoryIndex(-1)
    setText("")
    void props.session.actions.send(value)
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
    if (!isPress(key)) return
    if (state().permission) return
    if (dialog()) return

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
      cycleConfig("mode", MODE_ORDER, key.shift ? -1 : 1)
      return
    }

    if (isCtrl(key, "t")) {
      key.preventDefault()
      cycleConfig("thought_level", THOUGHT_ORDER)
      return
    }

    if (isCtrl(key, "n")) {
      key.preventDefault()
      clearPrompt()
      void props.session.actions.newSession()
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

  return (
    <box width="100%" height="100%" flexDirection="column" backgroundColor={theme().bg}>
      <Show when={state().status === "error"} fallback={
        <Show when={state().status === "starting"} fallback={
          <box flexGrow={1} flexDirection="row">
            <box flexGrow={1} flexDirection="column">
              <Header session={props.session} />
              <Show when={state().items.length > 0} fallback={<Home session={props.session} />}>
                <Transcript session={props.session} />
              </Show>
              <Prompt
                session={props.session}
                focused={!dialog() && !state().permission}
                textareaRef={element => (prompt = element)}
                onInput={setText}
                onPalette={openPalette}
                onRecall={recall}
                onSubmit={submit}
              />
              <StatusBar session={props.session} />
            </box>
            <Show when={showSidebar()}>
              <Sidebar session={props.session} width={SIDEBAR_WIDTH} />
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

      <Show when={dialog()?.kind === "settings"}>
        <SettingsDialog
          session={props.session}
          tab={dialog()?.tab ?? "model"}
          resetKey={String(dialog()?.seq ?? "")}
          onClose={() => setDialog(null)}
        />
      </Show>

      <Show when={dialog() && dialog()?.kind !== "settings"}>
        <SelectDialog
          title={dialogTitle()}
          items={dialogItems()}
          placeholder={dialogPlaceholder()}
          resetKey={String(dialog()?.seq ?? "")}
          onSelect={pick}
          onClose={() => setDialog(null)}
        />
      </Show>
    </box>
  )
}