// STUB — owned by the transcript worker. Contract: export `Transcript`.
import type { Session } from "../../state/session"
import { theme } from "../theme"

export function Transcript(props: { session: Session }) {
  return (
    <scrollbox flexGrow={1} stickyScroll stickyStart="bottom">
      <text fg={theme().muted}>{props.session.state.items.length} items</text>
    </scrollbox>
  )
}
