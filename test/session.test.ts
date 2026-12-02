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
