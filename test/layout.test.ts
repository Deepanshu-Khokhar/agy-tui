import { expect, test } from "bun:test"
import { shellLayout } from "../src/ui/layout"

test("home caps a centered composer without reserving a right rail", () => {
  expect(shellLayout(168, 38, false, true)).toEqual({ left: 25, right: 0, inset: 2, content: 139, composer: 78 })
})

test("conversation gives the composer exactly the width left by the visible rails", () => {
  for (const columns of [80, 99, 100, 119, 120, 168]) {
    const layout = shellLayout(columns, 36, true, true)
    expect(layout.left > 0).toBe(columns >= 100)
    expect(layout.right > 0).toBe(columns >= 120)
    expect(layout.left + layout.composer + layout.right + layout.inset * 2).toBe(columns)
  }
})

test("short terminals and Ctrl+B's off setting both give the space back to the conversation", () => {
  const full = { left: 0, right: 0, inset: 2, content: 164, composer: 164 }
  expect(shellLayout(168, 12, true, true)).toEqual(full)
  expect(shellLayout(168, 36, true, false)).toEqual(full)
})
