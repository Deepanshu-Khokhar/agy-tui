import { afterEach, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { gradient, mix, sample, shimmer, spinner, SPINNERS } from "../src/ui/anim"
import { effortMeter, modelFamily } from "../src/ui/config"
import {
  animations,
  billionContext,
  codebaseMemory,
  contextPanel,
  loadPrefs,
  resetPrefs,
  savePrefs,
  sessionPanel,
  setAnimations,
  setBillionContext,
  setCodebaseMemory,
  setContextPanel,
  setSessionPanel,
  setSidebar,
  sidebar,
} from "../src/ui/prefs"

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

test("prefs are replaced atomically: no temp file is left, and a failed save keeps the old file", () => {
  const dir = mkdtempSync(join(tmpdir(), "agy-tui-prefs-"))
  dirs.push(dir)
  const path = join(dir, "prefs.json")
  loadPrefs(path)
  expect(setBillionContext(false)).toBe(true)
  expect(readdirSync(dir)).toEqual(["prefs.json"])

  mkdirSync(`${path}.${process.pid}.tmp`) // The sibling cannot be written, so the save must fail.
  expect(setCodebaseMemory(false)).toBe(false)
  expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ billionContext: false })
})

function tempPrefsPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "agy-tui-prefs-"))
  dirs.push(dir)
  return join(dir, "prefs.json")
}

test("session and context panels toggle independently and persist", () => {
  const path = tempPrefsPath()
  loadPrefs(path)
  setSessionPanel(false)
  expect(sessionPanel()).toBe(false)
  expect(contextPanel()).toBe(true)
  expect(sidebar()).toBe(true)
  setContextPanel(false)
  expect(sidebar()).toBe(false)
  setContextPanel(true)
  expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({
    sessionPanel: false,
    contextPanel: true,
    sidebar: true,
  })
})

test("per-panel toggles survive reset and reload", () => {
  const path = tempPrefsPath()
  loadPrefs(path)
  setSessionPanel(false)
  setContextPanel(true)
  resetPrefs()
  expect(sessionPanel()).toBe(true)
  expect(contextPanel()).toBe(true)
  loadPrefs(path)
  expect(sessionPanel()).toBe(false)
  expect(contextPanel()).toBe(true)
  expect(sidebar()).toBe(true)
})

test("Ctrl+B sidebar toggle sets both panels and keeps the legacy mirror in one save", () => {
  const path = tempPrefsPath()
  loadPrefs(path)
  setSessionPanel(false)
  setSidebar(false)
  expect(sessionPanel()).toBe(false)
  expect(contextPanel()).toBe(false)
  expect(sidebar()).toBe(false)
  expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ sessionPanel: false, contextPanel: false, sidebar: false })
  setSidebar(true)
  expect(sessionPanel() && contextPanel()).toBe(true)
  expect(JSON.parse(readFileSync(path, "utf8")).sidebar).toBe(true)
})

test("legacy sidebar boolean applies to both panels when the new fields are absent", () => {
  const path = tempPrefsPath()
  writeFileSync(path, JSON.stringify({ sidebar: false }))
  loadPrefs(path)
  expect(sessionPanel()).toBe(false)
  expect(contextPanel()).toBe(false)
  expect(sidebar()).toBe(false)
  resetPrefs()

  writeFileSync(path, JSON.stringify({ sidebar: true }))
  loadPrefs(path)
  expect(sessionPanel()).toBe(true)
  expect(contextPanel()).toBe(true)
})

test("new panel fields take precedence over the legacy sidebar boolean", () => {
  const path = tempPrefsPath()
  writeFileSync(path, JSON.stringify({ sidebar: false, sessionPanel: true }))
  loadPrefs(path)
  expect(sessionPanel()).toBe(true)
  expect(contextPanel()).toBe(false)
  expect(sidebar()).toBe(true)
  resetPrefs()

  writeFileSync(path, JSON.stringify({ sidebar: true, contextPanel: false }))
  loadPrefs(path)
  expect(sessionPanel()).toBe(true)
  expect(contextPanel()).toBe(false)
})

