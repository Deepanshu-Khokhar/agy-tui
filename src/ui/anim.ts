// Motion and color helpers shared by every component.
//
// Rules:
// - All motion goes through `useFrame`. It stops when the "animations"
//   preference is off, so one switch freezes every effect on a still frame.
// - Per-character color needs `<span style={{ fg }}>`. A bare `fg` prop on a
//   span is ignored by @opentui/solid 0.9.
// - Colors come from `theme()`; these helpers only blend theme colors.
import { createSignal, type Accessor } from "solid-js"
import { onAnimationTick } from "@opentui/solid"
import { animations } from "./prefs"

/**
 * Frame counter that advances `fps` times a second while `active()` is true
 * and animations are on. Paused, it keeps its last value.
 */
export function useFrame(fps: number, active: Accessor<boolean> = () => true): Accessor<number> {
  const [frame, setFrame] = createSignal(0)
  onAnimationTick(
    () => (animations() && active() ? fps : undefined),
    () => setFrame(f => f + 1),
  )
  return frame
}

/**
 * Progress from 0 to 1 over `ms` milliseconds, starting when the component
 * mounts. Returns 1 at once when animations are off. Use for entrances.
 */
export function useEntrance(ms = 220, fps = 30): Accessor<number> {
  const total = Math.max(1, Math.round((ms / 1000) * fps))
  const [done, setDone] = createSignal(false)
  const frame = useFrame(fps, () => !done())
  return () => {
    if (!animations()) return 1
    const t = Math.min(1, frame() / total)
    if (t >= 1 && !done()) queueMicrotask(() => setDone(true))
    return t
  }
}

export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3)
export const easeInOutSine = (t: number): number => -(Math.cos(Math.PI * t) - 1) / 2

/** Smooth 0 → 1 → 0 wave that repeats every `period` frames. */
export const pulse = (frame: number, period: number): number => (1 - Math.cos((2 * Math.PI * frame) / period)) / 2

/** Spinner frame sets. Pick one per purpose and keep it. */
export const SPINNERS = {
  dots: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"],
  orbit: ["◜", "◠", "◝", "◞", "◡", "◟"],
  pulse: ["·", "∙", "•", "●", "•", "∙"],
  bars: ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█", "▇", "▆", "▅", "▄", "▃", "▂"],
  star: ["✶", "✸", "✹", "✺", "✹", "✸"],
} as const

export function spinner(set: readonly string[], frame: number): string {
  return set[((frame % set.length) + set.length) % set.length]
}

type Rgb = [number, number, number]

function parseHex(hex: string): Rgb {
  let h = hex.trim().replace(/^#/, "")
  if (h.length === 3) h = h.split("").map(c => c + c).join("")
  const n = Number.parseInt(h.slice(0, 6), 16)
  if (Number.isNaN(n)) return [0, 0, 0]
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const toHex = ([r, g, b]: Rgb): string =>
  "#" + [r, g, b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")

/** Blend two hex colors; t=0 gives `a`, t=1 gives `b`. */
export function mix(a: string, b: string, t: number): string {
  const x = parseHex(a)
  const y = parseHex(b)
  const k = Math.max(0, Math.min(1, t))
  return toHex([x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k])
}

/** Sample a color at position t (0..1) along evenly spaced stops. */
export function sample(stops: readonly string[], t: number): string {
  if (stops.length === 0) return "#000000"
  if (stops.length === 1) return stops[0]
  const k = Math.max(0, Math.min(1, t)) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(k))
  return mix(stops[i], stops[i + 1], k - i)
}

/**
 * `count` colors along `stops`. `phase` (any number, wraps every 1.0) slides
 * the gradient; the stops are mirrored so a moving gradient loops without a seam.
 */
export function gradient(stops: readonly string[], count: number, phase = 0): string[] {
  if (count <= 0) return []
  const looped = phase === 0 ? stops : [...stops, ...stops.slice(0, -1).reverse()]
  const out: string[] = []
  for (let i = 0; i < count; i++) {
    const base = count === 1 ? 0 : i / (count - 1)
    if (phase === 0) {
      out.push(sample(looped, base))
    } else {
      const span = stops.length / Math.max(1, looped.length)
      const t = (((base * span + phase) % 1) + 1) % 1
      out.push(sample(looped, t))
    }
  }
  return out
}

/**
 * Per-character colors for a highlight band sweeping across `count` cells.
 * `frame` moves the band one cell per frame; the band loops with a gap.
 */
export function shimmer(count: number, frame: number, base: string, highlight: string, band = 6): string[] {
  const period = count + band * 2
  const center = (frame % period) - band
  const out: string[] = []
  for (let i = 0; i < count; i++) {
    const d = Math.abs(i - center)
    out.push(d >= band ? base : mix(highlight, base, d / band))
  }
  return out
}
