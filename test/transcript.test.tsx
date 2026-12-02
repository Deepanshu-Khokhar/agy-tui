import { afterEach, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { SPINNERS } from "../src/ui/anim"
import { createSession } from "../src/state/session"
import { setAnimations } from "../src/ui/prefs"
import { Transcript } from "../src/ui/transcript"
import { unifiedDiff } from "../src/ui/transcript/diff"
import { cleanCommandOutput, relativePath, thoughtPreview } from "../src/ui/transcript/format"
import { fakeAgent } from "./fake-agent"

const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!()
  setAnimations(true)
})

async function idleSession() {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  cleanups.push(() => s.actions.quit())
  await s.actions.start()
  return s
}

async function renderTranscript(session: Awaited<ReturnType<typeof idleSession>>, width: number, height: number) {
  const t = await testRender(() => <Transcript session={session} />, { width, height })
  cleanups.push(() => t.dispose())
  await t.renderOnce()
  return t
}

test("transcript renders the recorded edit-and-shell turn", async () => {
  const s = await idleSession()
  await s.actions.send("edit a.txt")

  const t = await renderTranscript(s, 100, 40)
  await t.renderOnce()
  const frame = t.captureCharFrame()
  expect(frame).toContain("edit a.txt")
  expect(frame).toContain("a.txt")
  expect(frame).toContain("line 2")
  expect(frame).toContain("wc -l a.txt")
  expect(frame).toContain("2 a.txt")
  expect(frame).toContain("Replaced")
  expect(frame).toContain("661 out")
  expect(frame).toContain("56.5% cache hit")
  expect(frame).toContain("tok/s avg")
})

test("unifiedDiff writes a valid replacement hunk", () => {
  expect(unifiedDiff("a.txt", "line one\nline two\n", "line one\nline 2\n")).toBe(
    [
      "--- a/a.txt",
      "+++ b/a.txt",
      "@@ -1,2 +1,2 @@",
      " line one",
      "-line two",
      "+line 2",
    ].join("\n"),
  )
})

test("each reply keeps its own measured footer, even at 40 columns; unknown cache is not zero", async () => {
  const session = await idleSession()
  session.setState("items", [
    { id: "a1", kind: "assistant", text: "One reply." },
    { id: "s1", kind: "turn_stats", stats: { durationMs: 3_200, firstTextMs: 420, outputPerSecond: 30,
      cacheHitPercent: 62.5, usage: { inputTokens: 60, cachedReadTokens: 100, outputTokens: 96, totalTokens: 256 } } },
    { id: "u2", kind: "user", text: "Next question" },
    { id: "a2", kind: "assistant", text: "No usage supplied." },
    { id: "s2", kind: "turn_stats", stats: { durationMs: 1_250, firstTextMs: null, outputPerSecond: null, cacheHitPercent: null } },
  ])
  for (const width of [130, 80, 40]) {
    const t = await renderTranscript(session, width, 30)
    const frame = t.captureCharFrame()
    expect(frame).toMatch(/One reply\.[\s\S]*Turn 3\.2s[\s\S]*first text 420ms[\s\S]*96 out[\s\S]*30 tok\/s avg[\s\S]*62\.5% cache hit[\s\S]*Next question[\s\S]*No usage supplied\.[\s\S]*cache hit n\/a/)
    expect(frame).not.toMatch(/0% cache hit|NaN|Infinity/)
  }
})

test("unifiedDiff handles insertions and deletions at the edges", () => {
  expect(unifiedDiff("new.txt", "", "alpha\nbeta")).toBe(
    ["--- a/new.txt", "+++ b/new.txt", "@@ -0,0 +1,2 @@", "+alpha", "+beta"].join("\n"),
  )
  expect(unifiedDiff("gone.txt", "alpha\nbeta\n", "")).toBe(
    ["--- a/gone.txt", "+++ b/gone.txt", "@@ -1,2 +0,0 @@", "-alpha", "-beta"].join("\n"),
  )
  expect(unifiedDiff("same.txt", "a\nb\n", "a\nb\n")).toBe(
    ["--- a/same.txt", "+++ b/same.txt"].join("\n"),
  )
})

test("unifiedDiff separates distant changes into hunks", () => {
  const old = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join("\n")
  const next = old.replace("line 2", "line two").replace("line 11", "line eleven")
  const diff = unifiedDiff("long.txt", old, next)
  const hunks = diff.split("\n").filter(line => line.startsWith("@@"))
  expect(hunks.length).toBe(2)
  expect(diff).toContain("-line 2")
  expect(diff).toContain("+line two")
  expect(diff).toContain("-line 11")
  expect(diff).toContain("+line eleven")
})

test("format helpers clean agy output and shorten paths", () => {
  const raw =
    "Created At: 2026-12-02T15:17:59+05:30\nCompleted At: 2026-12-02T15:18:00+05:30\nCommand exited with code 0.\n\nCommand output:\n2 a.txt\r\n"
  expect(cleanCommandOutput(raw)).toBe("2 a.txt")
  expect(relativePath("/work/probe2/a.txt", "/work")).toBe("probe2/a.txt")
  expect(relativePath("/elsewhere/a.txt", "/work")).toBe("/elsewhere/a.txt")
  expect(thoughtPreview("a\n  b", 80)).toBe("a b")
  expect(thoughtPreview("x".repeat(100), 10)).toBe("xxxxxxxxxx…")
})

