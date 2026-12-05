import { afterEach, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { App } from "../src/ui/App"
import { createSession } from "../src/state/session"
import { animations, contextPanel, loadPrefs, resetPrefs, sessionPanel, setAnimations } from "../src/ui/prefs"
import { setTheme, theme } from "../src/ui/theme"
import { fakeAgent } from "./fake-agent"

const cleanups: (() => void)[] = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
  resetPrefs()
})

async function setup(width = 120, height = 36, now?: () => number, viaBili = false, withCodebaseMemory = false) {
  const fake = fakeAgent()
  const session = createSession("/work", fake.transport, { now })
  const t = await testRender(() => <App session={session} viaBili={viaBili} withCodebaseMemory={withCodebaseMemory} />, { width, height, kittyKeyboard: true })
  cleanups.push(() => {
    t.dispose()
    session.actions.quit()
  })
  await session.actions.start()
  await t.renderOnce()
  return { fake, session, t }
}

test("ctrl+s opens Settings with every model", async () => {
  const { t } = await setup(120, 36)
  await t.mockInput.pressKey("s", { ctrl: true })
  await t.renderOnce()
  const frame = t.captureCharFrame()
  expect(frame).toContain("Settings")
  expect(frame).toContain("Gemini 4 Neon")
  expect(frame).toContain("Gemini 4 Carbon")
  expect(frame).toContain("Gemini 4 Hydrogen")
  expect(frame).toContain("Orchestrator (Neon)")
  expect(frame).toContain("Orchestrator (Carbon)")
  expect(frame).toContain("Orchestrator (Argon)")
  expect(frame).toContain("Claude Opus 5.5")
  expect(frame).toContain("Claude Sonnet 5.5")

  const narrow = await setup(80, 24)
  await narrow.t.mockInput.pressKey("s", { ctrl: true })
  await narrow.t.renderOnce()
  const narrowFrame = narrow.t.captureCharFrame()
  expect(narrowFrame).toContain("Settings")
  expect(narrowFrame).toContain("Model")
})

test("right arrow opens Effort with Extra", async () => {
  const { t } = await setup()
  await t.mockInput.pressKey("s", { ctrl: true })
  await t.renderOnce()
  await t.mockInput.pressArrow("right")
  await t.renderOnce()
  const frame = t.captureCharFrame()
  expect(frame).toContain("Extra")
  expect(frame).toContain("maximum reasoning, slower")
})

test("opening Settings leaves the cursor on the current model", async () => {
  const { fake, session, t } = await setup()
  await session.actions.setConfig("model", "claude-opus-5-5")
  await t.flush()
  await t.mockInput.pressKey("s", { ctrl: true })
  await t.renderOnce()
  await t.mockInput.pressEnter()
  await t.flush()
  const sent = [...fake.sent].reverse().find(m => m.method === "session/set_config_option")
  expect(sent?.params).toEqual({ sessionId: "fake-session", configId: "model", value: "claude-opus-5-5" })
})

test("moving down applies the highlighted model, not the first row", async () => {
  const { fake, t } = await setup()
  await t.mockInput.pressKey("s", { ctrl: true })
  await t.renderOnce()
  // Six selectable rows below Gemini 4 Neon: Claude Opus 5.5.
  for (let i = 0; i < 6; i++) await t.mockInput.pressArrow("down")
  await t.renderOnce()
  await t.mockInput.pressEnter()
  await t.flush()
  const sent = [...fake.sent].reverse().find(m => m.method === "session/set_config_option")
  expect(sent?.params.configId).toBe("model")
  expect(sent?.params.value).toBe("claude-opus-5-5")
  expect(t.captureCharFrame()).toContain("applied")
})

test("clicking a model applies that model", async () => {
  const { fake, t } = await setup()
  await t.mockInput.pressKey("s", { ctrl: true })
  await t.renderOnce()
  const rows = t.captureCharFrame().split("\n")
  const y = rows.findIndex(row => row.includes("Claude Opus 5.5"))
  await t.mockMouse.click(rows[y].indexOf("Claude Opus 5.5") + 1, y)
  await t.flush()
  const sent = [...fake.sent].reverse().find(m => m.method === "session/set_config_option")
  expect(sent?.params.value).toBe("claude-opus-5-5")
})

test("theme tab previews on move and esc restores the original theme", async () => {
  const { t } = await setup()
  const before = theme().name
  await t.mockInput.pressKey("s", { ctrl: true })
  await t.renderOnce()
  await t.mockInput.pressKey("4")
  await t.renderOnce()
  await t.mockInput.pressArrow("down")
  await t.renderOnce()
  expect(theme().name).not.toBe(before)
  const preview = theme().name
  await t.mockInput.pressEscape()
  await t.renderOnce()
  expect(theme().name).toBe(before)
  expect(theme().name).not.toBe(preview)
})

