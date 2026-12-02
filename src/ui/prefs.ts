// User interface preferences that outlive a session: theme, animations and the
// sidebar. Stored as JSON in $XDG_CONFIG_HOME/agy-tui/prefs.json (or
// ~/.config/agy-tui/prefs.json). A missing or broken file means defaults.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { createSignal } from "solid-js"

export interface Prefs {
  theme?: string
  animations?: boolean
  sidebar?: boolean
}

const [animations, setAnimationsSignal] = createSignal(true)
const [sidebar, setSidebarSignal] = createSignal(true)

/** True when motion is on. Every animated component reads this through `useFrame`. */
export { animations, sidebar }

let file: string | undefined
let stored: Prefs = {}

export function prefsPath(): string {
  const base = process.env.XDG_CONFIG_HOME || join(process.env.HOME ?? ".", ".config")
  return join(base, "agy-tui", "prefs.json")
}

/** Read the preferences file and apply animations and sidebar. Returns the stored values. */
export function loadPrefs(path = prefsPath()): Prefs {
  file = path
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"))
    stored = parsed && typeof parsed === "object" ? (parsed as Prefs) : {}
  } catch {
    stored = {}
  }
  if (typeof stored.animations === "boolean") setAnimationsSignal(stored.animations)
  if (typeof stored.sidebar === "boolean") setSidebarSignal(stored.sidebar)
  return stored
}

/** Merge a change into the file. Does nothing until `loadPrefs` chose a file (tests never write). */
export function savePrefs(change: Prefs): void {
  stored = { ...stored, ...change }
  if (!file) return
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(stored, null, 2) + "\n")
  } catch {
    // Preferences are a convenience; a read-only home must not break the UI.
  }
}

export function setAnimations(on: boolean): void {
  setAnimationsSignal(on)
  savePrefs({ animations: on })
}

export function setSidebar(on: boolean): void {
  setSidebarSignal(on)
  savePrefs({ sidebar: on })
}

/** Forget the file and return to defaults. For tests, which share one process. */
export function resetPrefs(): void {
  file = undefined
  stored = {}
  setAnimationsSignal(true)
  setSidebarSignal(true)
}
