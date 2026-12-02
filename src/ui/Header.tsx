// One-line title bar: gradient wordmark, session title and the working directory.
import { useTerminalDimensions } from "@opentui/solid"
import type { Session } from "../state/session"
import { SPINNERS, gradient, spinner, useFrame } from "./anim"
import { ColorText } from "./Gradient"
import { mainWidth } from "./layout"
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

/** Keep the start of a title, which names the task, and mark the cut with "…". */
function truncate(value: string, max: number): string {
  if (max <= 0) return ""
  if (value.length <= max) return value
  if (max === 1) return "…"
  return value.slice(0, max - 1) + "…"
}

export function Header(props: { session: Session }) {
  const dimensions = useTerminalDimensions()
  const busy = () => props.session.state.status === "busy"
  const frame = useFrame(8, busy)
  const wordmark = () => (busy() ? spinner(SPINNERS.star, frame()) : "◆") + " agy"
  const cwd = () =>
    clipPath(shortenHome(props.session.state.cwd), Math.max(8, Math.min(40, Math.floor(mainWidth(dimensions) * 0.3))))
  const titleMax = () => Math.max(1, mainWidth(dimensions) - 5 - 3 - cwd().length - 4)
  const title = () => truncate(props.session.state.title || "New session", titleMax())

  return (
    <box height={1} flexDirection="row" paddingLeft={1} paddingRight={1} backgroundColor={theme().bg}>
      <ColorText text={wordmark()} colors={gradient(theme().gradient, 5)} />
      <text fg={theme().border} wrapMode="none" flexShrink={0}>
        {" │ "}
      </text>
      <text fg={theme().text} wrapMode="none" flexShrink={1}>
        <strong>{title()}</strong>
      </text>
      <box flexGrow={1} minWidth={1} />
      <text fg={theme().muted} wrapMode="none" flexShrink={0}>
        {cwd()}
      </text>
    </box>
  )
}
