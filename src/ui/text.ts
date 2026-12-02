const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })

/** Clip to terminal cells, not UTF-16 units. Never split a wide glyph or emoji. */
export function clipColumns(text: string, columns: number, keepEnd = false): string {
  if (columns < 1) return ""
  const line = text.replace(/[\r\n\t]+/g, " ")
  if (Bun.stringWidth(line) <= columns) return line
  const segments = Array.from(graphemes.segment(line), ({ segment }) => segment)
  if (keepEnd) segments.reverse()
  let used = 1
  let result = ""
  for (const segment of segments) {
    used += Bun.stringWidth(segment)
    if (used > columns) break
    result = keepEnd ? segment + result : result + segment
  }
  return keepEnd ? "…" + result : result + "…"
}
