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
  const t = await testRender(() => <App session={s} onQuit={() => quits++} />, { width: 100, height: 30, exitOnCtrlC: false })
  await t.renderOnce()
  t.mockInput.pressCtrlC()
  await Bun.sleep(20)
  await t.renderOnce()
  expect(quits).toBe(1)
})

test("ctrl+c twice while busy quits even if the agent never answers", async () => {
  const fake = fakeAgent(undefined, { holdPrompt: true })
  const s = createSession("/work", fake.transport)
  await s.actions.start()
  let quits = 0
  const t = await testRender(() => <App session={s} onQuit={() => quits++} />, { width: 100, height: 30, exitOnCtrlC: false })
  void s.actions.send("hello")
  await t.renderOnce()
  expect(s.state.status).toBe("busy")

  t.mockInput.pressCtrlC()
  await Bun.sleep(20)
  expect(quits).toBe(0)
  expect(s.state.status).toBe("busy")

  t.mockInput.pressCtrlC()
  await Bun.sleep(20)
  expect(quits).toBe(1)

  t.dispose()
  await s.actions.quit()
})
