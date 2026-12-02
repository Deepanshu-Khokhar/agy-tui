// Bottom status line: mode pill, model, effort meter, context bar and key hints.
import { useTerminalDimensions } from "@opentui/solid"
import type { Session } from "../state/session"
import { gradient, mix } from "./anim"
import { mainWidth } from "./layout"
import { configOption, currentName, effortLevel, effortMeter, modelFamily } from "./config"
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
  const trim = (value: number) => {
    const rounded = Math.round(value * 10) / 10
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
  }
  if (n >= 1_000_000_000) return trim(n / 1_000_000_000) + "B"
  if (n >= 1_000_000) return trim(n / 1_000_000) + "M"
  if (n >= 1_000) return trim(n / 1_000) + "K"
  return String(n)
}

export function formatContext(used: number, size: number): string | undefined {
  if (!size) return undefined
  const pct = Math.round((used / size) * 100)
  return `${compact(used)} / ${compact(size)} (${pct}%)`
}

const HINTS = "ctrl+s settings  ctrl+p commands"

/** The context bar fills from success through warning to error as usage grows. */
function contextColor(ratio: number): string {
  const t = theme()
  if (ratio >= 1) return t.error
  if (ratio >= 0.75) return mix(t.warning, t.error, (ratio - 0.75) / 0.25)
  if (ratio >= 0.5) return mix(t.success, t.warning, (ratio - 0.5) / 0.25)
  return t.success
}

function ContextBar(props: { used: number; size: number }) {
  const cells = () => {
    const ratio = props.size ? Math.min(1, props.used / props.size) : 0
    const filled = Math.round(ratio * 8)
    return Array.from({ length: 8 }, (_, i) => ({
      char: i < filled ? "▰" : "▱",
      color: contextColor((i + 0.5) / 8),
    }))
  }
  return (
    <text wrapMode="none" flexShrink={0}>
      {cells().map(cell => (
        <span style={{ fg: cell.color }}>{cell.char}</span>
      ))}
    </text>
  )
}

export function StatusBar(props: { session: Session }) {
  const dimensions = useTerminalDimensions()
  const state = () => props.session.state
  const mode = () => configOption(state(), "mode")?.currentValue
  const modeName = () => currentName(state(), "mode") ?? "Default"
  const model = () => currentName(state(), "model")
  const modelId = () => configOption(state(), "model")?.currentValue ?? ""
  const family = () => modelFamily(modelId())
  const effort = () => effortLevel(state())
  const context = () => formatContext(state().context.used, state().context.size)
  // Measured on the main column: the sidebar takes its own width out of the terminal.
  const showHints = () => mainWidth(dimensions) >= 100
  const showNumbers = () => mainWidth(dimensions) >= 85
  const effortColors = () => gradient(theme().gradient, Math.max(1, effort().count))

  return (
    <box height={1} flexDirection="row" paddingLeft={1} paddingRight={1} gap={1} backgroundColor={theme().bg}>
      <text wrapMode="none" flexShrink={0}>
        <span style={{ fg: modeColor(mode()), bg: theme().bg }}>▐</span>
        <span style={{ fg: theme().bg, bg: modeColor(mode()) }}>
          <strong>{modeName()}</strong>
        </span>
        <span style={{ fg: modeColor(mode()), bg: theme().bg }}>▌</span>
      </text>
      <text fg={theme().text} wrapMode="none" flexShrink={0}>
        {model() ?? "—"}
        <span style={{ fg: theme().muted }}> {family()}</span>
      </text>
      <text wrapMode="none" flexShrink={0}>
        <span style={{ fg: theme().muted }}>effort </span>
        {Array.from(effortMeter(effort().level, effort().count)).map((cell, i) => (
          <span style={{ fg: effortColors()[i] ?? theme().primary }}>{cell}</span>
        ))}
        <span style={{ fg: theme().text }}> {currentName(state(), "thought_level") ?? "—"}</span>
      </text>
      <box flexGrow={1} minWidth={0} />
      {state().context.size > 0 ? (
        <>
          <ContextBar used={state().context.used} size={state().context.size} />
          {showNumbers() ? (
            <text fg={theme().muted} wrapMode="none" flexShrink={0}>
              {context()}
            </text>
          ) : null}
        </>
      ) : null}
      {showHints() ? (
        <text fg={theme().muted} wrapMode="none" flexShrink={0}>
          {HINTS}
        </text>
      ) : null}
    </box>
  )
}
