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

test("wide home centers the composer in the main column and only has the sessions rail", async () => {
  const { t } = await setup(120, 36)
  const frame = t.captureCharFrame()
  const lines = frame.split("\n")
  const promptRow = lines.findIndex(line => line.includes("Ask anything"))
  expect(promptRow).toBeGreaterThanOrEqual(14)
  expect(promptRow).toBeLessThanOrEqual(23)
  expect(lines[promptRow].indexOf("Ask anything")).toBeGreaterThan(28)
  expect(frame).toContain("Gemini 4 Neon")
  expect(frame).toContain("+ New session")
  expect(frame).toContain("shift+tab agents")
  expect(frame).toContain("ctrl+p commands")
  expect(frame).toContain("Default")
  expect(frame).not.toContain("Context")
  expect(frame).not.toContain("Claude Opus 5.5")
})

test("80x24 home leaves room for the prompt rather than showing either rail", async () => {
  const { t } = await setup(80, 24)
  const frame = t.captureCharFrame()
  expect(frame).toContain("Ask anything")
  expect(frame).toContain("Gemini 4 Neon")
  expect(frame).not.toContain("+ New session")
  expect(frame).not.toContain("Context")
})

test("boot screen renders its message", async () => {
  const t = await testRender(() => <BootScreen message="Connecting to agy acp…" />, { width: 120, height: 36 })
  cleanups.push(() => t.dispose())
  await t.renderOnce()
  const frame = t.captureCharFrame()
  expect(frame).toContain("Connecting to agy acp…")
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
  for (const [width, height] of [[40, 12], [80, 24], [100, 30], [120, 32], [120, 36], [168, 38]] as const) {
    const { t } = await setup(width, height)
    const frame = t.captureCharFrame()
    expect(frame).toContain("Ask anything")
    expect(frame).toContain("ctrl+p commands")
  }
})
