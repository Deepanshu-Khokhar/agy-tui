// Prompt box: a mode-colored panel with a textarea, a busy status line and a
// mode hint. Enter submits; shift+enter and ctrl+j insert a newline.
import { Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import { useKeyboard } from "@opentui/solid"
import type { TextareaRenderable } from "@opentui/core"
import type { Session } from "../state/session"
import { SPINNERS, mix, pulse, shimmer, spinner, useFrame } from "./anim"
import { ColorText } from "./Gradient"
import { currentName } from "./config"
import { isEnter, isPress, isShiftEnter } from "./keys"
import { modeColor } from "./StatusBar"
import { theme } from "./theme"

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
  const busy = () => props.session.state.status === "busy"
  const frame = useFrame(10, busy)
  const mode = () => props.session.state.config.find(c => c.id === "mode")?.currentValue
  const modeName = () => currentName(props.session.state, "mode") ?? "Default"

  const [busySince, setBusySince] = createSignal<number | null>(null)
  createEffect(() => {
    if (busy()) setBusySince(previous => previous ?? Date.now())
    else setBusySince(null)
  })
  // Reads frame() so the seconds advance with the spinner clock.
  const elapsed = () => {
    frame()
    const start = busySince()
    return start === null ? 0 : Math.floor((Date.now() - start) / 1000)
  }

  const lastItem = () => props.session.state.items[props.session.state.items.length - 1]
  const verb = () => (lastItem()?.kind === "thought" ? "Thinking" : "Working")

  const statusColors = createMemo(() => {
    const count = verb().length + 1
    return shimmer(count, frame(), theme().muted, theme().text, 3)
  })

  const leftBorder = () =>
    busy() ? mix(modeColor(mode()), theme().panel, 0.6 * pulse(frame(), 15)) : modeColor(mode())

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
        <box height={1} flexDirection="row" paddingLeft={1} flexShrink={0} backgroundColor={theme().bg}>
          <text fg={theme().warning} wrapMode="none" flexShrink={0}>
            {spinner(SPINNERS.dots, frame())}{" "}
          </text>
          <ColorText text={verb()} colors={statusColors()} />
          <text fg={theme().muted} wrapMode="none" flexShrink={0}>
            {"  "}{elapsed()}s
          </text>
          <box flexGrow={1} minWidth={0} />
          <text fg={theme().muted} wrapMode="none" flexShrink={0}>
            esc to interrupt
          </text>
        </box>
      </Show>
      <box
        border={["left"]}
        borderColor={leftBorder()}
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
        <box height={1} flexDirection="row" justifyContent="flex-end">
          <text wrapMode="none" flexShrink={0}>
            <span style={{ fg: modeColor(mode()) }}>{modeName()}</span>
            <span style={{ fg: theme().muted }}> · tab to switch</span>
          </text>
        </box>
      </box>
    </box>
  )
}
