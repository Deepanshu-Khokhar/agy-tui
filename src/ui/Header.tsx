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

/** Keep the end of a long path, which names the project, and mark the cut with "…". */
export function clipPath(path: string, max = 40): string {
  return path.length <= max ? path : "…" + path.slice(path.length - max + 1)
}

export function Header(props: { session: Session }) {
  return (
    <box height={1} flexDirection="row" paddingLeft={1} paddingRight={1} backgroundColor={theme().bg}>
      <text fg={theme().text} wrapMode="none" flexShrink={1}>
        <strong>{props.session.state.title || "New session"}</strong>
      </text>
      <box flexGrow={1} minWidth={2} />
      <text fg={theme().muted} wrapMode="none" flexShrink={0}>
        {clipPath(shortenHome(props.session.state.cwd))}
      </text>
    </box>
  )
}