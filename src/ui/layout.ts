export const HOME_COMPOSER_MAX = 78
export const SESSIONS_MIN_COLUMNS = 100
export const CONTEXT_MIN_COLUMNS = 120

/** Drop the context pane, then the session rail, before squeezing the composer. */
export function shellLayout(columns: number, rows: number, inSession: boolean, rails: boolean) {
  const showRails = rails && rows >= 16
  const left = showRails && columns >= SESSIONS_MIN_COLUMNS ? Math.min(27, Math.max(20, Math.floor(columns * 0.15))) : 0
  const right = showRails && inSession && columns >= CONTEXT_MIN_COLUMNS ? Math.min(42, Math.floor(columns * 0.23)) : 0
  const inset = columns >= 60 ? 2 : columns >= 24 ? 1 : 0
  const content = Math.max(1, columns - left - right - inset * 2)
  return { left, right, inset, content, composer: inSession ? content : Math.min(HOME_COMPOSER_MAX, content) }
}
