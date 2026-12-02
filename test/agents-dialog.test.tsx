import { afterEach, beforeEach, expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { AgentsDialog } from "../src/ui/dialogs/AgentsDialog"

let root: string
let home: string
let cwd: string
let dispose: (() => Promise<void>) | undefined

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agy-dialog-test-"))
  home = join(root, "home")
  cwd = join(root, "proj")
  await mkdir(cwd, { recursive: true })
})

afterEach(async () => {
  if (dispose) await dispose()
  dispose = undefined
  await rm(root, { recursive: true, force: true })
})

async function render(create = false, width = 100, height = 30) {
  let closed = false
  const t = await testRender(
    () => <AgentsDialog cwd={cwd} home={home} create={create} onClose={() => { closed = true }} />,
    { width, height, kittyKeyboard: true },
  )
  dispose = () => t.dispose()
  await t.renderOnce()
  return {
    t,
    frame: () => t.captureCharFrame(),
    closed: () => closed,
  }
}

// The renderer can be idle while directory I/O is still pending. Give the
// actual filesystem result time to reach the next frame rather than waiting
// only as long as the renderer has scheduled work.
async function waitForText(t: Awaited<ReturnType<typeof render>>["t"], text: string) {
  for (let until = Date.now() + 1500; Date.now() < until;) {
    await t.renderOnce()
    if (t.captureCharFrame().includes(text)) return
    await Bun.sleep(5)
  }
  expect(t.captureCharFrame()).toContain(text)
}

async function seed(id: string, scope: "workspace" | "global" = "workspace") {
  const dir = scope === "workspace"
    ? join(cwd, ".agents", "agents")
    : join(home, ".gemini", "config", "agents")
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, `${id}.md`), [
    "---",
    `name: "${id}"`,
    `description: "Seeded ${id}"`,
    "mainAgent: true",
    "subagent: false",
    "---",
    "",
    "Seeded instructions.",
  ].join("\n"))
}

test("list mode shows seeded agents with scope, role and startup hint", async () => {
  await seed("writer")
  const { t, frame } = await render()
  await waitForText(t, "writer")
  const text = frame()
  expect(text).toContain("Agents")
  expect(text).toContain("writer")
  expect(text).toContain("workspace")
  expect(text).toContain("primary")
  expect(text).toContain("a add")
  expect(text).toContain("agy-tui --agent writer")
})

test("escape closes list mode without side effects", async () => {
  const { t, closed } = await render()
  await t.mockInput.pressEscape()
  expect(closed()).toBe(true)
})

test("create form: keyboard entry, inline validation, save success with path and hint", async () => {
  const { t, frame } = await render(true)
  expect(frame()).toContain("New agent")

  // Field 0 is focused: type the id, then tab to description.
  await t.mockInput.typeText("reviewer")
  await t.mockInput.pressTab()
  await t.mockInput.typeText("Reviews code")
  await t.mockInput.pressTab()
  // Body textarea: multiline Shift+Enter and Backspace must work.
  await t.mockInput.typeText("Read the diff")
  await t.mockInput.pressEnter({ shift: true })
  await t.mockInput.typeText("Report bugs")
  await t.mockInput.pressBackspace()
  await t.renderOnce()
  expect(frame()).toContain("Read the diff")
  expect(frame()).toContain("Report bug")

  // Tab out of the textarea through scope/role/model to Save, then activate.
  for (let i = 0; i < 4; i++) await t.mockInput.pressTab()
  await t.mockInput.pressEnter()
  await waitForText(t, "Saved .agents/agents/reviewer.md")
  const text = frame()
  expect(text).toContain("Saved .agents/agents/reviewer.md")
  expect(text).toContain("agy-tui --agent reviewer")

  const saved = await readFile(join(cwd, ".agents", "agents", "reviewer.md"), "utf8")
  expect(saved).toContain('name: "reviewer"')
  expect(saved).toContain("Read the diff\nReport bug\n")
})

test("visible Add action opens the form and Escape cancels without saving", async () => {
  const { t, frame } = await render()
  const rows = frame().split("\n")
  const y = rows.findIndex(row => row.includes("+ Add agent"))
  expect(y).toBeGreaterThanOrEqual(0)
  await t.mockMouse.click(rows[y].indexOf("+ Add agent") + 1, y)
  await t.renderOnce()
  expect(frame()).toContain("New agent")
  await t.mockInput.typeText("draft-one")
  await t.mockInput.pressEscape()
  await t.renderOnce()
  expect(frame()).toContain("Agents")
  await expect(readFile(join(cwd, ".agents", "agents", "draft-one.md"), "utf8")).rejects.toThrow()
})

test("duplicate id shows an inline error and never overwrites", async () => {
  await seed("taken")
  const { t, frame } = await render(true)
  await t.mockInput.typeText("taken")
  await t.mockInput.pressTab()
  await t.mockInput.typeText("Another description")
  await t.mockInput.pressTab()
  await t.mockInput.typeText("Different instructions")
  for (let i = 0; i < 4; i++) await t.mockInput.pressTab()
  await t.mockInput.pressEnter()
  await waitForText(t, "already exists")
  expect(frame()).toContain("New agent")
  expect(frame()).toContain("Another description")
  const original = await readFile(join(cwd, ".agents", "agents", "taken.md"), "utf8")
  expect(original).toContain("Seeded instructions")
})

test("a global subagent save shows a delegation hint, not a primary launch command", async () => {
  const { t, frame } = await render(true, 52, 16)
  await t.mockInput.typeText("scout")
  await t.mockInput.pressTab()
  await t.mockInput.typeText("Summarizes a module")
  await t.mockInput.pressTab()
  await t.mockInput.typeText("Report the main interfaces.")
  await t.mockInput.pressTab()
  await t.mockInput.pressArrow("right")
  await t.mockInput.pressTab()
  await t.mockInput.pressArrow("left")
  await t.mockInput.pressKey("s", { ctrl: true })
  await waitForText(t, "Saved ~/.gemini/config/agents/scout.md")
  expect(frame()).toContain("Available for delegation by Antigravity")
  expect(frame()).not.toContain("--agent scout")
  const saved = await readFile(join(home, ".gemini", "config", "agents", "scout.md"), "utf8")
  expect(saved).toContain("mainAgent: false\nsubagent: true")
})

test("scope, role and model toggles cycle with left/right", async () => {
  const { t, frame } = await render(true)
  // From id -> description -> body -> scope (3 tabs)
  for (let i = 0; i < 3; i++) await t.mockInput.pressTab()
  await t.mockInput.pressArrow("right")
  await t.renderOnce()
  expect(frame()).toContain("[global]")
  await t.mockInput.pressTab()
  await t.mockInput.pressArrow("left")
  await t.renderOnce()
  expect(frame()).toContain("[subagent]")
  await t.mockInput.pressTab()
  await t.mockInput.pressArrow("right")
  await t.renderOnce()
  expect(frame()).toContain("[flash]")
})

test("panel clamps to small terminal bounds", async () => {
  const { frame } = await render(false, 44, 16)
  const lines = frame().split("\n")
  // The test renderer appends one trailing newline after the terminal rows.
  expect(lines.length).toBeLessThanOrEqual(17)
  for (const line of lines) expect(line.length).toBeLessThanOrEqual(44)
  expect(frame()).toContain("Agents")
})
