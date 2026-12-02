// Builds a valid unified diff for the diff renderable. Line-based LCS, with
// common prefix/suffix trimming so the usual small edit stays cheap.

export type DiffOpType = " " | "-" | "+"

export interface DiffOp {
  type: DiffOpType
  text: string
}

const CONTEXT = 3
/** Above this many cells the LCS table is skipped and the changed region becomes a full replace. */
const MAX_LCS_CELLS = 4_000_000

export function splitLines(text: string | null | undefined): string[] {
  if (!text) return []
  const lines = text.replace(/\r\n?/g, "\n").split("\n")
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop()
  return lines
}

/** LCS over two line arrays, returning the edit script in document order. */
function lcsOps(a: string[], b: string[]): DiffOp[] {
  const n = a.length
  const m = b.length
  if (n === 0) return b.map(text => ({ type: "+", text }) as DiffOp)
  if (m === 0) return a.map(text => ({ type: "-", text }) as DiffOp)

  if (n * m > MAX_LCS_CELLS) {
    return [
      ...a.map(text => ({ type: "-", text }) as DiffOp),
      ...b.map(text => ({ type: "+", text }) as DiffOp),
    ]
  }

  // dp[i][j] = LCS length of a[i..] and b[j..]
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    const row = dp[i]!
    const next = dp[i + 1]!
    for (let j = m - 1; j >= 0; j--) {
      row[j] = a[i] === b[j] ? next[j + 1]! + 1 : Math.max(next[j]!, row[j + 1]!)
    }
  }

  const ops: DiffOp[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: " ", text: a[i]! })
      i++
      j++
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      ops.push({ type: "-", text: a[i]! })
      i++
    } else {
      ops.push({ type: "+", text: b[j]! })
      j++
    }
  }
  while (i < n) ops.push({ type: "-", text: a[i++]! })
  while (j < m) ops.push({ type: "+", text: b[j++]! })
  return ops
}

export function diffOps(oldText: string | null | undefined, newText: string): DiffOp[] {
  const a = splitLines(oldText)
  const b = splitLines(newText)

  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++

  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }

  const prefix = a.slice(0, start).map(text => ({ type: " ", text }) as DiffOp)
  const middle = lcsOps(a.slice(start, endA), b.slice(start, endB))
  const suffix = a.slice(endA).map(text => ({ type: " ", text }) as DiffOp)
  return [...prefix, ...middle, ...suffix]
}

interface Hunk {
  start: number
  end: number
}

function hunkRanges(ops: DiffOp[]): Hunk[] {
  const hunks: Hunk[] = []
  for (let i = 0; i < ops.length; i++) {
    if (ops[i]!.type === " ") continue
    const start = Math.max(0, i - CONTEXT)
    const end = Math.min(ops.length - 1, i + CONTEXT)
    const last = hunks[hunks.length - 1]
    if (last && start <= last.end + 1) last.end = Math.max(last.end, end)
    else hunks.push({ start, end })
  }
  return hunks
}

/** A unified diff: `--- a/<path>`, `+++ b/<path>` and `@@ -l,s +l,s @@` hunks. */
export function unifiedDiff(path: string, oldText: string | null | undefined, newText: string): string {
  const ops = diffOps(oldText, newText)
  const header = [`--- a/${path}`, `+++ b/${path}`]

  const hunks = hunkRanges(ops)
  if (hunks.length === 0) return header.join("\n")

  // Old/new line number at each op, before the op is applied.
  const oldAt: number[] = []
  const newAt: number[] = []
  let oldLine = 1
  let newLine = 1
  for (const op of ops) {
    oldAt.push(oldLine)
    newAt.push(newLine)
    if (op.type !== "+") oldLine++
    if (op.type !== "-") newLine++
  }

  for (const hunk of hunks) {
    const slice = ops.slice(hunk.start, hunk.end + 1)
    const oldCount = slice.filter(op => op.type !== "+").length
    const newCount = slice.filter(op => op.type !== "-").length
    let oldStart = oldAt[hunk.start]!
    let newStart = newAt[hunk.start]!
    // On an empty side the spec shows the line before the insertion point.
    if (oldCount === 0) oldStart -= 1
    if (newCount === 0) newStart -= 1

    header.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`)
    for (const op of slice) header.push(op.type + op.text)
  }

  return header.join("\n")
}
