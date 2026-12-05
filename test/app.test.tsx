import { afterEach, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createSession } from "../src/state/session"
import { App } from "../src/ui/App"
import { resetPrefs } from "../src/ui/prefs"
import { fakeAgent } from "./fake-agent"

const cleanups: (() => void)[] = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
  resetPrefs()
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

/** The native renderer briefly refuses a buffer lease while a frame is being output. */
async function captureFrame(t: Awaited<ReturnType<typeof setup>>["t"]): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      return t.captureCharFrame()
    } catch (error) {
      const busy = error instanceof Error && error.message.includes("OutputBusy")
      if (!busy || attempt >= 100) throw error
      await Bun.sleep(5)
    }
  }
}

async function clickText(t: Awaited<ReturnType<typeof setup>>["t"], text: string) {
  await t.waitFor(() => {
    try {
      return t.captureCharFrame().includes(text)
    } catch (error) {
      if (error instanceof Error && error.message.includes("OutputBusy")) return false
      throw error
    }
  })
  const rows = (await captureFrame(t)).split("\n")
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

  for (const key of ["r", "f"]) await t.mockInput.pressKey(key, { ctrl: true })
  await t.renderOnce()
  expect(t.captureCharFrame()).toContain("Permission required")
  expect(t.captureCharFrame()).not.toMatch(/Prompt history|Workspace files/)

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
  await t.mockInput.pressKey("r", { ctrl: true })
  await t.renderOnce()
  expect(t.captureCharFrame()).toContain("No prompts in this conversation yet")
  expect(t.captureCharFrame()).not.toContain("A previous request")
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

test("hiding either panel gives its actual columns to the editor and rendered reply, without losing the draft", async () => {
  const { session, t } = await setup()
  t.resize(168, 38)
  session.addUser("Review this text")
  session.applyUpdate({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "reply ".repeat(70) } })
  await t.mockInput.typeText("unfinished draft")
  await t.renderOnce()
  const editor = t.renderer.currentFocusedRenderable!
  const read = () => {
    const line = t.captureCharFrame().split("\n").find(line => line.includes("reply reply"))!
    return { width: editor.width, x: editor.x, textWidth: line.trim().split(/\s{2,}/).find(part => part.includes("reply reply"))!.length }
  }
  const hide = async (label: "Sessions" | "Context") => {
    const rows = t.captureCharFrame().split("\n")
    const row = rows.findIndex(line => line.includes(label) && line.includes("hide", line.indexOf(label)))
    await t.mockMouse.click(rows[row].indexOf("hide", rows[row].indexOf(label)) + 1, row)
    await t.renderOnce()
  }
  const both = read()
  await hide("Sessions")
  const rightOnly = read()
  expect(rightOnly.width - both.width).toBe(25)
  expect(rightOnly.x).toBe(both.x - 25)
  expect(rightOnly.textWidth - both.textWidth).toBeGreaterThanOrEqual(18)
  await hide("Context")
  const full = read()
  expect(full.width - rightOnly.width).toBe(38)
  expect(full.width).toBeGreaterThanOrEqual(158)
  expect(full.textWidth).toBeGreaterThanOrEqual(150)
  expect(t.captureCharFrame()).toContain("unfinished draft")
  await clickText(t, "+ sessions")
  await t.renderOnce()
  expect(read().width).toBe(full.width - 25)
  await clickText(t, "+ context")
  await t.renderOnce()
  expect(read()).toEqual(both)
  expect(t.renderer.currentFocusedRenderable).toBe(editor)
})

test("Ctrl+B takes the home composer out of its centered width cap and restores it", async () => {
  const { t } = await setup()
  t.resize(168, 38)
  await t.renderOnce()
  const editor = t.renderer.currentFocusedRenderable!
  const before = editor.width
  expect(before).toBeLessThan(80)
  await t.mockInput.typeText("draft")
  await t.mockInput.pressKey("b", { ctrl: true })
  await t.renderOnce()
  expect(editor.width).toBeGreaterThanOrEqual(158)
  expect(editor.x).toBeLessThan(7)
  expect(t.captureCharFrame()).not.toContain("+ New session")
  expect(t.captureCharFrame()).toContain("+ sessions")
  await t.mockInput.pressKey("b", { ctrl: true })
  await t.renderOnce()
  expect(editor.width).toBe(before)
  expect(t.captureCharFrame()).toContain("draft")
  expect(t.captureCharFrame()).toContain("+ New session")
})

