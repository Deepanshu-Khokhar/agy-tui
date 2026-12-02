import { Show, createMemo, type Accessor } from "solid-js"
import type { Session } from "../state/session"
import type { TurnStats } from "../state/turn-stats"
import { mix } from "./anim"
import { clipColumns } from "./text"
import { theme } from "./theme"
import { formatDuration, formatTurnNumber } from "./turn-format"

const tokens = (n: number) => n.toLocaleString("en-US")

function Metric(props: { label: string; value: number | string | null; columns: number; unit?: string }) {
  const display = () => {
    if (props.value === null) return "n/a"
    if (typeof props.value === "string") return props.value
    const unit = props.unit ?? ""
    return formatTurnNumber(props.value, props.columns - props.label.length - unit.length - 1) + unit
  }
  return (
    <box height={1} flexDirection="row" justifyContent="space-between">
      <text fg={theme().muted} wrapMode="none">{props.label}</text>
      <text fg={props.value === null ? theme().muted : theme().text} wrapMode="none">{display()}</text>
    </box>
  )
}

export function Sidebar(props: { session: Session; width: number; onHide: () => void }) {
  const state = () => props.session.state
  const context = () => state().context
  // Read the same completed turn as the transcript. Replayed messages have no timing record.
  const latest = createMemo(() => state().items.findLast(item => item.kind === "turn_stats")?.stats)
  const columns = () => props.width - 4
  const fit = (text: string) => clipColumns(text, columns())

  return (
    <box width={props.width} flexShrink={0} flexDirection="column" overflow="hidden"
      backgroundColor={mix(theme().bg, theme().panel, 0.45)} padding={2} paddingBottom={0} gap={1}>
      <box height={1} flexShrink={0} flexDirection="row" justifyContent="space-between">
        <text fg={theme().text}><strong>{latest() ? "Last turn" : "Context"}</strong></text>
        <text fg={theme().muted} selectable={false} onMouseUp={e => { if (e.button === 0) props.onHide() }}>hide</text>
      </box>
      <Show when={latest()}>{(stats: Accessor<TurnStats>) => (
        <box flexDirection="column" flexShrink={0}>
          <Metric columns={columns()} label="Avg speed" value={stats().outputPerSecond} unit=" tok/s" />
          <Metric columns={columns()} label="First text" value={stats().firstTextMs === null ? null : formatDuration(stats().firstTextMs!)} />
          <Metric columns={columns()} label="Total time" value={formatDuration(stats().durationMs)} />
          <Metric columns={columns()} label="Cache hit" value={stats().cacheHitPercent} unit="%" />
          <Show when={stats().usage?.outputTokens != null}><Metric columns={columns()} label="Output" value={stats().usage!.outputTokens!} /></Show>
          <Show when={stats().usage?.inputTokens != null}><Metric columns={columns()} label="Uncached in" value={stats().usage!.inputTokens!} /></Show>
          <Show when={stats().usage?.cachedReadTokens != null}><Metric columns={columns()} label="Cache read" value={stats().usage!.cachedReadTokens!} /></Show>
        </box>
      )}</Show>
      <box flexDirection="column" flexShrink={0}>
        <Show when={latest()}><text fg={theme().text}><strong>Context</strong></text></Show>
        <text fg={theme().text} wrapMode="none">{fit(state().title)}</text>
        <Show when={context().size > 0}>
          <text fg={theme().muted} wrapMode="none">{fit(`${tokens(context().used)} tokens`)}</text>
          <text fg={theme().muted} wrapMode="none">{Math.round(100 * context().used / context().size)}% used</text>
        </Show>
      </box>
    </box>
  )
}
