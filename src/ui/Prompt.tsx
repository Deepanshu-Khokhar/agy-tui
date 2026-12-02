// Prompt box: a bordered panel with a mode-colored left bar, a textarea, and a
// busy spinner line. Enter submits; shift+enter and ctrl+j insert a newline.
import { Show, createEffect, createSignal, onCleanup } from "solid-js"
import { useKeyboard } from "@opentui/solid"
import type { TextareaRenderable } from "@opentui/core"
import type { Session } from "../state/session"
import { isEnter, isPress, isShiftEnter } from "./keys"
import { modeColor } from "./StatusBar"
import { theme } from "./theme"

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]

const KEY_BINDINGS = [
  { name: "return", action: "newline" as const },
  { name: "return", shift: true, action: "newline" as const },
  { name: "j", ctrl: true, action: "newline" as const },
  { name: "linefeed", action: "newline" as const },
]

export function Prompt(props: {
  session: Session
  focused: boolean
  textareaRef: (element: TextareaRenderable | undefined) => void
  onInput: (value: string) => void
  onPalette: () => void
  onRecall: (direction: -1 | 1) => string | undefined
  onSubmit: (text: string) => void
}) {
  let textarea: TextareaRenderable | undefined
  const [frame, setFrame] = createSignal(0)

  const busy = () => props.session.state.status === "busy"
  const mode = () => props.session.state.config.find(c => c.id === "mode")?.currentValue

  createEffect(() => {
    if (!busy()) {
      setFrame(0)
      return
    }
    const timer = setInterval(() => setFrame(f => (f + 1) % FRAMES.length), 90)
    onCleanup(() => clearInterval(timer))
  })

  const text = () => textarea?.plainText ?? ""

  const submit = () => {
    const value = text().trim()
    if (!value) return
    textarea?.clear()
    props.onInput("")
    props.onSubmit(value)
  }

  // Prompt-level handler so submit and newline work before the textarea's own bindings.
  useKeyboard(key => {
    if (!isPress(key) || !props.focused) return
    if (isEnter(key)) {
      key.preventDefault()
      submit()
      return
    }
    if (isShiftEnter(key)) {
      key.preventDefault()
      textarea?.newLine()
      props.onInput(text())
      return
    }
    if (key.ctrl && key.name.toLowerCase() === "j") {
      key.preventDefault()
      textarea?.newLine()
      props.onInput(text())
      return
    }
    if ((key.name === "up" || key.name === "down") && text() === "") {
      key.preventDefault()
      const recalled = props.onRecall(key.name === "up" ? -1 : 1)
      if (recalled !== undefined) {
        textarea?.setText(recalled)
        props.onInput(recalled)
      }
    }
  })

  return (
    <box flexDirection="column" backgroundColor={theme().bg}>
      <Show when={busy()}>
        <text fg={theme().warning} wrapMode="none">
          {" "}
          {FRAMES[frame()]} Working… esc to interrupt
        </text>
      </Show>
      <box
        border={["left"]}
        borderColor={modeColor(mode())}
        backgroundColor={theme().panel}
        paddingLeft={1}
        paddingRight={1}
        flexDirection="column"
      >
        <textarea
          ref={element => {
            textarea = element
            props.textareaRef(element)
          }}
          focused={props.focused}
          placeholder="Ask agy anything…  / for commands"
          placeholderColor={theme().muted}
          backgroundColor={theme().panel}
          textColor={theme().text}
          focusedBackgroundColor={theme().panel}
          focusedTextColor={theme().text}
          keyBindings={KEY_BINDINGS}
          onContentChange={value => {
            const next = typeof value === "string" ? value : text()
            props.onInput(next)
            if (next === "/") props.onPalette()
          }}
        />
      </box>
    </box>
  )
}