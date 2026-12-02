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
  restoreSessions?: () => void
  restoreContext?: () => void
  onAgents: () => void
  onPalette: () => void
}) {
  const state = () => props.session.state
  const context = () => props.showContext ? formatContext(state().context.used, state().context.size) : undefined
  const switching = () => state().status === "switching"
  // Budget the always-reachable restore actions first, then optional hints.
  const free = () => props.columns - (props.restoreSessions ? 12 : 0) - (props.restoreContext ? 11 : 0)
    - (context() && props.columns >= 41 ? Bun.stringWidth(context()!) + 2 : 0) - (props.columns >= 24 ? 17 : 8)
  const showAgents = () => state().status === "ready" && free() >= 32
  const pathWidth = () => Math.min(30, free() - (showAgents() ? 18 : 0) - 4)
  return (
    <box height={1} flexShrink={0} width="100%" flexDirection="row" gap={2}>
      <Show when={props.restoreSessions}>
        <text fg={theme().muted} wrapMode="none" flexShrink={0} selectable={false}
          onMouseUp={e => { if (e.button === 0) props.restoreSessions?.() }}>+ sessions</text>
      </Show>
      <Show when={props.restoreContext}>
        <text fg={theme().muted} wrapMode="none" flexShrink={0} selectable={false}
          onMouseUp={e => { if (e.button === 0) props.restoreContext?.() }}>+ context</text>
      </Show>
      <Show when={!switching() && pathWidth() >= 8}>
        <text fg={theme().muted} wrapMode="none" flexShrink={0}>
          {displayPath(state().cwd, pathWidth())}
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