test("Ctrl+R restores a whole prior prompt, including a resumed multiline prompt, without sending", async () => {
  const { fake, session, t } = await setup()
  await session.actions.load("saved-session")
  session.addUser("check dependencies\nthen run tests")
  await t.mockInput.typeText("existing draft")
  await t.mockInput.pressKey("r", { ctrl: true })
  await t.renderOnce()
  expect(t.captureCharFrame()).toContain("Prompt history")
  await t.mockInput.pressEscape()
  await t.renderOnce()
  expect(t.captureCharFrame()).toContain("existing draft")
  await t.mockInput.pressKey("r", { ctrl: true })
  await t.mockInput.typeText("then run")
  await t.renderOnce()
  expect(t.captureCharFrame()).not.toContain("▸ A previous request")
  await t.mockInput.pressEnter()
  await t.renderOnce()
  expect(t.captureCharFrame()).not.toContain("Prompt history")
  expect(fake.sent.some(m => m.method === "session/prompt")).toBe(false)
  await t.mockInput.pressEnter()
  expect(fake.sent.find(m => m.method === "session/prompt")?.params.prompt)
    .toEqual([{ type: "text", text: "check dependencies\nthen run tests" }])
})

test("Ctrl+F inserts a quoted relative path at the cursor, not a file attachment", async () => {
  const { fake, session, t } = await setup({ isolatedHome: true })
  writeFileSync(join(session.state.cwd, "design notes.md"), "private file contents")
  await t.mockInput.typeText("review later")
  for (let i = 0; i < 5; i++) await t.mockInput.pressArrow("left")
  await t.mockInput.pressKey("f", { ctrl: true })
  // The renderer can be idle while the filesystem scan is still running.
  for (let i = 0; i < 150 && !t.captureCharFrame().includes("design notes.md"); i++) {
    await Bun.sleep(5)
    await t.renderOnce()
  }
  expect(t.captureCharFrame()).toContain("Workspace files")
  expect(t.captureCharFrame()).toContain("design notes.md")
  await t.mockInput.pressEnter()
  await t.renderOnce()
  expect(t.captureCharFrame()).toContain('review "design notes.md" later')
  expect(fake.sent.some(m => m.method === "session/prompt")).toBe(false)
  await t.mockInput.pressEnter()
  expect(fake.sent.find(m => m.method === "session/prompt")?.params.prompt)
    .toEqual([{ type: "text", text: 'review "design notes.md" later' }])
})

test("choosing a history entry by mouse leaves the original draft one undo away", async () => {
  const { fake, session, t } = await setup()
  session.addUser("earlier prompt")
  await t.mockInput.typeText("unfinished draft")
  await t.mockInput.pressKey("r", { ctrl: true })
  await clickText(t, "▸ earlier prompt")
  await t.renderOnce()
  expect(t.captureCharFrame()).not.toContain("Prompt history")
  expect(t.captureCharFrame()).not.toContain("unfinished draft")
  await t.mockInput.pressKey("-", { ctrl: true })
  await t.renderOnce()
  expect(t.captureCharFrame()).toContain("unfinished draft")
  expect(fake.sent.some(m => m.method === "session/prompt")).toBe(false)
})

test("repeated Up/Down traverses history and leaves a new multiline draft alone", async () => {
  const { fake, session, t } = await setup()
  for (const value of ["first", "second"]) {
    await t.mockInput.typeText(value)
    await t.mockInput.pressEnter()
    await t.waitFor(() => session.state.status === "ready")
  }
  await t.mockInput.pressArrow("up")
  await t.mockInput.pressArrow("up")
  await t.mockInput.pressArrow("down")
  await t.mockInput.pressArrow("down")
  await t.mockInput.typeText("line 1")
  await t.mockInput.pressEnter({ shift: true })
  await t.mockInput.typeText("line 2")
  await t.mockInput.pressArrow("up")
  await t.mockInput.pressEnter()
  expect(fake.sent.filter(m => m.method === "session/prompt").at(-1)?.params.prompt)
    .toEqual([{ type: "text", text: "line 1\nline 2" }])
})
