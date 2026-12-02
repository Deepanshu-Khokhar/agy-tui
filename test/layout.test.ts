import { expect, test } from "bun:test"
import { shellLayout } from "../src/ui/layout"

test("home caps a centered composer beside a visible session rail", () => {
  expect(shellLayout(168, 38, false, true)).toEqual({ left: 25, right: 0, inset: 2, content: 139, composer: 78 })
})

test("home fills the full content width when its session rail is hidden", () => {
  expect(shellLayout(168, 38, false, false)).toEqual({ left: 0, right: 0, inset: 2, content: 164, composer: 164 })
  expect(shellLayout(168, 38, false, false, true)).toEqual({ left: 0, right: 0, inset: 2, content: 164, composer: 164 })
})

test("wide home keeps the composer at 78 with a rail and stretches it without one", () => {
  expect(shellLayout(200, 40, false, true)).toEqual({ left: 27, right: 0, inset: 2, content: 169, composer: 78 })
  expect(shellLayout(200, 40, false, false).composer).toBe(196)
})

test("conversation gives the composer exactly the width left by the visible rails", () => {
  for (const columns of [80, 99, 100, 119, 120, 168]) {
    const layout = shellLayout(columns, 36, true, true)
    expect(layout.left > 0).toBe(columns >= 100)
    expect(layout.right > 0).toBe(columns >= 120)
    expect(layout.left + layout.composer + layout.right + layout.inset * 2).toBe(columns)
  }
})

test("the four panel combinations reserve columns only for the visible panels in a conversation", () => {
  // 168 columns, 36 rows: left = 25, right = 38, inset = 2.
  expect(shellLayout(168, 36, true, true, true)).toEqual({ left: 25, right: 38, inset: 2, content: 101, composer: 101 })
  expect(shellLayout(168, 36, true, true, false)).toEqual({ left: 25, right: 0, inset: 2, content: 139, composer: 139 })
  expect(shellLayout(168, 36, true, false, true)).toEqual({ left: 0, right: 38, inset: 2, content: 126, composer: 126 })
  expect(shellLayout(168, 36, true, false, false)).toEqual({ left: 0, right: 0, inset: 2, content: 164, composer: 164 })
})

test("the context panel defaults to the session rail setting", () => {
  expect(shellLayout(168, 36, true, true)).toEqual(shellLayout(168, 36, true, true, true))
  expect(shellLayout(168, 36, true, false)).toEqual(shellLayout(168, 36, true, false, false))
})

test("the context panel never reserves space on home", () => {
  expect(shellLayout(168, 36, false, false, true).right).toBe(0)
  expect(shellLayout(168, 36, false, true, true)).toEqual(shellLayout(168, 36, false, true, false))
})

test("breakpoints: session rail from 100 columns, context panel from 120 columns in a conversation", () => {
  expect(shellLayout(99, 36, true, true, true).left).toBe(0)
  expect(shellLayout(100, 36, true, true, true).left).toBe(20)
  expect(shellLayout(119, 36, true, true, true).right).toBe(0)
  expect(shellLayout(120, 36, true, true, true).right).toBe(27)
})

test("breakpoints: home composer width follows the rail breakpoint", () => {
  expect(shellLayout(99, 36, false, true)).toEqual({ left: 0, right: 0, inset: 2, content: 95, composer: 95 })
  expect(shellLayout(100, 36, false, true)).toEqual({ left: 20, right: 0, inset: 2, content: 76, composer: 76 })
  expect(shellLayout(120, 36, false, true).composer).toBe(78)
})

test("breakpoints: inset shrinks for narrow terminals", () => {
  expect(shellLayout(23, 36, true, true)).toEqual({ left: 0, right: 0, inset: 0, content: 23, composer: 23 })
  expect(shellLayout(24, 36, true, true)).toEqual({ left: 0, right: 0, inset: 1, content: 22, composer: 22 })
  expect(shellLayout(60, 36, false, false).inset).toBe(2)
})

test("short terminals (under 16 rows) and disabled panels give the space back to the conversation", () => {
  const full = { left: 0, right: 0, inset: 2, content: 164, composer: 164 }
  expect(shellLayout(168, 15, true, true, true)).toEqual(full)
  expect(shellLayout(168, 12, true, true)).toEqual(full)
  expect(shellLayout(168, 36, true, false)).toEqual(full)
})

test("layouts keep a stable shape with no negative sizes for any panel state", () => {
  for (let columns = 1; columns <= 200; columns += 7) {
    for (const rows of [10, 16, 40]) {
      for (const inSession of [false, true]) {
        for (const sessions of [false, true]) {
          for (const context of [false, true]) {
            const layout = shellLayout(columns, rows, inSession, sessions, context)
            expect(Object.keys(layout).sort()).toEqual(["composer", "content", "inset", "left", "right"])
            for (const value of Object.values(layout)) expect(value).toBeGreaterThanOrEqual(0)
            expect(layout.content).toBeGreaterThanOrEqual(1)
            expect(layout.composer).toBeGreaterThanOrEqual(1)
            expect(layout.composer).toBeLessThanOrEqual(layout.content)
          }
        }
      }
    }
  }
})
