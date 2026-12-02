import { expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { createSession } from "../src/state/session"
import { Transcript } from "../src/ui/transcript"
import { unifiedDiff } from "../src/ui/transcript/diff"
import { cleanCommandOutput, relativePath, thoughtPreview } from "../src/ui/transcript/format"
import { fakeAgent } from "./fake-agent"

test("transcript renders the recorded edit-and-shell turn", async () => {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  await s.actions.send("edit a.txt")

  const t = await testRender(() => <Transcript session={s} />, { width: 100, height: 40 })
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