test("applying a theme survives closing Settings and is saved", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agy-theme-prefs-"))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  const prefs = join(dir, "prefs.json")
  loadPrefs(prefs)
  const { t } = await setup()
  const before = theme().name
  await t.mockInput.pressKey("s", { ctrl: true })
  await t.renderOnce()
  await t.mockInput.pressKey("4")
  await t.renderOnce()
  await t.mockInput.pressArrow("down")
  await t.renderOnce()
  await t.mockInput.pressEnter()
  await t.renderOnce()
  const applied = theme().name
  expect(applied).not.toBe(before)
  expect(JSON.parse(readFileSync(prefs, "utf8")).theme).toBe(applied)
  await t.mockInput.pressEscape()
  await t.renderOnce()
  expect(theme().name).toBe(applied)
  setTheme(before)
})

test("interface toggle flips animations and restores cleanly", async () => {
  const { t } = await setup()
  const before = animations()
  await t.mockInput.pressKey("s", { ctrl: true })
  await t.renderOnce()
  await t.mockInput.pressKey("5")
  await t.renderOnce()
  const frame = t.captureCharFrame()
  expect(frame).toContain("Animations")
  expect(frame).toContain("Sessions panel")
  expect(frame).toContain("Context panel")
  await t.mockInput.pressEnter()
  expect(animations()).toBe(!before)
  setAnimations(before)
  expect(animations()).toBe(before)
  await t.mockInput.pressArrow("down")
  await t.mockInput.pressEnter()
  expect(sessionPanel()).toBe(false)
  expect(contextPanel()).toBe(true)
  await t.mockInput.pressArrow("down")
  await t.mockInput.pressEnter()
  expect(contextPanel()).toBe(false)
})

test("keys tab lists each shortcut with what it does", async () => {
  const { t } = await setup(120, 40)
  await t.mockInput.pressKey("s", { ctrl: true })
  await t.mockInput.pressKey("6")
  await t.renderOnce()
  const frame = t.captureCharFrame()
  expect(frame).toMatch(/ctrl\+b\s+sidebar/)
  expect(frame).toMatch(/shift\+tab\s+custom agents/i)
  expect(frame).toMatch(/esc\s+interrupt or close/)
})

test("Billion Context separates this run's route from the saved preference; clicking never reconnects", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agy-route-prefs-"))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  const prefs = join(dir, "prefs.json")
  loadPrefs(prefs)
  const { t, fake, session } = await setup(80, 24, undefined, true)
  await t.mockInput.pressKey("s", { ctrl: true })
  await t.mockInput.pressKey("5")
  await t.renderOnce()
  const before = t.captureCharFrame().split("\n")
  const y = before.findIndex(row => row.includes("Billion Context"))
  expect(y).toBeGreaterThan(-1)
  expect(before[y]).toMatch(/next launch.*on.*This run: via bili/)
  const id = session.state.sessionId
  const count = fake.sent.length
  await t.mockMouse.click(before[y].indexOf("Billion Context"), y)
  await t.renderOnce()
  expect(t.captureCharFrame()).toMatch(/next launch.*off.*This run: via bili/)
  expect(JSON.parse(readFileSync(prefs, "utf8")).billionContext).toBe(false)
  await t.mockInput.pressEnter()
  await t.renderOnce()
  expect(t.captureCharFrame()).toMatch(/next launch.*on.*This run: via bili/)
  expect(JSON.parse(readFileSync(prefs, "utf8")).billionContext).toBe(true)
  expect(session.state.sessionId).toBe(id)
  expect(fake.sent.length).toBe(count)
})

test("Codebase Memory separates this run's attachment from the saved preference; clicking never reconnects", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agy-cbm-prefs-"))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  const prefs = join(dir, "prefs.json")
  loadPrefs(prefs)
  const { t, fake, session } = await setup(80, 24, undefined, false, true)
  await t.mockInput.pressKey("s", { ctrl: true })
  await t.mockInput.pressKey("5")
  await t.renderOnce()
  const before = t.captureCharFrame().split("\n")
  const y = before.findIndex(row => row.includes("Codebase Memory"))
  expect(y).toBeGreaterThan(-1)
  expect(before[y]).toMatch(/next launch.*on.*This run: attached/)
  const id = session.state.sessionId
  const count = fake.sent.length
  await t.mockMouse.click(before[y].indexOf("Codebase Memory"), y)
  await t.renderOnce()
  const afterOff = t.captureCharFrame()
  expect(afterOff).toMatch(/next launch.*off.*This run: attached/)
  expect(afterOff).toContain("Passes codebase-memory-mcp to agy over ACP")
  expect(JSON.parse(readFileSync(prefs, "utf8")).codebaseMemory).toBe(false)
  await t.mockInput.pressEnter()
  await t.renderOnce()
  expect(t.captureCharFrame()).toMatch(/next launch.*on.*This run: attached/)
  expect(JSON.parse(readFileSync(prefs, "utf8")).codebaseMemory).toBe(true)
  expect(session.state.sessionId).toBe(id)
  expect(fake.sent.length).toBe(count)
})

