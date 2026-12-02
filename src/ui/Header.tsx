// One-line title bar: session title on the left, working directory on the right.
import type { Session } from "../state/session"
import { theme } from "./theme"

export function shortenHome(path: string): string {
  const home = process.env.HOME
  if (!home) return path
  if (path === home) return "~"
  if (path.startsWith(home + "/")) return "~" + path.slice(home.length)
  return path
}

export function Header(props: { session: Session }) {
  return (
    <box height={1} flexDirection="row" paddingLeft={1} paddingRight={1} backgroundColor={theme().bg}>
      <text fg={theme().text} wrapMode="none">
        <strong>{props.session.state.title || "New session"}</strong>
      </text>
      <box flexGrow={1} />
      <text fg={theme().muted} wrapMode="none">
        {shortenHome(props.session.state.cwd)}
      </text>
    </box>
  )
}