// Home screen shown while the transcript is empty, and the boot screen shown
// while agy acp starts. STUB: owned by the "home" worker.
import type { Session } from "../state/session"
import { theme } from "./theme"

export function Home(props: { session: Session }) {
  return (
    <box flexGrow={1} alignItems="center" justifyContent="center">
      <text fg={theme().primary}>agy</text>
    </box>
  )
}

export function BootScreen(props: { message: string }) {
  return (
    <box flexGrow={1} alignItems="center" justifyContent="center" flexDirection="column" gap={1}>
      <text fg={theme().primary}>
        <strong>agy</strong>
      </text>
      <text fg={theme().muted}>{props.message}</text>
    </box>
  )
}
