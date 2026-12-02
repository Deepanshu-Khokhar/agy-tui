import { afterEach, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createSession } from "../src/state/session"
import { App } from "../src/ui/App"
import { fakeAgent } from "./fake-agent"

const cleanups: (() => void)[] = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
})

async function setup(options: { isolatedHome?: boolean; noSessionList?: boolean } = {}) {
  const fake = fakeAgent(undefined, { noSessionList: options.noSessionList })
  let cwd = "/work"
  if (options.isolatedHome) {
    const parent = process.env.HOME
    const home = mkdtempSync(join(tmpdir(), "agy-app-test-"))
    cwd = home
    process.env.HOME = home
    cleanups.push(() => {
      if (parent === undefined) delete process.env.HOME
      else process.env.HOME = parent
      rmSync(home, { recursive: true, force: true })
    })
  }
  const session = createSession(cwd, fake.transport)
  const t = await testRender(() => <App session={session} />, { width: 120, height: 36, kittyKeyboard: true })
  cleanups.push(() => {
    t.dispose()
    session.actions.quit()
  })
  await session.actions.start()
  await t.renderOnce()
  return { fake, session, t }
}

async function clickText(t: Awaited<ReturnType<typeof setup>>["t"], text: string) {
  await t.waitFor(() => t.captureCharFrame().includes(text))
  const rows = t.captureCharFrame().split("\n")
  const y = rows.findIndex(row => row.includes(text))
  await t.mockMouse.click(rows[y].indexOf(text) + 1, y)
}

test("startup renders the model and default mode together in the composer", async () => {
  const { t } = await setup()
  const frame = t.captureCharFrame()
  expect(frame).toMatch(/Default[^\n]+Gemini 4 Neon/)
})

test("ctrl+p opens the command palette", async () => {
  const { t } = await setup()
  await t.mockInput.pressKey("p", { ctrl: true })
  await t.renderOnce()
  const frame = t.captureCharFrame()
  expect(frame).toContain("Commands")
  expect(frame).toContain("/model")
})

test("Shift+Tab opens the custom agents browser without changing permission mode", async () => {
  const { fake, session, t } = await setup({ isolatedHome: true })
  const before = session.configValue("mode")
  await t.mockInput.pressTab({ shift: true })
  await t.renderOnce()
  expect(t.captureCharFrame()).toContain("+ Add agent")
  await t.mockInput.pressEscape()
  await t.renderOnce()
  expect(t.captureCharFrame()).toContain("Ask anything")
  expect(session.configValue("mode")).toBe(before)
  expect(fake.sent.some(message => message.method === "session/set_config_option")).toBe(false)
})

test("/add-agent opens the form locally without sending a prompt", async () => {
  const { fake, t } = await setup({ isolatedHome: true })
  await t.mockInput.pasteBracketedText("/add-agent")
  await t.mockInput.pressEnter()
  await t.renderOnce()
  expect(t.captureCharFrame()).toContain("New agent")
  expect(fake.sent.some(message => message.method === "session/prompt")).toBe(false)
})

test("Antigravity's own /agents command still goes to agy", async () => {
  const { fake, t } = await setup()
  await t.mockInput.pasteBracketedText("/agents")
  await t.mockInput.pressEnter()
  await t.waitFor(() => fake.sent.some(message => message.method === "session/prompt"))
  expect(fake.sent.find(message => message.method === "session/prompt")?.params.prompt)
    .toEqual([{ type: "text", text: "/agents" }])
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

test("Shift+Enter adds a newline instead of sending a multi-line draft", async () => {
  const { fake, t } = await setup()
  await t.mockInput.typeText("first line")
  await t.mockInput.pressEnter({ shift: true })
  expect(fake.sent.some(message => message.method === "session/prompt")).toBe(false)
  await t.mockInput.typeText("second line")
  await t.mockInput.pressEnter()
  await t.waitFor(() => fake.sent.some(message => message.method === "session/prompt"))
  expect(fake.sent.find(message => message.method === "session/prompt")?.params.prompt)
    .toEqual([{ type: "text", text: "first line\nsecond line" }])
})

test("Ctrl+L can resume a workspace session, then Ctrl+N returns to a fresh composer", async () => {
  const { fake, session, t } = await setup()
  await t.mockInput.pressKey("l", { ctrl: true })
  await t.waitFor(() => t.captureCharFrame().includes("Filter sessions"))
  expect(t.captureCharFrame()).not.toContain("Unrelated project")
  await t.mockInput.pressEnter()
  await t.waitFor(() => session.state.sessionId === "saved-session")
  await t.renderOnce()
  expect(t.captureCharFrame()).toContain("A previous request")
  expect(t.captureCharFrame()).toContain("A previous reply")
  expect(fake.sent.some(message => message.method === "session/load" && message.params.sessionId === "saved-session")).toBe(true)
  await t.mockInput.typeText("old draft")
  await t.mockInput.pressKey("n", { ctrl: true })
  await t.waitFor(() => session.state.sessionId === "fake-session-2")
  await t.renderOnce()
  expect(t.captureCharFrame()).not.toContain("A previous request")
  expect(t.captureCharFrame()).not.toContain("old draft")
  expect(t.captureCharFrame()).toContain("Ask anything")
})

test("Ctrl+L explains when session history is unavailable", async () => {
  const { fake, t } = await setup({ noSessionList: true })
  await t.mockInput.pressKey("l", { ctrl: true })
  await t.waitFor(() => t.captureCharFrame().includes("does not support listing saved sessions"))
  expect(fake.sent.some(message => message.method === "session/list")).toBe(false)
})

test("clicking the session rail can resume or start a conversation", async () => {
  const { session, t } = await setup()
  await clickText(t, "Saved conversat…")
  await t.waitFor(() => session.state.sessionId === "saved-session")
  await clickText(t, "+ New session")
  await t.waitFor(() => session.state.sessionId === "fake-session-2")
  await t.renderOnce()
  expect(t.captureCharFrame()).toContain("Ask anything")
})
