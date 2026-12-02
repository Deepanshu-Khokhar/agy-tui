import { Show, createMemo } from "solid-js"
import { useTerminalDimensions } from "@opentui/solid"
import { easeOutCubic, gradient, mix, spinner, SPINNERS, useEntrance, useFrame } from "./anim"
import { COMPACT_WORDMARK, WORDMARK } from "./art"
import { ColorBlock } from "./Gradient"
import { theme } from "./theme"

export function Home() {
  const dimensions = useTerminalDimensions()
  const entrance = useEntrance(240)
  const lines = () => dimensions().width < 36 || dimensions().height < 22 ? COMPACT_WORDMARK : WORDMARK
  const colors = createMemo(() => {
    const progress = 0.7 + 0.3 * easeOutCubic(entrance())
    return gradient(theme().gradient, lines()[0].length).map(fg => mix(theme().bg, fg, progress))
  })
  return <ColorBlock lines={lines()} colors={colors()} />
}

export function BootScreen(props: { message: string }) {
  const dimensions = useTerminalDimensions()
  const frame = useFrame(10)
  return (
    <box flexGrow={1} flexDirection="column" alignItems="center" justifyContent="center" gap={1}>
      <Show when={dimensions().width >= 12 && dimensions().height >= 8}>
        <Home />
      </Show>
      <text fg={theme().muted} wrapMode="word" maxWidth="100%">
        <span style={{ fg: theme().accent }}>{spinner(SPINNERS.dots, frame())} </span>{props.message}
      </text>
    </box>
  )
}
