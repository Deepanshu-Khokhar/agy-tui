// Home screen shown while the transcript is empty, and the boot screen shown
// while agy acp starts. Both use only theme colors and the shared animation clock.
import { createMemo, For, Show } from "solid-js"
import { useTerminalDimensions } from "@opentui/solid"
import type { Session } from "../state/session"
import { easeInOutSine, easeOutCubic, gradient, mix, shimmer, SPINNERS, spinner, useEntrance, useFrame } from "./anim"
import { COMPACT_LOGO, LOGO, STARS, TIPS } from "./art"
import { currentName, effortLevel, effortMeter } from "./config"
import { ColorBlock, ColorText } from "./Gradient"
import { mainWidth } from "./layout"
import { modeColor } from "./StatusBar"
import { theme } from "./theme"

type Size = { width: number; height: number }

// The full home needs about 27 rows below the header and above the prompt.
function useCompact(dimensions: () => Size) {
  return createMemo(() => mainWidth(dimensions) < 72 || dimensions().height < 30)
}

/** Block letters inside a dotted orbit, with a flowing brand gradient. */
function Logo(props: { compact: boolean; phase: number }) {
  const lines = () => (props.compact ? COMPACT_LOGO : LOGO)
  const count = () => Math.max(...lines().map(line => Array.from(line).length))
  return <ColorBlock lines={lines()} colors={gradient(theme().gradient, count(), props.phase)} />
}

/** Sparse stars around the wordmark; each twinkles on its own phase. */
function Starfield() {
  const frame = useFrame(8)
  const twinkle = (phase: number) =>
    mix(theme().bg, theme().muted, 0.25 + 0.75 * easeInOutSine((Math.sin(frame() * 0.22 + phase) + 1) / 2))
  const row = (index: number, glyphs: readonly string[]) => {
    const stars = STARS.filter(([, r]) => r === index)
    const first = Math.min(...stars.map(([col]) => col))
    const last = Math.max(...stars.map(([col]) => col))
    const cells: string[] = Array(last - first + 1).fill(" ")
    stars.forEach(([col], i) => {
      cells[col - first] = glyphs[i] ?? "·"
    })
    return (
      <text wrapMode="none" flexShrink={0}>
        {cells.map((glyph, i) => {
          const star = stars.find(([col]) => col - first === i)
          return <span style={{ fg: star ? twinkle(star[2]) : theme().bg }}>{glyph}</span>
        })}
      </text>
    )
  }
  return (
    <box flexDirection="column" alignItems="center" flexShrink={0} height={2}>
      {row(0, ["✦", "⋆"])}
      {row(1, ["⋆", "·"])}
    </box>
  )
}

/** A labeled, read-only value chip. */
function Chip(props: { label: string; children: any; color?: string; flex?: boolean }) {
  return (
    <box
      border
      borderStyle="rounded"
      borderColor={theme().border}
      backgroundColor={theme().panel}
      paddingLeft={1}
      paddingRight={1}
      flexDirection="row"
      alignItems="center"
      gap={1}
      flexShrink={props.flex ? 0 : 1}
    >
      <text fg={theme().muted} wrapMode="none">{props.label}</text>
      <text fg={props.color ?? theme().text} wrapMode="none">{props.children}</text>
    </box>
  )
}

const KEYS: ReadonlyArray<readonly [string, string]> = [
  ["enter", "send"],
  ["/", "commands"],
  ["ctrl+s", "settings"],
  ["tab", "mode"],
  ["ctrl+t", "effort"],
  ["ctrl+l", "sessions"],
  ["ctrl+b", "sidebar"],
  ["esc", "interrupt"],
]

/** Key hints in two aligned columns. */
function KeyHints(props: { compact: boolean }) {
  const columns = () => {
    const rows = Math.ceil(KEYS.length / 2)
    return [KEYS.slice(0, rows), KEYS.slice(rows)]
  }
  const width = () => 7
  return (
    <box flexDirection="row" justifyContent="center" gap={props.compact ? 2 : 4} flexShrink={0}>
      <For each={columns()}>
        {column => (
          <box flexDirection="column" gap={0}>
            <For each={column}>
              {([key, label]) => (
                <box flexDirection="row" gap={1} flexShrink={0}>
                  <text fg={theme().primary} wrapMode="none">{key.padEnd(width())}</text>
                  <text fg={theme().muted} wrapMode="none">{label}</text>
                </box>
              )}
            </For>
          </box>
        )}
      </For>
    </box>
  )
}

