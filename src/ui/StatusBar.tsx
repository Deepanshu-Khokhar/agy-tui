// Bottom status line: mode badge, model, effort, context usage and the palette hint.
import type { Session } from "../state/session"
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

function optionName(session: Session, id: string): string | undefined {
  const option = session.state.config.find(c => c.id === id)
  return option?.options.find(o => o.value === option.currentValue)?.name ?? option?.currentValue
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

export function StatusBar(props: { session: Session }) {
  const mode = () => props.session.state.config.find(c => c.id === "mode")?.currentValue
  const modeName = () => optionName(props.session, "mode") ?? "Default"
  const model = () => optionName(props.session, "model")
  const effort = () => optionName(props.session, "thought_level")
  const context = () => formatContext(props.session.state.context.used, props.session.state.context.size)

  return (
    <box height={1} flexDirection="row" paddingLeft={1} paddingRight={1} gap={1} backgroundColor={theme().bg}>
      <text fg={theme().bg} bg={modeColor(mode())} wrapMode="none">
        {" "}
        {modeName()}{" "}
      </text>
      <text fg={theme().text} wrapMode="none">
        {model() ?? "—"}
      </text>
      <text fg={theme().muted} wrapMode="none">
        effort: {effort() ?? "—"}
      </text>
      <box flexGrow={1} />
      {context() ? (
        <text fg={theme().muted} wrapMode="none">
          {context()}
        </text>
      ) : null}
      <text fg={theme().muted} wrapMode="none">
        ctrl+p commands
      </text>
    </box>
  )
}