test("a running tool shows a dots-spinner glyph and a completed tool shows ✓", async () => {
  const s = await idleSession()
  s.setState("items", [
    {
      kind: "tool",
      id: "running",
      tool: { toolCallId: "running", kind: "execute", status: "in_progress", title: "sleep 2" },
    },
    {
      kind: "tool",
      id: "done",
      tool: { toolCallId: "done", kind: "execute", status: "completed", title: "wc -l a.txt" },
    },
  ])
  const t = await renderTranscript(s, 100, 24)
  const frame = t.captureCharFrame()
  expect(SPINNERS.dots.some(glyph => frame.includes(glyph))).toBe(true)
  expect(frame).toContain("✓")
  expect(frame).toContain("sleep 2")
  expect(frame).toContain("wc -l a.txt")
})

test("a plan shows progress as 2/5 and a 10-cell bar", async () => {
  const s = await idleSession()
  s.setState("items", [
    {
      kind: "plan",
      id: "p1",
      entries: [
        { content: "Read files", status: "completed" },
        { content: "Write code", status: "completed" },
        { content: "Run tests", status: "in_progress" },
        { content: "Review diff", status: "pending" },
        { content: "Ship it", status: "pending" },
      ],
    },
  ])
  const t = await renderTranscript(s, 100, 24)
  const frame = t.captureCharFrame()
  expect(frame).toContain("Plan")
  expect(frame).toContain("2/5")
  expect(frame).toContain("▰▰▰▰▱▱▱▱▱▱")
  expect(frame).toContain("Read files")
  expect(frame).toContain("Run tests")
})

test("with animations off the stream markers render a clean static frame", async () => {
  setAnimations(false)
  const s = await idleSession()
  s.setState({
    status: "busy",
    items: [
      { kind: "user", id: "u", text: "hi" },
      { kind: "assistant", id: "a", text: "working" },
      {
        kind: "tool",
        id: "t",
        tool: { toolCallId: "t", kind: "read", status: "in_progress", title: "a.txt" },
      },
    ],
  })
  const t = await renderTranscript(s, 100, 20)
  const frame = t.captureCharFrame()
  expect(frame).not.toContain("◆ agy")
  expect(frame).toContain("working")
  expect(frame).toContain("a.txt")
  await t.renderOnce()
  expect(t.captureCharFrame()).toBe(frame)
})

test("transcript preserves the turn at 120x36 and 80x24", async () => {
  const s = await idleSession()
  s.setState("items", [
    { kind: "user", id: "u", text: "edit a.txt" },
    {
      kind: "tool",
      id: "t",
      tool: { toolCallId: "t", kind: "execute", status: "completed", title: "wc -l a.txt", rawOutput: { output: "2 a.txt" } },
    },
    { kind: "assistant", id: "a", text: "Done — replaced the line." },
  ])
  for (const [width, height] of [[120, 36], [80, 24]] as const) {
    const t = await renderTranscript(s, width, height)
    const frame = t.captureCharFrame()
    expect(frame).toContain("edit a.txt")
    expect(frame).toContain("wc -l a.txt")
    expect(frame).toContain("Done — replaced the line.")
  }
})

test("streamed replies and intervening tools stay in order without repeated headers", async () => {
  const session = await idleSession()
  session.addUser("do it")
  session.applyUpdate({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Looking" } })
  session.applyUpdate({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: " now." } })
  session.applyUpdate({ sessionUpdate: "tool_call", toolCallId: "t1", title: "Read notes", kind: "read", status: "completed" })
  session.applyUpdate({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Done." } })
  session.addUser("again")
  session.applyUpdate({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Sure." } })
  const t = await renderTranscript(session, 80, 30)
  expect(t.captureCharFrame()).toMatch(/do it[\s\S]+Looking now\.[\s\S]+Read notes[\s\S]+Done\.[\s\S]+again[\s\S]+Sure\./)
  expect(t.captureCharFrame()).not.toContain("◆ agy")
})

test("a completed thought is collapsed and can be opened and closed", async () => {
  const session = await idleSession()
  session.addUser("hi")
  session.setState("status", "busy")
  session.applyUpdate({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Check the wording." } })
  const t = await renderTranscript(session, 80, 24)
  expect(t.captureCharFrame()).toContain("Thinking…")
  expect(t.captureCharFrame()).toContain("Check the wording.")

  session.applyUpdate({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Hello!" } })
  session.setState("status", "ready")
  await t.renderOnce()
  const lines = t.captureCharFrame().split("\n")
  const y = lines.findIndex(line => line.includes("+ 1 thought"))
  expect(y).toBeGreaterThanOrEqual(0)
  expect(lines.join("\n")).not.toContain("Check the wording.")
  const x = lines[y].indexOf("+ 1 thought")
  await t.mockMouse.click(x + 1, y)
  await t.renderOnce()
  expect(t.captureCharFrame()).toContain("Check the wording.")
  await t.mockMouse.click(x + 1, y)
  await t.renderOnce()
  expect(t.captureCharFrame()).not.toContain("Check the wording.")
})
