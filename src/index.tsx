#!/usr/bin/env bun
// Entry point: parse argv, create the ACP session, render the app and connect.
import { render } from "@opentui/solid"
import { resolveCodebaseMemory, spawnAgy } from "./acp/client"
import { isAgentId } from "./agents"
import { DEFAULT_AGENT, installTitanLead, verifyDefaultAgent } from "./primary-agent"
import { createSession } from "./state/session"
import { App } from "./ui/App"
import { billionContext, codebaseMemory, loadPrefs, setAnimations } from "./ui/prefs"
import { setTheme, theme, themes } from "./ui/theme"

const USAGE = `agy-tui — terminal UI for Antigravity CLI

Usage: agy-tui [options]

Starts Antigravity through Billion Context (bili) with codebase-memory-mcp by default.

Options:
  -c, --continue       Resume the most recent session in this directory
  -r, --resume <id>    Resume a session by id
      --agent <name>   Override the default primary agent (${DEFAULT_AGENT})
      --native-agent   Let Antigravity choose its own agent for this launch
      --install-titan-lead  Install the portable user profile if absent, then exit
      --billion-context     Use bili for this run even if turned off in Settings
      --no-billion-context  Skip bili and launch agy directly for this run
      --codebase-memory     Attach codebase-memory-mcp for this run even if turned off in Settings
      --no-codebase-memory  Skip attaching codebase-memory-mcp for this run
      --theme <name>   Color theme (${Object.keys(themes).join(", ")})
      --no-anim        Turn animations off (saved for next time)
  -h, --help           Show this help`

interface CliArgs {
  continue: boolean
  resume?: string
  agent?: string
  nativeAgent?: boolean
  install?: boolean
  billionContext?: boolean
  codebaseMemory?: boolean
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
    } else if (arg === "--billion-context" || arg === "--no-billion-context") {
      const on = arg === "--billion-context"
      if (args.billionContext !== undefined && args.billionContext !== on) return "Choose either --billion-context or --no-billion-context, not both."
      args.billionContext = on
    } else if (arg === "--codebase-memory" || arg === "--no-codebase-memory") {
      const on = arg === "--codebase-memory"
      if (args.codebaseMemory !== undefined && args.codebaseMemory !== on) return "Choose either --codebase-memory or --no-codebase-memory, not both."
      args.codebaseMemory = on
    } else if (arg === "--native-agent") {
      args.nativeAgent = true
    } else if (arg === "--install-titan-lead") {
      args.install = true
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
  if (args.nativeAgent && args.agent) return "Choose either --agent <name> or --native-agent, not both."
  if (args.install && argv.length > 1 && !args.help) return "Run --install-titan-lead on its own. It installs the profile and exits."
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
  if (parsed.install) {
    console.log(await installTitanLead())
    return
  }
  const prefs = loadPrefs()
  if (prefs.theme) setTheme(prefs.theme)
  if (parsed.noAnim) setAnimations(false)
  if (parsed.theme && !setTheme(parsed.theme)) {
    console.error(`Unknown theme "${parsed.theme}". Available: ${Object.keys(themes).join(", ")}`)
    process.exit(1)
  }

  const agent = parsed.nativeAgent ? undefined : parsed.agent ?? DEFAULT_AGENT
  if (agent === DEFAULT_AGENT) verifyDefaultAgent()
  const withCodebaseMemory = parsed.codebaseMemory ?? codebaseMemory()
  const mcpServers = resolveCodebaseMemory(withCodebaseMemory)
  const viaBili = parsed.billionContext ?? billionContext()
  const session = createSession(process.cwd(), spawnAgy(agent ? ["--agent", agent] : [], viaBili), { mcpServers })
  try {
    await render(() => <App session={session} agent={agent} viaBili={viaBili} withCodebaseMemory={withCodebaseMemory} />, {
      exitOnCtrlC: false,
      // OpenTUI also destroys the renderer on SIGHUP/SIGTERM. Let the launcher
      // finish closing its own proxy; don't cut that short with process.exit().
      onDestroy: () => { void session.actions.quit() },
      backgroundColor: theme().bg,
      useKittyKeyboard: { disambiguate: true, alternateKeys: true },
    })
  } catch (error) {
    await session.actions.quit()
    throw error
  }
  void begin(session, parsed)
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
