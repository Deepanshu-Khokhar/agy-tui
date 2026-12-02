import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { gradient, mix, sample, shimmer, spinner, SPINNERS } from "../src/ui/anim"
import { effortMeter, modelFamily } from "../src/ui/config"
import { animations, loadPrefs, resetPrefs, savePrefs, setAnimations, sidebar } from "../src/ui/prefs"

const dirs: string[] = []
afterEach(() => {
  resetPrefs()
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

test("mix blends hex colors and clamps t", () => {
  expect(mix("#000000", "#ffffff", 0)).toBe("#000000")
  expect(mix("#000000", "#ffffff", 1)).toBe("#ffffff")
  expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080")
  expect(mix("#000", "#fff", 2)).toBe("#ffffff")
})

test("gradient starts and ends on the stops and loops when it moves", () => {
  const stops = ["#ff0000", "#00ff00", "#0000ff"]
  const still = gradient(stops, 5)
  expect(still).toHaveLength(5)
  expect(still[0]).toBe("#ff0000")
  expect(still[2]).toBe("#00ff00")
  expect(still[4]).toBe("#0000ff")
  expect(gradient(stops, 5, 1)).toEqual(gradient(stops, 5, 2))
  expect(gradient(stops, 0)).toEqual([])
  expect(sample(stops, 0.5)).toBe("#00ff00")
})

test("shimmer lights cells near the band and leaves the rest at base", () => {
  const colors = shimmer(20, 10, "#000000", "#ffffff", 4)
  expect(colors).toHaveLength(20)
  expect(colors[6]).toBe("#ffffff") // the band enters from `band` cells left of column 0
  expect(colors[15]).toBe("#000000")
})

test("spinner wraps frames", () => {
  expect(spinner(SPINNERS.dots, 0)).toBe(spinner(SPINNERS.dots, SPINNERS.dots.length))
  expect(spinner(SPINNERS.dots, -1)).toBe(SPINNERS.dots[SPINNERS.dots.length - 1])
})

test("effort meter and model family", () => {
  expect(effortMeter(2, 4)).toBe("▰▰▰▱")
  expect(effortMeter(-1, 4)).toBe("▱▱▱▱")
  expect(modelFamily("claude-opus-5-5")).toBe("claude")
  expect(modelFamily("gemini-pro-orchestrator")).toBe("gemini")
  expect(modelFamily("gpt-6")).toBe("gpt")
  expect(modelFamily("orchestrator")).toBe("other")
})

test("prefs load, save and tolerate a broken file", () => {
  const dir = mkdtempSync(join(tmpdir(), "agy-tui-prefs-"))
  dirs.push(dir)
  const path = join(dir, "nested", "prefs.json")

  expect(loadPrefs(path)).toEqual({})
  setAnimations(false)
  savePrefs({ theme: "nord" })
  expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ animations: false, theme: "nord" })

  setAnimations(true)
  writeFileSync(path, JSON.stringify({ animations: false, sidebar: false }))
  loadPrefs(path)
  expect(animations()).toBe(false)
  expect(sidebar()).toBe(false)

  writeFileSync(path, "{not json")
  expect(loadPrefs(path)).toEqual({})
})
