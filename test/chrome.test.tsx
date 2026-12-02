import { afterEach, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { App } from "../src/ui/App"
import { createSession } from "../src/state/session"
import { fakeAgent } from "./fake-agent"

const cleanups: (() => void)[] = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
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
  return { fake, session, t }
}

test("wide status bar shows mode, model and key hints", async () => {
  const { t } = await setup(120, 30)
  const frame = t.captureCharFrame()
  console.log("--- 120x30 ---\n" + frame)
  expect(frame).toContain("Default")
  expect(frame).toContain("Gemini 4 Neon")
  expect(frame).toContain("ctrl+s")
})

test("narrow status bar still shows mode and model", async () => {
  const { t } = await setup(80, 24)
  const frame = t.captureCharFrame()
  console.log("--- 80x24 ---\n" + frame)
  expect(frame).toContain("Default")
  expect(frame).toContain("Gemini 4 Neon")
})

test("busy prompt shows the interrupt hint", async () => {
  const { session, t } = await setup(120, 36)
  session.setState("status", "busy")
  await t.renderOnce()
  const frame = t.captureCharFrame()
  console.log("--- busy 120x36 ---\n" + frame)
  expect(frame).toContain("esc to interrupt")
})

test("command palette marks the selected row", async () => {
  const { t } = await setup(120, 36)
  await t.mockInput.pressKey("p", { ctrl: true })
  await t.renderOnce()
  const frame = t.captureCharFrame()
  console.log("--- palette 120x36 ---\n" + frame)
  expect(frame).toContain("▸")
})

test("permission dialog shows its options", async () => {
  const { fake, t } = await setup(120, 36)
  fake.requestPermission({
    sessionId: "fake-session",
    toolCall: { toolCallId: "t1", title: "rm -rf build", kind: "execute" },
    options: [
      { optionId: "allow", name: "Allow once", kind: "allow_once" },
      { optionId: "always", name: "Always allow", kind: "allow_always" },
      { optionId: "deny", name: "Deny", kind: "reject_once" },
    ],
  })
  await t.flush()
  await t.renderOnce()
  const frame = t.captureCharFrame()
  console.log("--- permission 120x36 ---\n" + frame)
  expect(frame).toContain("Permission required")
  expect(frame).toContain("[a] Allow once")
  expect(frame).toContain("[A] Always allow")
  expect(frame).toContain("[d] Deny")
})

test("busy timer counts up", async () => {
  const { session, t } = await setup(100, 24)
  session.setState("status", "busy")
  await t.renderOnce()
  expect(t.captureCharFrame()).toMatch(/Working\s+0s/)
  await Bun.sleep(1150)
  await t.renderOnce()
  expect(t.captureCharFrame()).toMatch(/Working\s+1s/)
})

test("status bar keeps the model name when the sidebar takes space", async () => {
  const { session, t } = await setup(120, 30)
  session.setState("context", { used: 61_000, size: 200_000 })
  await t.renderOnce()
  const lines = t.captureCharFrame().split("\n")
  const bar = lines.find(line => line.includes("▐Default▌"))!
  console.log("--- status bar with sidebar ---\n" + bar)
  expect(bar).toContain("Gemini 4 Neon")
})
