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

test("wide footer keeps only directory and shortcuts, with mode and model above it", async () => {
  const { t } = await setup(120, 30)
  const frame = t.captureCharFrame()
  expect(frame).toMatch(/Default[^\n]+Gemini 4 Neon/)
  const footer = frame.split("\n").find(line => line.includes("ctrl+p commands"))
  expect(footer).toContain("shift+tab agents")
  expect(footer).toContain("/work")
  expect(footer).not.toContain("Gemini 4 Neon")
})

test("narrow composer still shows the current mode and model", async () => {
  const { t } = await setup(80, 24)
  const frame = t.captureCharFrame()
  expect(frame).toContain("Default")
  expect(frame).toContain("Gemini 4 Neon")
})

test("busy prompt shows the interrupt hint", async () => {
  const { session, t } = await setup(120, 36)
  session.setState("status", "busy")
  await t.renderOnce()
  const frame = t.captureCharFrame()
  expect(frame).toContain("esc to interrupt")
})

test("command palette marks the selected row", async () => {
  const { t } = await setup(120, 36)
  await t.mockInput.pressKey("p", { ctrl: true })
  await t.renderOnce()
  const frame = t.captureCharFrame()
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
  expect(frame).toContain("Permission required")
  expect(frame).toContain("[a] Allow once")
  expect(frame).toContain("[A] Always allow")
  expect(frame).toContain("[d] Deny")
})

test("permission dialog arrow keys choose a later option", async () => {
  const { fake, t } = await setup(120, 36)
  const pending = fake.requestPermission({
    sessionId: "fake-session",
    toolCall: { toolCallId: "t1", title: "rm -rf build", kind: "execute" },
    options: [
      { optionId: "allow", name: "Allow once", kind: "allow_once" },
      { optionId: "always", name: "Always allow", kind: "allow_always" },
      { optionId: "deny", name: "Deny", kind: "reject_once" },
      { optionId: "deny-always", name: "Never allow", kind: "reject_always" },
    ],
  })
  await t.flush()
  await t.renderOnce()
  await t.mockInput.pressArrow("down")
  await t.mockInput.pressArrow("down")
  await t.mockInput.pressEnter()
  expect(await pending).toEqual({ outcome: { outcome: "selected", optionId: "deny" } })
})

test("clicking a permission option answers it", async () => {
  const { fake, t } = await setup(120, 36)
  const pending = fake.requestPermission({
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
  const rows = t.captureCharFrame().split("\n")
  const y = rows.findIndex(row => row.includes("Always allow"))
  await t.mockMouse.click(rows[y].indexOf("Always allow") + 1, y)
  expect(await pending).toEqual({ outcome: { outcome: "selected", optionId: "always" } })
})

test("shift+d rejects an always-allow request", async () => {
  const { fake, t } = await setup(120, 36)
  const pending = fake.requestPermission({
    sessionId: "fake-session",
    toolCall: { toolCallId: "t1", title: "rm -rf build", kind: "execute" },
    options: [
      { optionId: "allow", name: "Allow once", kind: "allow_once" },
      { optionId: "deny-always", name: "Never allow", kind: "reject_always" },
    ],
  })
  await t.flush()
  await t.renderOnce()
  await t.mockInput.pressKey("d", { shift: true })
  expect(await pending).toEqual({ outcome: { outcome: "selected", optionId: "deny-always" } })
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

test("conversation composer stays at the bottom with room for mode and model", async () => {
  const { session, t } = await setup(120, 30)
  session.addUser("Hello from the transcript")
  session.setState("context", { used: 61_000, size: 200_000 })
  await t.renderOnce()
  const lines = t.captureCharFrame().split("\n")
  expect(lines.findIndex(line => line.includes("Hello from the transcript"))).toBeLessThan(6)
  expect(lines.findIndex(line => /Default[^\n]+Gemini 4 Neon/.test(line))).toBeGreaterThan(23)
  expect(lines.some(line => line.includes("Context"))).toBe(true)
})
