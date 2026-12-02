// Pure presentation helpers for the transcript. Paths are shown relative to
// the session cwd; command output loses agy's wrapper preamble.

export function relativePath(path: string, cwd: string): string {
  if (!cwd) return path
  const base = cwd.length > 1 && cwd.endsWith("/") ? cwd.slice(0, -1) : cwd
  if (path === base) return "."
  const prefix = base.endsWith("/") ? base : base + "/"
  return path.startsWith(prefix) ? path.slice(prefix.length) : path
}

export function thoughtPreview(text: string, limit = 80): string {
  const flat = text.replace(/\s+/g, " ").trim()
  if (flat.length <= limit) return flat
  return flat.slice(0, limit).trimEnd() + "…"
}

const PREAMBLE = [
  /^Created At:.*/i,
  /^Completed At:.*/i,
  /^Command exited with code -?\d+\.?$/i,
  /^Command output:\s*$/i,
]

/** Number of the command's exit code in agy's output preamble, when present. */
export function preambleExitCode(output: string): number | undefined {
  const match = /^Command exited with code (-?\d+)\.?$/m.exec(output)
  return match ? Number(match[1]) : undefined
}

/** Command output with agy's metadata preamble and surrounding blank lines removed. */
export function cleanCommandOutput(output: string): string {
  const lines = output.replace(/\r\n?/g, "\n").split("\n")
  const kept = lines.filter(line => !PREAMBLE.some(re => re.test(line.trim())))
  while (kept.length > 0 && kept[0]!.trim() === "") kept.shift()
  while (kept.length > 0 && kept[kept.length - 1]!.trim() === "") kept.pop()
  return kept.join("\n")
}

export function lastLines(text: string, count: number): string {
  const lines = text.split("\n")
  return lines.slice(Math.max(0, lines.length - count)).join("\n")
}

/** Extract plain text from a tool content block (used when rawOutput is absent). */
export function contentText(content: unknown): string | undefined {
  if (!content || typeof content !== "object") return undefined
  const block = content as { type?: string; content?: unknown }
  if (block.type !== "content") return undefined
  const inner = block.content
  if (!inner || typeof inner !== "object") return undefined
  const text = (inner as { text?: unknown }).text
  return typeof text === "string" ? text : undefined
}