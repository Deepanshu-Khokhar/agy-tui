import { afterEach, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { SPINNERS } from "../src/ui/anim"
import { createSession } from "../src/state/session"
import { setAnimations } from "../src/ui/prefs"
import { Transcript } from "../src/ui/transcript"
import { unifiedDiff } from "../src/ui/transcript/diff"
import { cleanCommandOutput, relativePath, thoughtPreview } from "../src/ui/transcript/format"
import { fakeAgent } from "./fake-agent"

const cleanups: (() => void)[] = []
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
})

async function idleSession() {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  return s
}

test("transcript renders the recorded edit-and-shell turn", async () => {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  await s.actions.send("edit a.txt")

  const t = await testRender(() => <Transcript session={s} />, { width: 100, height: 40 })
  cleanups.push(() => {
    t.dispose()
    s.actions.quit()
  })
  try {
    await t.renderOnce()
    await t.renderOnce()
    const frame = t.captureCharFrame()
    console.log(frame)
    expect(frame).toContain("edit a.txt")
    expect(frame).toContain("a.txt")
    expect(frame).toContain("line 2")
    expect(frame).toContain("wc -l a.txt")
    expect(frame).toContain("2 a.txt")
    expect(frame).toContain("Replaced")
  } finally {
    t.dispose()
  }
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
  const t = await testRender(() => <Transcript session={s} />, { width: 100, height: 24 })
  await t.renderOnce()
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
  const t = await testRender(() => <Transcript session={s} />, { width: 100, height: 24 })
  await t.renderOnce()
  const frame = t.captureCharFrame()
  expect(frame).toContain("Plan")
  expect(frame).toContain("2/5")
  expect(frame).toContain("▰▰▰▰▱▱▱▱▱▱")
  expect(frame).toContain("Read files")
  expect(frame).toContain("Run tests")
})

test("with animations off the stream markers render a clean static frame", async () => {
  setAnimations(false)
  try {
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
    const t = await testRender(() => <Transcript session={s} />, { width: 100, height: 20 })
    await t.renderOnce()
    const frame = t.captureCharFrame()
    expect(frame).toContain("◆ agy")
    expect(frame).toContain("working")
    expect(frame).toContain("a.txt")
  } finally {
    setAnimations(true)
  }
})

test("transcript captures frames at 120x36 and 80x24", async () => {
  const s = await idleSession()
  await s.actions.send("edit a.txt")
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
    const t = await testRender(() => <Transcript session={s} />, { width, height })
    await t.renderOnce()
    await t.renderOnce()
    console.log(`--- ${width}x${height} ---\n${t.captureCharFrame()}`)
    t.dispose()
  }
})
test("agy header appears once per reply even with tools between text blocks", async () => {
  const { createAppStore } = await import("../src/state/store")
  const { testRender } = await import("@opentui/solid")
  const { Transcript } = await import("../src/ui/transcript")
  const store = createAppStore("/work")
  store.addUser("do it")
  store.applyUpdate({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Looking." } })
  store.applyUpdate({ sessionUpdate: "tool_call", toolCallId: "t1", title: "ls", kind: "execute", status: "completed" })
  store.applyUpdate({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Done." } })
  store.addUser("again")
  store.applyUpdate({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Sure." } })
  const session = { state: store.state } as any
  const t = await testRender(() => <Transcript session={session} />, { width: 80, height: 30 })
  await t.renderOnce()
  const frame = t.captureCharFrame()
  t.renderer.destroy()
  expect(frame.match(/◆ agy/g)?.length).toBe(2)
})
