import { expect, test } from "bun:test"
import { createSession } from "../src/state/session"
import { fakeAgent } from "./fake-agent"

test("prompt turn fills the transcript from recorded agy traffic", async () => {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  expect(s.state.sessionId).toBe("fake-session")
  expect(s.state.config.map(c => c.id)).toEqual(["model", "thought_level", "mode"])

  await s.actions.send("edit a.txt")
  expect(s.state.status).toBe("ready")
  expect(s.state.title).toBe("Edit File And Count Lines")

  const kinds = s.state.items.map(i => i.kind)
  expect(kinds[0]).toBe("user")
  expect(kinds).toContain("assistant")
  const tools = s.state.items.filter(i => i.kind === "tool")
  expect(tools.length).toBe(2) // tool_call + tool_call_update merge into one item each
  const edit = tools[0]!
  if (edit.kind !== "tool") throw new Error()
  expect(edit.tool.status).toBe("completed")
  expect(edit.tool.content?.[0]).toMatchObject({ type: "diff", newText: "line one\nline 2\n" })
})

test("setConfig sends set_config_option and stores the result", async () => {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  await s.actions.setConfig("thought_level", "xhigh")
  expect(s.configValue("thought_level")).toBe("xhigh")
  expect(fake.sent.at(-1)).toMatchObject({ method: "session/set_config_option", params: { configId: "thought_level", value: "xhigh" } })
})

test("permission request waits for the user and returns the chosen option", async () => {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  const answer = fake.requestPermission({
    sessionId: "fake-session",
    toolCall: { toolCallId: "t1", title: "rm -rf build", kind: "execute" },
    options: [
      { optionId: "allow", name: "Allow once", kind: "allow_once" },
      { optionId: "deny", name: "Deny", kind: "reject_once" },
    ],
  })
  await Bun.sleep(5)
  expect(s.state.permission?.request.toolCall.title).toBe("rm -rf build")
  s.actions.answerPermission("deny")
  expect(await answer).toEqual({ outcome: { outcome: "selected", optionId: "deny" } })
  expect(s.state.permission).toBeNull()
})

test("session list is scoped to the working directory", async () => {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  expect((await s.actions.listSessions()).map(summary => summary.sessionId)).toEqual(["saved-session"])
  expect(fake.sent.at(-1)).toMatchObject({ method: "session/list", params: { cwd: "/work" } })
})

test("no session list request is sent without the advertised capability", async () => {
  const fake = fakeAgent(undefined, { noSessionList: true })
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  await expect(s.actions.listSessions()).rejects.toThrow("does not support listing saved sessions")
  expect(fake.sent.some(message => message.method === "session/list")).toBe(false)
})

test("saved history is committed after a successful load and cleared for a new session", async () => {
  const s = createSession("/work", fakeAgent().transport)
  await s.actions.start()
  s.addUser("Keep until we finish switching")
  const loading = s.actions.load("saved-session")
  expect(s.state.status).toBe("switching")
  expect(s.state.sessionId).toBe("fake-session")
  expect(s.state.items[0]).toMatchObject({ text: "Keep until we finish switching" })
  expect(await loading).toBe(true)
  expect(s.state.sessionId).toBe("saved-session")
  expect(s.state.title).toBe("Saved conversation")
  expect(s.state.items.map(item => item.kind === "user" || item.kind === "assistant" ? item.text : item.kind))
    .toEqual(["A previous request", "A previous reply"])
  expect(s.state.context).toEqual({ used: 12_345, size: 100_000 })
  expect(await s.actions.newSession()).toBe(true)
  expect(s.state.items.length).toBe(0)
  expect(s.state.context).toEqual({ used: 0, size: 0 })
  expect(s.state.title).toBe("New session")
})

test("failed load (even after replay) and failed new session keep the current conversation", async () => {
  const s = createSession("/work", fakeAgent(undefined, { failNewAfterStart: true }).transport)
  await s.actions.start()
  s.addUser("Keep this conversation")
  expect(await s.actions.load("partially-replayed")).toBe(false)
  expect(await s.actions.newSession()).toBe(false)
  expect(s.state.sessionId).toBe("fake-session")
  expect(s.state.status).toBe("ready")
  expect(s.state.items.map(({ id, ...item }) => item)).toEqual([
    { kind: "user", text: "Keep this conversation" },
    { kind: "notice", tone: "error", text: "Could not resume session: test load failure after replay" },
    { kind: "notice", tone: "error", text: "Could not start a new session: test new-session failure" },
  ])
})

test("session switches and duplicate sends are blocked while a reply is running", async () => {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  const run = s.actions.send("first")
  const load = s.actions.load("saved-session")
  const create = s.actions.newSession()
  await s.actions.send("second")
  expect(await load).toBe(false)
  expect(await create).toBe(false)
  await run
  expect(fake.sent.filter(message => message.method === "session/prompt").length).toBe(1)
  expect(s.state.sessionId).toBe("fake-session")
})

test("a permission request for a different session cannot affect the visible session", async () => {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  const answer = await fake.requestPermission({ sessionId: "different-session", toolCall: { toolCallId: "t9" }, options: [] })
  expect(answer).toEqual({ outcome: { outcome: "cancelled" } })
  expect(s.state.permission).toBeNull()
})
