import { expect, test } from "bun:test"
import type { PromptUsage } from "../src/acp/types"
import { cacheHitPercent, outputPerSecond, turnStats } from "../src/state/turn-stats"

// Fixture reported by agy in test/fixtures/edit-and-shell.ndjson.
const fixture: PromptUsage = {
  inputTokens: 18888,
  outputTokens: 661,
  cachedReadTokens: 24504,
  cachedWriteTokens: 0,
  thoughtTokens: 320,
  totalTokens: 44053,
}

test("cache hit uses additive input, cache read and cache write as the denominator", () => {
  expect(cacheHitPercent(fixture)).toBeCloseTo((24504 / (18888 + 24504 + 0)) * 100, 10)
  expect(cacheHitPercent({ ...fixture, cachedWriteTokens: 1000 })).toBeCloseTo((24504 / (18888 + 24504 + 1000)) * 100, 10)
})

test("a missing cache write counts as zero, but a missing cache read is unknown", () => {
  const { cachedWriteTokens: _, ...noWrite } = fixture
  expect(cacheHitPercent(noWrite)).toBeCloseTo((24504 / (18888 + 24504)) * 100, 10)
  const { cachedReadTokens: __, ...noRead } = fixture
  expect(cacheHitPercent(noRead)).toBeNull()
})

test("real zeros are preserved, not treated as unknown", () => {
  expect(cacheHitPercent({ ...fixture, cachedReadTokens: 0 })).toBe(0)
  expect(outputPerSecond({ ...fixture, outputTokens: 0 }, 1000)).toBe(0)
})

test("zero denominator, invalid numbers and missing usage are unknown", () => {
  expect(cacheHitPercent({ ...fixture, inputTokens: 0, cachedReadTokens: 0, cachedWriteTokens: 0 })).toBeNull()
  expect(cacheHitPercent({ ...fixture, inputTokens: -1 })).toBeNull()
  expect(cacheHitPercent({ ...fixture, cachedReadTokens: Number.NaN })).toBeNull()
  expect(cacheHitPercent({ ...fixture, cachedWriteTokens: Number.POSITIVE_INFINITY })).toBeNull()
  expect(cacheHitPercent(undefined)).toBeNull()
  expect(outputPerSecond(undefined, 1000)).toBeNull()
  expect(outputPerSecond({ ...fixture, outputTokens: Number.NaN }, 1000)).toBeNull()
})

test("tokens per second divides reported output tokens by elapsed time", () => {
  expect(outputPerSecond(fixture, 3000)).toBeCloseTo(661 / 3, 10)
})

test("only valid token counts reach the UI; an invalid cache-write count is unknown, not zero", () => {
  const bad = { ...fixture, outputTokens: "661", cachedWriteTokens: null, totalTokens: -1 } as unknown as PromptUsage
  expect(turnStats(1200, bad, 200)).toEqual({ durationMs: 1200, firstTextMs: 200,
    usage: { inputTokens: 18888, cachedReadTokens: 24504, thoughtTokens: 320 }, outputPerSecond: null, cacheHitPercent: null })
  expect(turnStats(1200, { outputTokens: 0.5 } as PromptUsage, null).usage).toBeUndefined()
  expect(turnStats(1200, { outputTokens: 0 } as PromptUsage, null).usage).toEqual({ outputTokens: 0 })
})

test("non-positive or non-finite elapsed time gives no rate", () => {
  expect(outputPerSecond(fixture, 0)).toBeNull()
  expect(outputPerSecond(fixture, -5)).toBeNull()
  expect(outputPerSecond(fixture, Number.NaN)).toBeNull()
})

test("turnStats keeps elapsed time when usage is absent and copies usage when present", () => {
  expect(turnStats(1500, undefined, null)).toEqual({ durationMs: 1500, firstTextMs: null, outputPerSecond: null, cacheHitPercent: null })
  const stats = turnStats(3000, fixture, 400)
  expect(stats).toEqual({
    durationMs: 3000,
    firstTextMs: 400,
    usage: fixture,
    outputPerSecond: 661 / 3,
    cacheHitPercent: (24504 / 43392) * 100,
  })
  expect(stats.usage).not.toBe(fixture)
})

test("firstTextMs is kept only when it is a finite, non-negative time", () => {
  expect(turnStats(1000, undefined, 0).firstTextMs).toBe(0)
  expect(turnStats(1000, undefined, null).firstTextMs).toBeNull()
  expect(turnStats(1000, undefined, -1).firstTextMs).toBeNull()
  expect(turnStats(1000, undefined, Number.NaN).firstTextMs).toBeNull()
  expect(turnStats(1000, undefined, Number.POSITIVE_INFINITY).firstTextMs).toBeNull()
})
