import { For, Show, createMemo } from "solid-js"
import { useTerminalDimensions } from "@opentui/solid"
import { basename } from "node:path"
import type { SessionSummary } from "../acp/types"
import type { Session } from "../state/session"
import { mix } from "./anim"
import { clipColumns } from "./text"
import { theme } from "./theme"

export function SessionRail(props: {
  session: Session
  sessions: readonly SessionSummary[]
  width: number
  onNew: () => void
  onSelect: (id: string) => void
  onHide: () => void
}) {
  const dimensions = useTerminalDimensions()
  const state = () => props.session.state
  const available = () => state().status === "ready" && !state().permission
  const isActive = (id: string) => state().sessionId === id
  const title = () => state().title.trim() || "New session"
  const fresh = () => state().items.length === 0
  const saved = createMemo(() => {
    const id = state().sessionId
    const items = props.sessions.filter(item => item.sessionId !== id || !fresh())
    // The running conversation may not be in agy's saved list yet.
    return id && !fresh() && !items.some(item => item.sessionId === id)
      ? [{ sessionId: id, cwd: state().cwd }, ...items]
      : items
  })

  return (
    <box width={props.width} flexShrink={0} flexDirection="column" overflow="hidden"
      padding={2} gap={1} backgroundColor={mix(theme().bg, theme().panel, 0.45)}>
      <box height={1} flexShrink={0} flexDirection="row" justifyContent="space-between">
        <text fg={theme().text}><strong>Sessions</strong></text>
        <text fg={theme().muted} selectable={false} onMouseUp={e => { if (e.button === 0) props.onHide() }}>hide</text>
      </box>
      <Show when={saved().length > 0}>
        <scrollbox scrollX={false} flexShrink={1} minHeight={0}
          height={Math.min(saved().length * 3 - 1, Math.max(1, dimensions().height - 9))}
          verticalScrollbarOptions={{ visible: false }}>
          <box flexDirection="column" gap={1}>
            <For each={saved()}>{item => {
              const active = () => isActive(item.sessionId)
              const name = () => clipColumns(active() ? title() : item.title?.trim() || "Untitled session", props.width - 4)
              return (
                <box flexDirection="column" flexShrink={0} onMouseUp={event => {
                  if (event.button === 0 && available() && !active()) props.onSelect(item.sessionId)
                }}>
                  <text fg={active() ? theme().text : theme().muted} wrapMode="none" height={1} selectable={false}>
                    <Show when={active()} fallback={name()}><strong>{name()}</strong></Show>
                  </text>
                  <text fg={theme().muted} wrapMode="none" height={1} selectable={false}>
                    {clipColumns(basename(item.cwd) || item.cwd, props.width - 4)}
                  </text>
                </box>
              )
            }}</For>
          </box>
        </scrollbox>
      </Show>
      <text fg={available() && fresh() ? theme().text : theme().muted} wrapMode="none"
        height={1} flexShrink={0} selectable={false} onMouseUp={event => {
          if (event.button === 0 && available()) props.onNew()
        }}>
        <Show when={fresh()} fallback="+ New session"><strong>+ New session</strong></Show>
      </text>
    </box>
  )
}
