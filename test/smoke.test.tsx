import { test, expect } from "bun:test"
import { testRender } from "@opentui/solid"
import { createSignal } from "solid-js"

test("renders a box with text", async () => {
  const [n, setN] = createSignal(1)
  const t = await testRender(() => (
    <box border title="agy" flexDirection="column">
      <text fg="#89b4fa">hello {n()}</text>
    </box>
  ), { width: 30, height: 5 })
  await t.renderOnce()
  setN(2)
  await t.renderOnce()
  const frame = t.captureCharFrame()
  console.log(frame)
  expect(frame).toContain("hello 2")
})
