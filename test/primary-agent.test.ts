import { expect, test } from "bun:test"
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DEFAULT_AGENT, DefaultAgentError, installTitanLead, parseAgentIds, verifyDefaultAgent } from "../src/primary-agent"

const listing = (stdout: string, exitCode = 0, stderr = "") => () => ({ stdout, stderr, exitCode })

async function sandbox(fn: (opts: { cwd: string; home: string }) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "agy-primary-test-"))
  try {
    const cwd = join(root, "project")
    const home = join(root, "home")
    await mkdir(cwd, { recursive: true })
    await mkdir(home, { recursive: true })
    await fn({ cwd, home })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

const globalFlat = (home: string) => join(home, ".gemini", "config", "agents", `${DEFAULT_AGENT}.md`)
const globalDir = (home: string) => join(home, ".gemini", "config", "agents", DEFAULT_AGENT, "agent.md")
const workspaceFlat = (cwd: string) => join(cwd, ".agents", "agents", `${DEFAULT_AGENT}.md`)

async function writeDefinition(file: string, mainAgent = true, subagent = false) {
  await mkdir(join(file, ".."), { recursive: true })
  await writeFile(file, [
    "---",
    `name: "${DEFAULT_AGENT}"`,
    'description: "Engineering lead"',
    `mainAgent: ${mainAgent}`,
    `subagent: ${subagent}`,
    "---",
    "",
    "Body",
    "",
  ].join("\n"))
}

test("parseAgentIds accepts whole id lines only, with optional SGR wrapping", () => {
  expect(parseAgentIds("titan-lead\nreviewer\n")).toEqual(["titan-lead", "reviewer"])
  expect(parseAgentIds("\u001b[32mtitan-lead\u001b[0m\r\n")).toEqual(["titan-lead"])
})

test("parseAgentIds never treats prose that mentions an id as a listing", () => {
  expect(parseAgentIds("missing agent: titan-lead")).toEqual([])
  expect(parseAgentIds("titan-lead is not installed")).toEqual([])
  expect(parseAgentIds("error: titan-lead not found\n")).toEqual([])
})

test("verifyDefaultAgent passes only when the default id is a whole listed line", () => {
  expect(() => verifyDefaultAgent(listing("titan-lead\n"))).not.toThrow()
  expect(() => verifyDefaultAgent(listing("missing agent: titan-lead\n"))).toThrow(DefaultAgentError)
  expect(() => verifyDefaultAgent(listing("reviewer\n"))).toThrow(/not listed/)
})

test("verifyDefaultAgent reports failed listings with install and bypass guidance", () => {
  expect(() => verifyDefaultAgent(listing("", 1, "not logged in"))).toThrow(/failed \(not logged in\)/)
  expect(() => verifyDefaultAgent(listing("", 1, "not logged in"))).toThrow(/--install-titan-lead/)
  expect(() => verifyDefaultAgent(listing("", 1, "not logged in"))).toThrow(/--native-agent/)
})

test("installTitanLead writes a global primary once and is idempotent", async () => {
  await sandbox(async opts => {
    expect(await installTitanLead(opts)).toContain("Installed titan-lead as a global primary agent")
    const before = await readFile(globalFlat(opts.home), "utf8")
    expect(before).toContain('name: "titan-lead"')
    expect(before).toContain("mainAgent: true")
    expect(before).not.toContain("model:")
    expect(await installTitanLead(opts)).toContain("already installed")
    expect(await readFile(globalFlat(opts.home), "utf8")).toBe(before)
  })
})

test("installTitanLead keeps a valid user definition when the workspace copy is malformed", async () => {
  await sandbox(async opts => {
    await writeDefinition(globalFlat(opts.home))
    await mkdir(join(opts.cwd, ".agents", "agents"), { recursive: true })
    await writeFile(workspaceFlat(opts.cwd), "broken")
    expect(await installTitanLead(opts)).toContain("already installed")
    expect(await readFile(workspaceFlat(opts.cwd), "utf8")).toBe("broken")
  })
})

test("a user's native primary can live under another filename or in a directory", async () => {
  for (const location of ["custom-name.md", "titan-lead/agent.md"]) {
    await sandbox(async opts => {
      const file = join(opts.home, ".gemini", "config", "agents", location)
      await writeDefinition(file)
      const before = await readFile(file, "utf8")
      expect(await installTitanLead(opts)).toContain("already installed")
      expect(await readFile(file, "utf8")).toBe(before)
      await expect(readFile(globalFlat(opts.home), "utf8")).rejects.toThrow()
    })
  }
})

test("installTitanLead leaves malformed and occupied global paths untouched", async () => {
  await sandbox(async opts => {
    await mkdir(join(globalFlat(opts.home), ".."), { recursive: true })
    await writeFile(globalFlat(opts.home), "not a definition")
    await expect(installTitanLead(opts)).rejects.toThrow(/malformed.*left untouched/)
    expect(await readFile(globalFlat(opts.home), "utf8")).toBe("not a definition")
  })

  await sandbox(async opts => {
    const link = globalFlat(opts.home)
    await mkdir(join(link, ".."), { recursive: true })
    const outside = join(opts.home, "outside.md")
    await writeDefinition(outside)
    await symlink(outside, link)
    await expect(installTitanLead(opts)).rejects.toThrow(/symlink.*left untouched/)
  })

  await sandbox(async opts => {
    const dir = join(opts.home, ".gemini", "config", "agents", DEFAULT_AGENT)
    await mkdir(join(dir, ".."), { recursive: true })
    await writeFile(dir, "occupied")
    await expect(installTitanLead(opts)).rejects.toThrow(/not a directory.*left untouched/)
    expect(await readFile(dir, "utf8")).toBe("occupied")
  })
})

test("installTitanLead refuses non-primary global definitions and leaves them intact", async () => {
  await sandbox(async opts => {
    await writeDefinition(globalFlat(opts.home), false, true)
    await expect(installTitanLead(opts)).rejects.toThrow(/not a primary agent.*left untouched/)
    expect(await readFile(globalFlat(opts.home), "utf8")).toContain("mainAgent: false")
  })
})

test("installTitanLead does not read an oversized directory-form agent.md", async () => {
  await sandbox(async opts => {
    const file = globalDir(opts.home)
    await mkdir(join(file, ".."), { recursive: true })
    await writeFile(file, "x".repeat(64 * 1024 + 1))
    await expect(installTitanLead(opts)).rejects.toThrow(/too large.*left untouched/)
    expect((await readFile(file, "utf8")).length).toBe(64 * 1024 + 1)
  })
})

test("installTitanLead reports a workspace-only definition instead of claiming success", async () => {
  await sandbox(async opts => {
    await writeDefinition(workspaceFlat(opts.cwd))
    await expect(installTitanLead(opts)).rejects.toThrow(/Only a workspace.*No global agent was installed/)
    await expect(readFile(globalFlat(opts.home), "utf8")).rejects.toThrow()
  })
})
