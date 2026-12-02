// Small key helpers shared by the app shell. Kept dependency-free so the
// matching rules are testable and the dialogs do not each re-implement them.

export interface KeyLike {
  name: string
  ctrl?: boolean
  shift?: boolean
  meta?: boolean
  super?: boolean
  option?: boolean
  eventType?: "press" | "repeat" | "release"
}

/** Kitty keyboard protocol can report releases; UI actions only react to presses. */
export const isPress = (key: KeyLike): boolean => key.eventType !== "release"

const ENTER_NAMES = new Set(["return", "enter", "kpenter"])

export const isEnter = (key: KeyLike): boolean =>
  ENTER_NAMES.has(key.name.toLowerCase()) && !key.ctrl && !key.meta && !key.super && !key.option

export const isShiftEnter = (key: KeyLike): boolean =>
  ENTER_NAMES.has(key.name.toLowerCase()) && !!key.shift && !key.ctrl && !key.meta && !key.super

export const isEscape = (key: KeyLike): boolean => key.name === "escape" || key.name === "esc"

export const isCtrl = (key: KeyLike, letter: string): boolean =>
  !!key.ctrl && key.name.toLowerCase() === letter.toLowerCase()

export const isUp = (key: KeyLike): boolean => key.name === "up" || key.name === "arrowup"
export const isDown = (key: KeyLike): boolean => key.name === "down" || key.name === "arrowdown"

export const MODE_ORDER = ["default", "accept-edits", "auto", "plan"] as const
export const THOUGHT_ORDER = ["low", "medium", "high", "xhigh"] as const

/** Cycle through `values`, returning the next one after `current`. */
export function cycle<T extends string>(values: readonly T[], current: string | undefined, step = 1): T | undefined {
  if (values.length === 0) return undefined
  const index = current == undefined ? -1 : values.indexOf(current as T)
  if (index < 0) return step > 0 ? values[0] : values[values.length - 1]
  return values[(index + step + values.length) % values.length]
}