/** One rotating tip, fading to the background and back between changes. */
function Tip() {
  const frame = useFrame(10)
  const seconds = () => frame() / 10
  const index = () => Math.floor(seconds() / 7) % TIPS.length
  const fade = () => {
    const elapsed = seconds() % 7
    if (elapsed < 0.5) return 1 - elapsed / 0.5
    if (elapsed > 6.5) return (elapsed - 6.5) / 0.5
    return 1
  }
  return (
    <text fg={mix(theme().bg, theme().muted, easeInOutSine(fade()))} wrapMode="none" flexShrink={0}>
      {"✦ " + TIPS[index()]}
    </text>
  )
}

export function Home(props: { session: Session }) {
  const dimensions = useTerminalDimensions()
  const compact = useCompact(dimensions)
  const frame = useFrame(12)
  const phase = () => (frame() * 0.004) % 1
  const state = () => props.session.state

  const modelName = () => currentName(state(), "model") ?? "…"
  const effortName = () => currentName(state(), "thought_level")
  const meter = () => {
    const { level, count } = effortLevel(state())
    return effortMeter(level, count)
  }
  const modeName = () => currentName(state(), "mode") ?? "…"
  const mode = () => state().config.find(c => c.id === "mode")?.currentValue
  const version = () => (state().agentVersion ? `v${state().agentVersion}` : "")

  return (
    <box
      flexGrow={1}
      flexDirection="column"
      alignItems="center"
      justifyContent="center"
      gap={1}
      paddingTop={1}
      paddingBottom={1}
      backgroundColor={theme().bg}
      overflow="hidden"
    >
      <Show when={!compact() && dimensions().height >= 34}>
        <Starfield />
      </Show>
      <Logo compact={compact()} phase={phase()} />
      <text fg={theme().muted} wrapMode="none" flexShrink={0}>
        {"antigravity \u00b7 in your terminal" + (version() ? `   ${version()}` : "")}
      </text>
      <box flexDirection="row" justifyContent="center" gap={1} flexShrink={0}>
        <Chip label="model" flex={true}>{modelName()}</Chip>
        <Chip label="effort" color={theme().secondary} flex={true}>{effortName() ?? "…"} {meter()}</Chip>
        <Chip label="mode" color={modeColor(mode())} flex={true}>
          <span style={{ fg: modeColor(mode()) }}>●</span>
          {" " + modeName()}
        </Chip>
      </box>
      <KeyHints compact={compact()} />
      <Show when={!compact()}>
        <Tip />
      </Show>
    </box>
  )
}

/** Boot screen: the same mark with a quick gradient sweep and a shimmering status. */
export function BootScreen(props: { message: string }) {
  const dimensions = useTerminalDimensions()
  const compact = useCompact(dimensions)
  const frame = useFrame(12)
  const entrance = useEntrance(300, 30)
  const progress = () => easeOutCubic(entrance())
  const lines = () => (compact() ? COMPACT_LOGO : LOGO)
  const count = () => Math.max(...lines().map(line => Array.from(line).length))
  const phase = () => (frame() * 0.02) % 1
  const colors = () => gradient(theme().gradient, count(), phase()).map(c => mix(theme().bg, c, progress()))
  const shimmerColors = () => {
    const base = mix(theme().bg, theme().muted, progress())
    const highlight = mix(theme().bg, theme().text, progress())
    return shimmer(Array.from(props.message).length, frame(), base, highlight)
  }
  return (
    <box
      flexGrow={1}
      flexDirection="column"
      alignItems="center"
      justifyContent="center"
      gap={compact() ? 1 : 2}
      backgroundColor={theme().bg}
    >
      <ColorBlock lines={lines()} colors={colors()} />
      <box flexDirection="row" alignItems="center" gap={1} flexShrink={0}>
        <text fg={mix(theme().bg, theme().primary, progress())} wrapMode="none">
          {spinner(SPINNERS.orbit, frame())}
        </text>
        <ColorText text={props.message} colors={shimmerColors()} />
      </box>
    </box>
  )
}
