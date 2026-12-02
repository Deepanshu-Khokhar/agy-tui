// Full-screen app shell: header, transcript, prompt, status bar, dialogs and
// global keybindings. All state comes from the session contract.
import { Show, createMemo, createSignal } from "solid-js"
import { useKeyboard, useRenderer } from "@opentui/solid"
import type { TextareaRenderable } from "@opentui/core"
import type { SessionSummary } from "../acp/types"
import type { Session } from "../state/session"
import { commandLabel, localCommands } from "./commands"
import { Header } from "./Header"
import { Prompt } from "./Prompt"
import { StatusBar } from "./StatusBar"
import { Transcript } from "./transcript"
import { PermissionDialog } from "./dialogs/PermissionDialog"
import { SelectDialog, type SelectItem } from "./dialogs/SelectDialog"
import { MODE_ORDER, THOUGHT_ORDER, cycle, isCtrl, isEscape, isPress } from "./keys"
import { setTheme, theme, themes } from "./theme"

type DialogKind = "palette" | "model" | "effort" | "mode" | "theme" | "sessions"

interface DialogState {
  seq: number
  kind: DialogKind
  sessions?: SessionSummary[]
}

type ConfigId = "model" | "thought_level" | "mode"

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
  const state = () => props.session.state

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

  const open = (kind: DialogKind): DialogState => {
    const next = { seq: ++seq, kind }
    setDialog(next)
    return next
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

  const configItems = (id: ConfigId): SelectItem[] => {
    const option = state().config.find(c => c.id === id)
    if (!option) return []
    return option.options.map(item => ({
      id: item.value,
      label: item.name ?? item.value,
      description: item.description,
      hint: item.value === option.currentValue ? "current" : undefined,
    }))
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
      case "model":
        return configItems("model")
      case "effort":
        return configItems("thought_level")
      case "mode":
        return configItems("mode")
      case "theme":
        return Object.keys(themes).map(name => ({
          id: name,
          label: themes[name].name,
          hint: name === theme().name ? "current" : undefined,
        }))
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
      case "model":
        return "Model"
      case "effort":
        return "Thinking effort"
      case "mode":
        return "Mode"
      case "theme":
        return "Theme"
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
      case "theme":
        return "Filter themes…"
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
        open("model")
        return
      case "effort":
        open("effort")
        return
      case "mode":
        open("mode")
        return
      case "theme":
        open("theme")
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
    if (current.kind === "sessions") {
      void props.session.actions.load(item.id)
      return
    }
    if (current.kind === "theme") {
      setTheme(item.id)
      return
    }
    const configId: ConfigId = current.kind === "effort" ? "thought_level" : current.kind
    void props.session.actions.setConfig(configId, item.id)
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
    }
  })

  return (
    <box width="100%" height="100%" flexDirection="column" backgroundColor={theme().bg}>
      <Show when={state().status === "error"} fallback={
        <Show when={state().status === "starting"} fallback={
          <>
            <Header session={props.session} />
            <Transcript session={props.session} />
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
          </>
        }>
          <box flexGrow={1} alignItems="center" justifyContent="center" flexDirection="column" gap={1}>
            <text fg={theme().primary}>
              <strong>agy</strong>
            </text>
            <text fg={theme().muted}>Connecting to agy acp…</text>
          </box>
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

      <Show when={dialog()}>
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