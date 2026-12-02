// Local per-turn measurements derived from what agy reported. Nothing here is estimated:
// a value the CLI did not report (or that cannot be computed) is null, not zero.
import type { PromptUsage } from "../acp/types"

/** Milliseconds from a monotonic clock. Only differences are meaningful. */
export type Clock = () => number

export const monotonicClock: Clock = () => performance.now()

export interface TurnStats {
  /** Prompt dispatch to reply, including tool, network and approval time. */
  durationMs: number
  /** Only the valid counters supplied by agy. Absent if it reported none. */
  usage?: PromptUsage
  /**
   * Time from prompt dispatch to the first nonempty assistant text chunk of this live reply.
   * Null when no such chunk arrived. Not decode speed: it includes any tool or approval time before it.
   */
  firstTextMs: number | null
  /** Reported output tokens divided by durationMs. Wall-clock throughput over the whole turn, not decode speed. */
  outputPerSecond: number | null
  /** cachedReadTokens / (inputTokens + cachedReadTokens + cachedWriteTokens) * 100. */
  cacheHitPercent: number | null
}

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0
const counters = ["inputTokens", "outputTokens", "cachedReadTokens", "cachedWriteTokens", "thoughtTokens", "totalTokens"] as const

/**
 * Share of input served from cache. inputTokens is additive with the cache counts, so the
 * denominator is their sum. A missing cache write counts as 0; a missing cache read, an invalid
 * number, or a zero denominator makes the value unknown.
 */
export function cacheHitPercent(usage: PromptUsage | undefined): number | null {
  if (!usage || !isCount(usage.inputTokens) || !isCount(usage.cachedReadTokens)) return null
  const write = usage.cachedWriteTokens === undefined ? 0 : usage.cachedWriteTokens
  if (!isCount(write)) return null
  const read = usage.cachedReadTokens
  const denominator = usage.inputTokens + read + write
  if (denominator <= 0) return null
  return (read / denominator) * 100
}

/** Reported output tokens per second of elapsed turn time. Unknown without usage or a positive duration. */
export function outputPerSecond(usage: PromptUsage | undefined, durationMs: number): number | null {
  if (!usage || !isCount(usage.outputTokens)) return null
  if (!Number.isFinite(durationMs) || durationMs <= 0) return null
  const rate = usage.outputTokens / (durationMs / 1000)
  return Number.isFinite(rate) ? rate : null
}

/** Build the stats for one successful prompt reply. Usage is copied, not referenced. */
export function turnStats(durationMs: number, usage: PromptUsage | undefined, firstTextMs: number | null): TurnStats {
  const stats: TurnStats = {
    durationMs,
    firstTextMs: firstTextMs !== null && Number.isFinite(firstTextMs) && firstTextMs >= 0 ? firstTextMs : null,
    outputPerSecond: outputPerSecond(usage, durationMs),
    cacheHitPercent: cacheHitPercent(usage),
  }
  // Keep invalid data off both rendering paths without turning an invalid cache write
  // into a missing one when calculating the hit rate above.
  for (const key of counters) {
    const value = usage?.[key]
    if (isCount(value)) (stats.usage ??= {})[key] = value
  }
  return stats
}