test("invalid or missing panel values default to on", () => {
  const path = tempPrefsPath()
  writeFileSync(path, JSON.stringify({ sessionPanel: "no", contextPanel: 0, sidebar: "off" }))
  loadPrefs(path)
  expect(sessionPanel()).toBe(true)
  expect(contextPanel()).toBe(true)
  expect(sidebar()).toBe(true)
  resetPrefs()

  writeFileSync(path, JSON.stringify({ animations: false }))
  loadPrefs(path)
  expect(sessionPanel()).toBe(true)
  expect(contextPanel()).toBe(true)
})

test("loading never writes the preferences file", () => {
  const path = tempPrefsPath()
  loadPrefs(path)
  expect(existsSync(path)).toBe(false)
  writeFileSync(path, JSON.stringify({ sidebar: false }))
  const before = readFileSync(path, "utf8")
  loadPrefs(path)
  expect(readFileSync(path, "utf8")).toBe(before)
})

test("Billion Context starts on without a preference and honours an explicit opt-out", () => {
  const path = tempPrefsPath()
  loadPrefs(path)
  expect(billionContext()).toBe(true)
  expect(existsSync(path)).toBe(false)
  for (const value of [true, "true", "false", 1, null, false, undefined]) {
    writeFileSync(path, JSON.stringify({ theme: "nord", billionContext: value }))
    loadPrefs(path)
    expect(billionContext()).toBe(value === undefined || value === true)
  }
  setAnimations(false)
  expect(billionContext()).toBe(true) // Saving a theme or other preference does not disable the default.
  expect(setBillionContext(false)).toBe(true)
  expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ theme: "nord", animations: false, billionContext: false })
  resetPrefs()
  expect(billionContext()).toBe(true)
  loadPrefs(path)
  expect(billionContext()).toBe(false)
  // A regular file as the parent makes this fail even with elevated permissions.
  loadPrefs(join(path, "unwritable"))
  expect(setBillionContext(false)).toBe(false)
  expect(billionContext()).toBe(true)
  expect(JSON.parse(readFileSync(path, "utf8")).billionContext).toBe(false)
})

test("saving an unrelated preference in an older TUI preserves a newer opt-out", () => {
  const path = tempPrefsPath()
  writeFileSync(path, JSON.stringify({ billionContext: true, codebaseMemory: true, theme: "nord" }))
  loadPrefs(path)
  // Simulate a second TUI saving new launch choices before this one changes panels.
  writeFileSync(path, JSON.stringify({ billionContext: false, codebaseMemory: false, theme: "nord" }))
  setSessionPanel(false)
  const saved = JSON.parse(readFileSync(path, "utf8"))
  expect(saved.billionContext).toBe(false)
  expect(saved.codebaseMemory).toBe(false)
  expect(saved.sessionPanel).toBe(false)
  expect(saved.theme).toBe("nord")
})

test("Codebase Memory starts on without a preference and honours an explicit opt-out", () => {
  const path = tempPrefsPath()
  loadPrefs(path)
  expect(codebaseMemory()).toBe(true)
  expect(existsSync(path)).toBe(false)
  for (const value of [true, "true", "false", 1, null, false, undefined]) {
    writeFileSync(path, JSON.stringify({ theme: "nord", codebaseMemory: value }))
    loadPrefs(path)
    expect(codebaseMemory()).toBe(value === undefined || value === true)
  }
  setAnimations(false)
  expect(codebaseMemory()).toBe(true)
  expect(setCodebaseMemory(false)).toBe(true)
  expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ theme: "nord", animations: false, codebaseMemory: false })
  resetPrefs()
  expect(codebaseMemory()).toBe(true)
  loadPrefs(path)
  expect(codebaseMemory()).toBe(false)
  loadPrefs(join(path, "unwritable"))
  expect(setCodebaseMemory(false)).toBe(false)
  expect(codebaseMemory()).toBe(true)
  expect(JSON.parse(readFileSync(path, "utf8")).codebaseMemory).toBe(false)
})

test("reset returns every panel and motion setting to defaults", () => {
  const path = tempPrefsPath()
  loadPrefs(path)
  setSidebar(false)
  setAnimations(false)
  resetPrefs()
  expect(sessionPanel()).toBe(true)
  expect(contextPanel()).toBe(true)
  expect(animations()).toBe(true)
})
