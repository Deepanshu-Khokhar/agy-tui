#!/usr/bin/env bun
// Entry point: parse argv, create the ACP session, render the app and connect.
import { render } from "@opentui/solid"
import { spawnAgy } from "./acp/client"
import { isAgentId } from "./agents"
import { createSession } from "./state/session"
import { App } from "./ui/App"
import { loadPrefs, setAnimations } from "./ui/prefs"
import { setTheme, theme, themes } from "./ui/theme"

const USAGE = `agy-tui — terminal UI for Antigravity CLI

Usage: agy-tui [options]

Options:
  -c, --continue       Resume the most recent session in this directory
  -r, --resume <id>    Resume a session by id
      --agent <name>   Launch with a native Antigravity primary agent
      --theme <name>   Color theme (${Object.keys(themes).join(", ")})
      --no-anim        Turn animations off (saved for next time)
  -h, --help           Show this help`

interface CliArgs {
  continue: boolean
  resume?: string
  agent?: string
  theme?: string
  noAnim: boolean
  help: boolean
}

function parseArgs(argv: string[]): CliArgs | string {
  const args: CliArgs = { continue: false, noAnim: false, help: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "-c" || arg === "--continue") {
      args.continue = true
    } else if (arg === "--no-anim") {
      args.noAnim = true
    } else if (arg === "-h" || arg === "--help") {
      args.help = true
    } else if (arg === "-r" || arg === "--resume") {
      const value = argv[++i]
      if (!value || value.startsWith("-")) return `Missing value for ${arg}`
      args.resume = value
    } else if (arg.startsWith("--resume=")) {
      const value = arg.slice("--resume=".length)
      if (!value) return "Missing value for --resume"
      args.resume = value
    } else if (arg === "--agent" || arg.startsWith("--agent=")) {
      const value = arg === "--agent" ? argv[++i] : arg.slice("--agent=".length)
      if (!value || !isAgentId(value)) return "--agent needs a name of 1–64 letters, digits, hyphens or underscores, starting with a letter or digit."
      args.agent = value
    } else if (arg === "--theme") {
      const value = argv[++i]
      if (!value || value.startsWith("-")) return "Missing value for --theme"
      args.theme = value
    } else if (arg.startsWith("--theme=")) {
      const value = arg.slice("--theme=".length)
      if (!value) return "Missing value for --theme"
      args.theme = value
    } else {
      return `Unknown option: ${arg}`
    }
  }
  return args
}

const sessionTime = (value: string | undefined): number => {
  if (!value) return 0
  const time = Date.parse(value)
  return Number.isNaN(time) ? 0 : time
}

async function begin(session: ReturnType<typeof createSession>, args: CliArgs) {
  if (args.resume) {
    await session.actions.start(args.resume)
    return
  }

  await session.actions.start()
  if (!args.continue || session.state.status === "error") return

  try {
    const sessions = await session.actions.listSessions()
    const currentId = session.state.sessionId
    const latest = sessions
      .filter(summary => summary.cwd === process.cwd() && summary.sessionId !== currentId)
      .sort((a, b) => sessionTime(b.updatedAt) - sessionTime(a.updatedAt))[0]
    if (latest) await session.actions.load(latest.sessionId)
  } catch (error) {
    session.addNotice(error instanceof Error ? error.message : String(error), "error")
  }
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2))
  if (typeof parsed === "string") {
    console.error(`${parsed}\n\n${USAGE}`)
    process.exit(2)
  }
  if (parsed.help) {
    console.log(USAGE)
    return
  }
  const prefs = loadPrefs()
  if (prefs.theme) setTheme(prefs.theme)
  if (parsed.noAnim) setAnimations(false)
  if (parsed.theme && !setTheme(parsed.theme)) {
    console.error(`Unknown theme "${parsed.theme}". Available: ${Object.keys(themes).join(", ")}`)
    process.exit(1)
  }

  const session = createSession(process.cwd(), spawnAgy(parsed.agent ? ["--agent", parsed.agent] : []))
  await render(() => <App session={session} agent={parsed.agent} />, {
    exitOnCtrlC: false,
    backgroundColor: theme().bg,
    useKittyKeyboard: { disambiguate: true, alternateKeys: true },
  })
  void begin(session, parsed)
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
