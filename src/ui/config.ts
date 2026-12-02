// Read helpers for agy's config options (model, thought_level, mode). agy owns
// the lists; the UI never hard-codes model names, only falls back for cycling.
import type { ConfigOption } from "../acp/types"
import type { AppState } from "../state/store"

export type ConfigId = "model" | "thought_level" | "mode"

export function configOption(state: AppState, id: ConfigId): ConfigOption | undefined {
  return state.config.find(c => c.id === id)
}

/** Display name of the current value, or undefined before agy sent the option. */
export function currentName(state: AppState, id: ConfigId): string | undefined {
  const option = configOption(state, id)
  return option?.options.find(o => o.value === option.currentValue)?.name ?? option?.currentValue
}

export type ModelFamily = "gemini" | "claude" | "gpt" | "other"

/** Provider family from a model id, for grouping and badges. */
export function modelFamily(value: string): ModelFamily {
  const v = value.toLowerCase()
  if (v.includes("claude")) return "claude"
  if (v.includes("gemini")) return "gemini"
  if (v.includes("gpt") || /^o\d/.test(v)) return "gpt"
  return "other"
}

/**
 * Effort as a level: index of the current thought_level among its options
 * (0 = lowest) and the number of levels. Returns {level: -1} when unknown.
 */
export function effortLevel(state: AppState): { level: number; count: number } {
  const option = configOption(state, "thought_level")
  if (!option) return { level: -1, count: 0 }
  return { level: option.options.findIndex(o => o.value === option.currentValue), count: option.options.length }
}

/** A meter such as "▰▰▰▱" for level 2 of 4 (0-based level). */
export function effortMeter(level: number, count: number, on = "▰", off = "▱"): string {
  if (count <= 0) return ""
  return on.repeat(Math.max(0, level + 1)) + off.repeat(Math.max(0, count - level - 1))
}
