import { Show, type Accessor } from "solid-js"
import type { PromptUsage } from "../acp/types"
import type { Session } from "../state/session"
import { mix } from "./anim"
import { clipColumns } from "./text"
import { theme } from "./theme"

const tokens = (n: number) => n.toLocaleString()

/** Only display usage the CLI actually supplied. No guessed costs or service status. */
export function Sidebar(props: { session: Session; width: number }) {
  const state = () => props.session.state
  const context = () => state().context
  const fit = (text: string) => clipColumns(text, props.width - 4)

  return (
    <box width={props.width} flexShrink={0} flexDirection="column" overflow="hidden"
      backgroundColor={mix(theme().bg, theme().panel, 0.45)} padding={2} gap={1}>
      <text fg={theme().text} wrapMode="none" flexShrink={0}>
        <strong>{fit(state().title)}</strong>
      </text>
      <Show when={context().size > 0}>
        <box flexDirection="column" flexShrink={0}>
          <text fg={theme().text} wrapMode="none"><strong>Context</strong></text>
          <text fg={theme().muted} wrapMode="none">{fit(`${tokens(context().used)} tokens`)}</text>
          <text fg={theme().muted} wrapMode="none">{Math.round(100 * context().used / context().size)}% used</text>
        </box>
      </Show>
      <Show when={state().lastUsage}>{(usage: Accessor<PromptUsage>) => (
        <box flexDirection="column" flexShrink={0}>
          <text fg={theme().text} wrapMode="none"><strong>Last turn</strong></text>
          <text fg={theme().muted} wrapMode="none">{fit(`${tokens(usage().inputTokens)} in · ${tokens(usage().outputTokens)} out`)}</text>
        </box>
      )}</Show>
    </box>
  )
}
