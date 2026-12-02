// A quiet line beneath the composer. Session settings live in the composer itself.
import { Show } from "solid-js"
import type { Session } from "../state/session"
import { clipColumns } from "./text"
import { theme } from "./theme"

export function modeColor(mode: string | undefined): string {
  switch (mode) {
    case "accept-edits":
      return theme().accent
    case "auto":
      return theme().warning
    case "plan":
      return theme().secondary
    default:
      return theme().primary
  }
}

function compact(n: number): string {
  const trim = (value: number) => String(Math.round(value * 10) / 10)
  if (n >= 1_000_000_000) return trim(n / 1_000_000_000) + "B"
  if (n >= 1_000_000) return trim(n / 1_000_000) + "M"
  if (n >= 1_000) return trim(n / 1_000) + "K"
  return String(n)
}

export function formatContext(used: number, size: number): string | undefined {
  if (!size) return undefined
  return `${compact(used)} / ${compact(size)} (${Math.round((used / size) * 100)}%)`
}

function displayPath(cwd: string, columns: number): string {
  const home = process.env.HOME
  const path = home && (cwd === home || cwd.startsWith(home + "/")) ? "~" + cwd.slice(home.length) : cwd
  return clipColumns(path, columns, true)
}

export function StatusBar(props: {
  session: Session
  columns: number
  showContext: boolean
  onAgents: () => void
  onPalette: () => void
}) {
  const state = () => props.session.state
  const context = () => props.showContext && formatContext(state().context.used, state().context.size)
  const switching = () => state().status === "switching"
  const showAgents = () => state().status === "ready" && props.columns >= (context() ? 73 : 49)
  const showPath = () => !switching() && props.columns >= (context() ? 57 : 30)
  return (
    <box height={1} flexShrink={0} width="100%" flexDirection="row" gap={2}>
      <Show when={showPath()}>
        <text fg={theme().muted} wrapMode="none" flexShrink={0}>
          {displayPath(state().cwd, Math.max(8, Math.min(30, props.columns - (context() ? 61 : 39))))}
        </text>
      </Show>
      <box flexGrow={1} minWidth={0} />
      <Show when={switching() && props.columns >= 19}>
        <text fg={theme().muted} wrapMode="none" flexShrink={0}>Switching session…</text>
      </Show>
      <Show when={!switching() && context() && props.columns >= 41}>
        <text fg={theme().muted} wrapMode="none" flexShrink={0}>{context()}</text>
      </Show>
      <Show when={showAgents()}>
        <text fg={theme().muted} wrapMode="none" flexShrink={0} onMouseUp={event => {
          if (event.button === 0) props.onAgents()
        }}>
          <span style={{ fg: theme().text }}>shift+tab</span> agents
        </text>
      </Show>
      <Show when={!switching()}>
        <text fg={theme().muted} wrapMode="none" flexShrink={0} onMouseUp={event => {
          if (event.button === 0) props.onPalette()
        }}>
          <span style={{ fg: theme().text }}>ctrl+p</span>{props.columns >= 24 ? " commands" : ""}
        </text>
      </Show>
    </box>
  )
}
