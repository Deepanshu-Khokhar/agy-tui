// User preferences that outlive a session. Stored in $XDG_CONFIG_HOME/agy-tui/prefs.json
// (or ~/.config/agy-tui/prefs.json). A missing or broken file means defaults.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { batch, createSignal } from "solid-js"

export interface Prefs {
  theme?: string
  animations?: boolean
  /** Legacy single switch for both panels. Written alongside the new fields and read only when they are absent. */
  sidebar?: boolean
  sessionPanel?: boolean
  contextPanel?: boolean
  /** Launch through bili by default; false opts out on future launches. */
  billionContext?: boolean
  /** Attach codebase-memory-mcp over ACP by default; false opts out on future launches. */
  codebaseMemory?: boolean
}

const [animations, setAnimationsSignal] = createSignal(true)
const [sessionPanel, setSessionPanelSignal] = createSignal(true)
const [contextPanel, setContextPanelSignal] = createSignal(true)
// Missing is the normal first run. Don't treat a malformed value such as "false" as on.
const prefersBili = (prefs: Prefs) => prefs.billionContext === undefined || prefs.billionContext === true
const [billionContext, setBillionContextSignal] = createSignal(prefersBili({}))
const prefersCodebaseMemory = (prefs: Prefs) => prefs.codebaseMemory === undefined || prefs.codebaseMemory === true
const [codebaseMemory, setCodebaseMemorySignal] = createSignal(prefersCodebaseMemory({}))

/** True while either panel is enabled. Ctrl+B and /sidebar toggle them together. */
export const sidebar = () => sessionPanel() || contextPanel()

export { animations, billionContext, codebaseMemory, contextPanel, sessionPanel }

let file: string | undefined
let stored: Prefs = {}

export function prefsPath(): string {
  const base = process.env.XDG_CONFIG_HOME || join(process.env.HOME ?? ".", ".config")
  return join(base, "agy-tui", "prefs.json")
}

function readPrefs(path: string): Prefs {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"))
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}
  } catch (error) {
    if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT") return {}
    throw error
  }
}

/** Read the preferences file and apply the saved UI and launch defaults. */
export function loadPrefs(path = prefsPath()): Prefs {
  file = path
  try {
    stored = readPrefs(path)
  } catch {
    stored = {}
  }
  if (typeof stored.animations === "boolean") setAnimationsSignal(stored.animations)
  const legacy = typeof stored.sidebar === "boolean" ? stored.sidebar : true
  setSessionPanelSignal(typeof stored.sessionPanel === "boolean" ? stored.sessionPanel : legacy)
  setContextPanelSignal(typeof stored.contextPanel === "boolean" ? stored.contextPanel : legacy)
  setBillionContextSignal(prefersBili(stored))
  setCodebaseMemorySignal(prefersCodebaseMemory(stored))
  return stored
}

/** Merge with the latest saved choices so an older TUI cannot undo another session's opt-out. */
export function savePrefs(change: Prefs): boolean {
  try {
    const next = { ...(file ? readPrefs(file) : stored), ...change }
    if (file) {
      mkdirSync(dirname(file), { recursive: true })
      // Write a sibling and rename it over the file, so a crash mid-write cannot leave
      // broken JSON that loads as defaults and silently drops a saved opt-out.
      const temp = `${file}.${process.pid}.tmp`
      try {
        writeFileSync(temp, JSON.stringify(next, null, 2) + "\n")
        renameSync(temp, file)
      } catch (error) {
        try {
          rmSync(temp, { force: true })
        } catch {} // Report the write failure, not the cleanup.
        throw error
      }
    }
    stored = next
    setBillionContextSignal(prefersBili(next))
    setCodebaseMemorySignal(prefersCodebaseMemory(next))
    return true
  } catch {
    // Preferences are a convenience; a read-only home must not break the UI.
    return false
  }
}

/** Keep the saved launch choice separate from the transport of the running process. */
export function setBillionContext(on: boolean): boolean {
  return savePrefs({ billionContext: on })
}

/** Keep the saved MCP launch choice separate from the servers attached to the running process. */
export function setCodebaseMemory(on: boolean): boolean {
  return savePrefs({ codebaseMemory: on })
}

export function setAnimations(on: boolean): void {
  setAnimationsSignal(on)
  savePrefs({ animations: on })
}

/** Show or hide the session rail alone. The context panel keeps its own setting. */
export function setSessionPanel(on: boolean): void {
  setSessionPanelSignal(on)
  savePanels()
}

/** Show or hide the context panel alone. The session rail keeps its own setting. */
export function setContextPanel(on: boolean): void {
  setContextPanelSignal(on)
  savePanels()
}

/** Set both panels at once. One save writes the new fields and the legacy `sidebar` mirror. */
export function setSidebar(on: boolean): void {
  batch(() => {
    setSessionPanelSignal(on)
    setContextPanelSignal(on)
  })
  savePanels()
}

function savePanels(): void {
  savePrefs({
    sessionPanel: sessionPanel(),
    contextPanel: contextPanel(),
    sidebar: sidebar(),
  })
}

/** Forget the file and return to defaults. For tests, which share one process. */
export function resetPrefs(): void {
  file = undefined
  stored = {}
  setAnimationsSignal(true)
  setSessionPanelSignal(true)
  setContextPanelSignal(true)
  setBillionContextSignal(prefersBili({}))
  setCodebaseMemorySignal(prefersCodebaseMemory({}))
}
