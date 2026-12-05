// One uncontrolled textarea is reused when the composer moves into chat.
import { For, Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import { useKeyboard, useTerminalDimensions } from "@opentui/solid"
import type { TextareaRenderable } from "@opentui/core"
import type { Session } from "../state/session"
import { SPINNERS, spinner, useFrame } from "./anim"
import { configOption, currentName } from "./config"
import { isEnter, isPress, isShiftEnter } from "./keys"
import { modeColor } from "./StatusBar"
import { clipColumns } from "./text"
import { theme } from "./theme"

type Setting = "mode" | "model" | "effort"
type Label = { value: string; fg: string; setting?: Setting }

export function Prompt(props: {
  session: Session
  variant: "home" | "session"
  columns: number
  agent?: string
  focused: boolean
  textareaRef: (element: TextareaRenderable | undefined) => void
  onInput: (value: string) => void
  onPalette: () => void
  onRecall: (direction: -1 | 1, draft: string) => string | undefined
  onSubmit: (text: string) => boolean
  onSettings: (tab: Setting) => void
}) {
  let textarea: TextareaRenderable | undefined
  const dimensions = useTerminalDimensions()
  const state = () => props.session.state
  const busy = () => state().status === "busy"
  const frame = useFrame(10, busy)
  const mode = () => configOption(state(), "mode")?.currentValue
  const modeFg = () => modeColor(mode())

  const [draft, setDraft] = createSignal("")
  const [elapsed, setElapsed] = createSignal(0)
  createEffect(() => {
    setElapsed(0)
    if (!busy()) return
    const start = Date.now()
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000)
    onCleanup(() => clearInterval(timer))
  })

  const padding = () => props.columns >= 32 ? 2 : props.columns >= 14 ? 1 : 0
  const inner = () => Math.max(1, props.columns - 1 - 2 * padding())
  const roomy = () => dimensions().height >= 14
  const rows = createMemo(() => {
    const base = roomy() ? 2 : 1
    const cap = Math.max(base, Math.min(props.variant === "home" ? 8 : 6, Math.floor(dimensions().height / 4)))
    let lines = 0
    for (const line of draft().split("\n")) {
      // Leave a cell for the cursor at the end of an exactly full line.
      lines += 1 + Math.floor(Bun.stringWidth(line) / inner())
      if (lines >= cap) return cap
    }
    return Math.max(base, lines)
  })

  const labels = createMemo<Label[]>(() => {
    const width = inner()
    const mode = clipColumns(currentName(state(), "mode") ?? "Default", Math.min(18, Math.max(1, Math.floor(width / 3))))
    const model = currentName(state(), "model")
    const effort = width >= 25 ? currentName(state(), "thought_level") : undefined
    const agent = props.agent && width >= 55 ? clipColumns(props.agent, 15) : undefined
    const effortWidth = effort ? Math.min(12, Bun.stringWidth(effort)) : 0
    const modelWidth = width - Bun.stringWidth(mode) - (model ? 3 : 0)
      - (effort ? effortWidth + 3 : 0) - (agent ? Bun.stringWidth(agent) + 3 : 0)
    const result: Label[] = [{ value: mode, fg: modeFg(), setting: "mode" }]
    if (agent) result.push({ value: agent, fg: theme().muted })
    if (model && modelWidth > 0) result.push({ value: clipColumns(model, modelWidth), fg: theme().text, setting: "model" })
    if (effort) result.push({ value: clipColumns(effort, effortWidth), fg: theme().warning, setting: "effort" })
    return result
  })

  const text = () => textarea?.plainText ?? ""
  const sync = () => {
    const value = text()
    setDraft(value)
    props.onInput(value)
  }

  useKeyboard(key => {
    if (!isPress(key) || key.defaultPrevented || !props.focused) return
    if (isShiftEnter(key) || (key.ctrl && key.name.toLowerCase() === "j") || key.name === "linefeed") {
      key.preventDefault()
      textarea?.newLine()
      sync()
      return
    }
    if (isEnter(key)) {
      key.preventDefault()
      const value = text().trim()
      if (value && props.onSubmit(value)) {
        textarea?.clear()
        sync()
      }
      return
    }
    if ((key.name === "up" || key.name === "down") && !key.shift && !key.ctrl && !key.meta && !key.option && !key.super) {
      const recalled = props.onRecall(key.name === "up" ? -1 : 1, text())
      if (recalled === undefined) return
      key.preventDefault()
      textarea?.setText(recalled)
      textarea?.gotoBufferEnd()
      sync()
    }
  })
  onCleanup(() => props.textareaRef(undefined))

  return (
    <box flexDirection="column" width="100%" flexShrink={0}>
      <Show when={busy() && dimensions().height >= 8}>
        <box height={1} flexDirection="row" justifyContent="space-between" paddingLeft={padding()} flexShrink={0}>
          <text fg={theme().muted} wrapMode="none">
            <span style={{ fg: theme().accent }}>{spinner(SPINNERS.dots, frame())} </span>
            {state().items.at(-1)?.kind === "thought" ? "Thinking" : "Working"}{"  "}{elapsed()}s
          </text>
          <Show when={props.columns >= 38}>
            <text fg={theme().muted} wrapMode="none">
              {props.columns >= 58 ? "esc to interrupt · 2×ctrl+c quit" : "esc to interrupt"}
            </text>
          </Show>
        </box>
      </Show>
      <box
        width="100%"
        flexDirection="column"
        flexShrink={0}
        border={["left"]}
        borderStyle="heavy"
        borderColor={modeFg()}
        backgroundColor={theme().panel}
        paddingLeft={padding()}
        paddingRight={padding()}
        paddingTop={roomy() ? 1 : 0}
        paddingBottom={roomy() ? 1 : 0}
      >
        <textarea
          ref={element => {
            textarea = element
            props.textareaRef(element)
          }}
          height={rows()}
          width="100%"
          flexShrink={0}
          wrapMode="char"
          focused={props.focused}
          placeholder={props.variant === "home" ? "Ask anything…" : undefined}
          placeholderColor={theme().muted}
          cursorColor={theme().text}
          backgroundColor={theme().panel}
          textColor={theme().text}
          focusedBackgroundColor={theme().panel}
          focusedTextColor={theme().text}
          onContentChange={() => {
            sync()
            if (props.focused && text() === "/") props.onPalette()
          }}
        />
        <box height={1} flexDirection="row" flexShrink={0}>
          <For each={labels()}>{(label, i) => (
            <>
              <Show when={i() > 0}><text fg={theme().muted} wrapMode="none" flexShrink={0}>{" · "}</text></Show>
              <text fg={label.fg} wrapMode="none" flexShrink={0} onMouseUp={event => {
                if (event.button === 0 && label.setting) props.onSettings(label.setting)
              }}>
                {label.value}
              </text>
            </>
          )}</For>
        </box>
      </box>
    </box>
  )
}
