// Blocking permission prompt. It is mounted above every other layer and takes
// over the keyboard until the pending ACP permission request is answered.
import { For, Show, createSignal } from "solid-js"
import { useKeyboard } from "@opentui/solid"
import type { PermissionOption } from "../../acp/types"
import type { Session } from "../../state/session"
import { isEnter, isEscape, isPress } from "../keys"
import { theme } from "../theme"

export function PermissionDialog(props: { session: Session }) {
  const [selected, setSelected] = createSignal(0)

  const pending = () => props.session.state.permission
  const options = () => pending()?.options ?? []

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
    const name = key.name.toLowerCase()
    if (name === "a") {
      key.preventDefault()
      answerKind(key.shift ? "allow_always" : "allow_once")
      return
    }
    if (name === "d") {
      key.preventDefault()
      answerKind("reject_once")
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
        border
        borderColor={theme().borderActive}
        title="Permission required"
        titleAlignment="left"
        flexDirection="column"
        padding={1}
      >
        <Show when={pending()}>
          <>
          <box flexDirection="row" gap={1} height={1}>
            <text fg={theme().warning} wrapMode="none">
              {(pending()!.request.toolCall.kind ?? "tool").toUpperCase()}
            </text>
            <text fg={theme().text} wrapMode="none">
              {pending()!.request.toolCall.title ?? pending()!.request.toolCall.name ?? "Tool call"}
            </text>
          </box>
          <box height={1} />
          <For each={options()}>
            {(option, index) => (
              <box
                height={1}
                flexDirection="row"
                paddingLeft={1}
                paddingRight={1}
                overflow="hidden"
                backgroundColor={index() === selection() ? theme().element : undefined}
              >
                <text fg={theme().text} wrapMode="none">
                  {option.name}
                </text>
                <box flexGrow={1} />
                <text fg={theme().muted} wrapMode="none">
                  {option.kind.replace("_", " ")}
                </text>
              </box>
            )}
          </For>
          <box height={1} />
          <text fg={theme().muted} wrapMode="none">
            a allow once · A allow always · d reject · esc dismiss
          </text>
          </>
        </Show>
      </box>
    </box>
  )
}