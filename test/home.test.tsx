import { afterEach, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { App } from "../src/ui/App"
import { BootScreen } from "../src/ui/Home"
import { createSession } from "../src/state/session"
import { setAnimations } from "../src/ui/prefs"
import { fakeAgent } from "./fake-agent"

const cleanups: (() => void)[] = []
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
  setAnimations(true)
})

async function setup(width: number, height: number) {
  const fake = fakeAgent()
  const session = createSession("/work", fake.transport)
  const t = await testRender(() => <App session={session} />, { width, height })
  cleanups.push(() => {
    t.dispose()
    session.actions.quit()
  })
  await session.actions.start()
  await t.renderOnce()
  return { t, session }
}

test("home at 120x36 shows logo, tagline, model, effort, mode and key hints", async () => {
  const { t } = await setup(120, 36)
  const frame = t.captureCharFrame()
  console.log("=== HOME 120x36 ===\n" + frame + "\n=== END 120x36 ===")
  expect(frame).toContain("antigravity")
  expect(frame).toContain("Gemini 4 Neon")
  expect(frame).toContain("ctrl+s")
  expect(frame).toContain("██████")
  expect(frame).toContain("▰")
  expect(frame).toContain("Default")
})

test("home at 80x24 renders the compact logo and model", async () => {
  const { t } = await setup(80, 24)
  const frame = t.captureCharFrame()
  console.log("=== HOME 80x24 ===\n" + frame + "\n=== END 80x24 ===")
  expect(frame).toContain("▄▀█ █▀▀ █▄█")
  expect(frame).toContain("Gemini 4 Neon")
  expect(frame).toContain("ctrl+s")
})

test("boot screen renders its message", async () => {
  const t = await testRender(() => <BootScreen message="Connecting to agy acp…" />, { width: 120, height: 36 })
  cleanups.push(() => t.dispose())
  await t.renderOnce()
  const frame = t.captureCharFrame()
  console.log("=== BOOT ===\n" + frame + "\n=== END BOOT ===")
  expect(frame).toContain("Connecting to agy acp…")
  expect(frame).toContain("██████")
})

test("animations off renders identical consecutive frames", async () => {
  setAnimations(false)
  const t = await testRender(() => <BootScreen message="Loading…" />, { width: 120, height: 36 })
  cleanups.push(() => t.dispose())
  await t.renderOnce()
  const first = t.captureCharFrame()
  await t.renderOnce()
  const second = t.captureCharFrame()
  expect(second).toBe(first)

  const { t: home } = await setup(120, 36)
  await home.renderOnce()
  const h1 = home.captureCharFrame()
  await home.renderOnce()
  const h2 = home.captureCharFrame()
  expect(h2).toBe(h1)
})

test("home fits without clipping at every common height", async () => {
  for (const [width, height] of [[80, 24], [100, 30], [120, 32], [120, 36]] as const) {
    const { t } = await setup(width, height)
    const frame = t.captureCharFrame()
    // The tagline and the last key hint row both survive: nothing is cut off.
    expect(frame).toContain("antigravity")
    expect(frame).toContain("interrupt")
    expect(frame).toContain("Gemini 4 Neon")
  }
})
