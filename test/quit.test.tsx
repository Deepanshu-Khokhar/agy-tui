import { expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { App } from "../src/ui/App"
import { createSession } from "../src/state/session"
import { fakeAgent } from "./fake-agent"

test("ctrl+c on empty prompt quits", async () => {
  const fake = fakeAgent()
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  let quits = 0
  const t = await testRender(() => <App session={s} onQuit={() => quits++} />, { width: 100, height: 30 })
  await t.renderOnce()
  t.mockInput.pressCtrlC()
  await Bun.sleep(20)
  await t.renderOnce()
  expect(quits).toBe(1)
})
