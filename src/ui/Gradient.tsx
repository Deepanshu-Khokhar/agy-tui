// Text with one color per character. `colors` is indexed by character and
// repeats when shorter than the text. Use with `gradient()` or `shimmer()`.
import { Index } from "solid-js"

export function ColorText(props: { text: string; colors: readonly string[]; bg?: string }) {
  const chars = () => Array.from(props.text)
  const color = (i: number) => {
    const list = props.colors
    return list.length === 0 ? undefined : list[i % list.length]
  }
  return (
    <text wrapMode="none" flexShrink={0}>
      <Index each={chars()}>
        {(char, i) => <span style={{ fg: color(i), bg: props.bg }}>{char()}</span>}
      </Index>
    </text>
  )
}

/**
 * Several lines (for example ASCII art) colored by column, so a horizontal
 * gradient runs across the whole block. `colors[i]` colors column i.
 */
export function ColorBlock(props: { lines: readonly string[]; colors: readonly string[]; bg?: string }) {
  return (
    <box flexDirection="column" flexShrink={0}>
      <Index each={props.lines}>{line => <ColorText text={line()} colors={props.colors} bg={props.bg} />}</Index>
    </box>
  )
}
