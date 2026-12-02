// Right-hand session panel. STUB: owned by the "settings" worker.
import type { Session } from "../state/session"
import { theme } from "./theme"

export function Sidebar(props: { session: Session; width: number }) {
  return (
    <box width={props.width} flexShrink={0} flexDirection="column" backgroundColor={theme().panel} paddingLeft={1}>
      <text fg={theme().muted}>Session</text>
    </box>
  )
}
