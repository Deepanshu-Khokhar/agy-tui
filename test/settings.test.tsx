import { afterEach, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { App } from "../src/ui/App"
import { createSession } from "../src/state/session"
import { animations, setAnimations } from "../src/ui/prefs"
import { theme } from "../src/ui/theme"
import { fakeAgent } from "./fake-agent"

const cleanups: (() => void)[] = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
})

async function setup(width = 120, height = 36) {
  const fake = fakeAgent()
  const session = createSession("/work", fake.transport)
  const t = await testRender(() => <App session={session} />, { width, height, kittyKeyboard: true })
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
  console.log("=== SETTINGS 120x36 ===\n" + frame)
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
  console.log("=== SETTINGS 80x24 ===\n" + narrowFrame)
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
  console.log("=== EFFORT 120x36 ===\n" + frame)
  expect(frame).toContain("Extra")
  expect(frame).toContain("maximum reasoning, slower")
})

test("selecting a model and pressing enter sends set_config_option", async () => {
  const { fake, t } = await setup()
  await t.mockInput.pressKey("s", { ctrl: true })
  await t.renderOnce()
  // start on the current model, move down to Claude Opus 5.5
  for (let i = 0; i < 5; i++) await t.mockInput.pressArrow("down")
  await t.renderOnce()
  await t.mockInput.pressEnter()
  await t.flush()
  const sent = fake.sent.find(m => m.method === "session/set_config_option")
  expect(sent?.params.configId).toBe("model")
  expect(t.captureCharFrame()).toContain("applied")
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

test("interface toggle flips animations and restores cleanly", async () => {
  const { t } = await setup()
  const before = animations()
  await t.mockInput.pressKey("s", { ctrl: true })
  await t.renderOnce()
  await t.mockInput.pressKey("5")
  await t.renderOnce()
  const frame = t.captureCharFrame()
  console.log("=== INTERFACE 120x36 ===\n" + frame)
  expect(frame).toContain("Animations")
  expect(frame).toContain("Sidebar")
  await t.mockInput.pressEnter()
  expect(animations()).toBe(!before)
  setAnimations(before)
  expect(animations()).toBe(before)
})

test("sidebar shows models at 120 columns but not at 100", async () => {
  const wide = await setup(120, 36)
  await wide.t.renderOnce()
  const wideFrame = wide.t.captureCharFrame()
  console.log("=== SIDEBAR 120x36 ===\n" + wideFrame)
  expect(wideFrame).toContain("MODELS")
  expect(wideFrame).toContain("Claude Opus 5.5")

  const narrow = await setup(100, 30)
  await narrow.t.renderOnce()
  const narrowFrame = narrow.t.captureCharFrame()
  console.log("=== NO SIDEBAR 100x30 ===\n" + narrowFrame)
  expect(narrowFrame).not.toContain("MODELS")
})
