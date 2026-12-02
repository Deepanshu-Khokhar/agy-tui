export const HOME_COMPOSER_MAX = 78
export const SESSIONS_MIN_COLUMNS = 100
export const CONTEXT_MIN_COLUMNS = 120
export const PANELS_MIN_ROWS = 16

export interface ShellLayout {
  left: number
  right: number
  inset: number
  content: number
  composer: number
}

/**
 * Column budget for the shell. A panel reserves columns only when it is switched on and the
 * terminal is tall and wide enough. The context panel only exists inside a session. The home
 * composer is capped beside the session rail and fills the content width when no rail shows.
 */
export function shellLayout(
  columns: number,
  rows: number,
  inSession: boolean,
  sessions: boolean,
  context: boolean = sessions,
): ShellLayout {
  const tall = rows >= PANELS_MIN_ROWS
  const left = sessions && tall && columns >= SESSIONS_MIN_COLUMNS ? Math.min(27, Math.max(20, Math.floor(columns * 0.15))) : 0
  const right = context && inSession && tall && columns >= CONTEXT_MIN_COLUMNS ? Math.min(42, Math.floor(columns * 0.23)) : 0
  const inset = columns >= 60 ? 2 : columns >= 24 ? 1 : 0
  const content = Math.max(1, columns - left - right - inset * 2)
  return { left, right, inset, content, composer: inSession || left === 0 ? content : Math.min(HOME_COMPOSER_MAX, content) }
}
