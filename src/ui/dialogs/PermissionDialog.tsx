// Blocking permission prompt. It is mounted above every other layer and takes
// over the keyboard until the pending ACP permission request is answered.
import { For, Show, createEffect, createSignal, on } from "solid-js"
import { useKeyboard } from "@opentui/solid"
import type { PermissionOption } from "../../acp/types"
import type { Session } from "../../state/session"
import { mix, pulse, useFrame } from "../anim"
import { isDown, isEnter, isEscape, isPress, isUp } from "../keys"
import { theme } from "../theme"

/** Shortcut key for an option kind; the label is agy's own option name. */
function optionView(option: PermissionOption): { key: string; label: string } {
  if (option.kind === "allow_once") return { key: "a", label: option.name }
  if (option.kind === "allow_always") return { key: "A", label: option.name }
  if (option.kind === "reject_once") return { key: "d", label: option.name }
  if (option.kind === "reject_always") return { key: "D", label: option.name }
  return { key: "↵", label: option.name }
}

export function PermissionDialog(props: { session: Session }) {
  const frame = useFrame(8)
  const [selected, setSelected] = createSignal(0)

  const pending = () => props.session.state.permission
  const options = () => pending()?.options ?? []
  const alertColor = () => mix(theme().warning, theme().text, pulse(frame(), 10))

  const selection = () => {
    const length = options().length
    return length === 0 ? 0 : Math.max(0, Math.min(selected(), length - 1))
  }

  const answer = (option: PermissionOption | undefined) => {
    if (option) props.session.actions.answerPermission(option.optionId)
  }

  const answerKind = (kind: PermissionOption["kind"]) => {
    const match = options().find(o => o.kind === kind)
    answer(match ?? options()[0])
  }

  const choose = (index: number) => {
    answer(options()[index])
  }

  const move = (delta: number) => {
    const length = options().length
    if (length === 0) return
    setSelected(Math.max(0, Math.min(selection() + delta, length - 1)))
  }

  // Each request starts on its first option, not wherever the previous one was.
  createEffect(on(pending, () => setSelected(0), { defer: true }))

  useKeyboard(key => {
    if (!isPress(key)) return
    if (!pending()) return
    if (isEscape(key)) {
      key.preventDefault()
      props.session.actions.answerPermission(null)
      return
    }
    if (isEnter(key)) {
      key.preventDefault()
      choose(selection())
      return
    }
    if (isUp(key) || key.name === "left" || key.name === "arrowleft") {
      key.preventDefault()
      move(-1)
      return
    }
    if (isDown(key) || key.name === "right" || key.name === "arrowright") {
      key.preventDefault()
      move(1)
      return
    }
    if (key.name === "tab") {
      key.preventDefault()
      move(key.shift ? -1 : 1)
      return
    }
    const name = key.name.toLowerCase()
    if (name === "a") {
      key.preventDefault()
      answerKind(key.shift ? "allow_always" : "allow_once")
      return
    }
    if (name === "d") {
      key.preventDefault()
      answerKind(key.shift ? "reject_always" : "reject_once")
      return
    }
  })

  return (
    <box
      position="absolute"
      top={0}
      left={0}
      width="100%"
      height="100%"
      alignItems="center"
      justifyContent="center"
      zIndex={200}
    >
      <box
        width="70%"
        minWidth={44}
        maxWidth={84}
        backgroundColor={theme().panel}
        borderStyle="rounded"
        borderColor={theme().warning}
        flexDirection="column"
        padding={1}
      >
        <box height={1} flexDirection="row" paddingLeft={1} flexShrink={0}>
          <text fg={alertColor()} wrapMode="none" flexShrink={0}>
            ⚠
          </text>
          <text fg={theme().text} wrapMode="none" flexShrink={0}>
            {" Permission required"}
          </text>
        </box>
        <Show when={pending()}>
          <>
          <box height={1} flexDirection="row" gap={1} paddingLeft={1} flexShrink={0}>
            <text fg={theme().warning} wrapMode="none" flexShrink={0}>
              {(pending()!.request.toolCall.kind ?? "tool").toUpperCase()}
            </text>
            <text fg={theme().text} wrapMode="none" flexShrink={1}>
              <strong>
                {pending()!.request.toolCall.title ?? pending()!.request.toolCall.name ?? "Tool call"}
              </strong>
            </text>
          </box>
          <box height={1} flexShrink={0} />
          <box height={3} flexDirection="row" flexShrink={0} paddingLeft={1}>
            <For each={options()}>
              {(option, index) => {
                const view = optionView(option)
                const active = () => index() === selection()
                return (
                  <box
                    height={3}
                    flexDirection="row"
                    alignItems="center"
                    paddingLeft={1}
                    paddingRight={1}
                    marginRight={1}
                    overflow="hidden"
                    flexShrink={0}
                    backgroundColor={active() ? theme().element : undefined}
                    border={["top", "bottom"]}
                    borderColor={active() ? theme().warning : theme().border}
                    onMouseUp={event => {
                      if (event.button === 0) choose(index())
                    }}
                  >
                    <text fg={active() ? theme().text : theme().muted} wrapMode="none">
                      {`[${view.key}] `}
                    </text>
                    <text fg={theme().text} wrapMode="none">
                      {view.label}
                    </text>
                  </box>
                )
              }}
            </For>
          </box>
          <box height={1} flexShrink={0} />
          <text fg={theme().muted} wrapMode="none" flexShrink={0}>
            ↑/↓ choose · enter · a/A/d/D quick · esc
          </text>
          </>
        </Show>
      </box>
    </box>
  )
}
