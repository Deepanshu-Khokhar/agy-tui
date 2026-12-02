const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 })
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 })

/** Use the full value unless the panel would cut off digits or the unit. */
export function formatTurnNumber(value: number, columns = Infinity): string {
  const full = decimal.format(value)
  if (full.length <= columns) return full
  const short = compact.format(value)
  return short.length <= columns ? short : value.toExponential(1)
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 60_000) return `${decimal.format(ms / 1000)}s`
  const seconds = Math.round(ms / 1000)
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}