test("tab underline lands under the active tab", async () => {
  const { t } = await setup(120, 40)
  await t.mockInput.pressKey("s", { ctrl: true })
  await t.mockInput.pressKey("4")
  await Bun.sleep(250)
  await t.renderOnce()
  const lines = t.captureCharFrame().split("\n")
  const strip = lines.findIndex(line => line.includes("Model") && line.includes("Interface"))
  const label = lines[strip].indexOf(" Theme ")
  const under = lines[strip + 1]
  expect(under.slice(label, label + " Theme ".length)).toBe("━".repeat(" Theme ".length))
  expect(under.slice(label - 3, label)).not.toContain("━")
})

test("wide conversations show measured context in the right pane; smaller ones use the footer", async () => {
  const { session, t } = await setup(120, 40)
  session.addUser("Hello")
  session.setState("context", { used: 50_000, size: 100_000 })
  await t.renderOnce()
  const wide = t.captureCharFrame()
  expect(wide).toContain("Context")
  expect(wide).toContain("50%")
  expect(wide).not.toContain("Claude Opus 5.5")

  t.resize(90, 28)
  await t.renderOnce()
  const narrow = t.captureCharFrame()
  expect(narrow).not.toContain("Context")
  expect(narrow).toContain("50K / 100K (50%)")
  expect(narrow).toContain("Hello")
})

test("the top of the right panel shows the latest measured turn, above context", async () => {
  const times = [100, 520, 3300]
  const { session, t } = await setup(120, 36, () => times.shift()!)
  // Isolate the 27-column rail so matching text in the transcript cannot pass this check.
  const rail = () => t.captureCharFrame().split("\n").map(line => line.slice(93).trim()).filter(Boolean).join("\n")
  await session.actions.send("Hello")
  await t.renderOnce()
  expect(rail()).toMatch(/^Last turn\s+hide\nAvg speed\s+206\.6 tok\/s\nFirst text\s+420ms\nTotal time\s+3\.2s\nCache hit\s+56\.5%/)
  expect(rail()).toMatch(/Output\s+661/)
  expect(rail()).toMatch(/Uncached in\s+18,888/)
  expect(rail()).toMatch(/Cache read\s+24,504[\s\S]*\nContext\n/)
  t.resize(120, 16)
  await t.renderOnce()
  expect(rail()).toContain("1% used") // The full readout fits at the smallest supported panel size.

  const header = t.captureCharFrame().split("\n").findIndex(line => line.slice(93).includes("Last turn"))
  const x = t.captureCharFrame().split("\n")[header].lastIndexOf("hide")
  await t.mockMouse.click(x, header)
  await t.renderOnce()
  expect(t.captureCharFrame()).not.toContain("Last turn")
  expect(t.captureCharFrame()).toContain("+ context")
  const rows = t.captureCharFrame().split("\n")
  const restore = rows.findIndex(line => line.includes("+ context"))
  await t.mockMouse.click(rows[restore].indexOf("+ context"), restore)
  await t.renderOnce()
  expect(rail()).toMatch(/^Last turn\s+hide\nAvg speed\s+206\.6 tok\/s/)

  // A second turn with no token counts replaces, rather than merges with, the first.
  session.addTurnStats({ durationMs: 1400, firstTextMs: null, outputPerSecond: null, cacheHitPercent: null })
  await t.renderOnce()
  expect(rail()).toMatch(/^Last turn\s+hide\nAvg speed\s+n\/a\nFirst text\s+n\/a\nTotal time\s+1\.4s\nCache hit\s+n\/a\nContext\n/)
  expect(rail()).not.toContain("661")
  await session.actions.load("saved-session")
  await t.renderOnce()
  expect(rail()).toMatch(/^Context\s+hide\nSaved conversation/)
  expect(rail()).not.toContain("Last turn")
})

test("settings footer stays inside the panel", async () => {
  for (const [width, height] of [[120, 36], [80, 24]] as const) {
    const { t } = await setup(width, height)
    await t.mockInput.pressKey("s", { ctrl: true })
    await t.renderOnce()
    const lines = t.captureCharFrame().split("\n")
    const footer = lines.findIndex(line => line.includes("enter apply"))
    expect(footer).toBeGreaterThan(-1)
    expect(lines[footer]).not.toContain("╰")
    expect(lines.slice(footer + 1).some(line => line.includes("╰"))).toBe(true)
  }
})
