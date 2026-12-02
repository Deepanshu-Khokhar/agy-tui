import { afterEach, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { App } from "../src/ui/App"
import { createSession } from "../src/state/session"
import { fakeAgent } from "./fake-agent"

const cleanups: (() => void)[] = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
})

async function setup() {
  const fake = fakeAgent()
  const session = createSession("/work", fake.transport)
  const t = await testRender(() => <App session={session} />, { width: 100, height: 30 })
  cleanups.push(() => {
    t.dispose()
    session.actions.quit()
  })
  await session.actions.start()
  await t.renderOnce()
  return { fake, session, t }
}

test("startup renders the model and default mode in the status bar", async () => {
  const { t } = await setup()
  const frame = t.captureCharFrame()
  console.log(frame)
  expect(frame).toContain("Gemini 4 Neon")
  expect(frame).toContain("Default")
})

test("ctrl+p opens the command palette", async () => {
  const { t } = await setup()
  await t.mockInput.pressKey("p", { ctrl: true })
  await t.renderOnce()
  const frame = t.captureCharFrame()
  console.log(frame)
  expect(frame).toContain("Commands")
  expect(frame).toContain("/model")
})

test("permission dialog shows the tool call and reject resolves the request", async () => {
  const { fake, t } = await setup()
  const pending = fake.requestPermission({
    sessionId: "fake-session",
    toolCall: { toolCallId: "t1", title: "rm -rf build", kind: "execute" },
    options: [
      { optionId: "allow", name: "Allow once", kind: "allow_once" },
      { optionId: "deny", name: "Deny", kind: "reject_once" },
    ],
  })
  await t.flush()
  await t.renderOnce()

  const frame = t.captureCharFrame()
  console.log(frame)
  expect(frame).toContain("Permission required")
  expect(frame).toContain("rm -rf build")

  await t.mockInput.pressKey("d")
  const outcome = await pending
  expect(outcome).toEqual({ outcome: { outcome: "selected", optionId: "deny" } })
})

test("typing a prompt and pressing enter sends session/prompt", async () => {
  const { fake, t } = await setup()
  await t.mockInput.typeText("hello")
  await t.mockInput.pressEnter()
  await t.waitFor(() => fake.sent.some(message => message.method === "session/prompt"))

  const prompt = fake.sent.find(message => message.method === "session/prompt")
  expect(prompt?.params.prompt).toEqual([{ type: "text", text: "hello" }])
})