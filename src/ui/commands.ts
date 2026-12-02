// Local slash commands the app shell handles itself. agy's own commands come
// from `state.commands` and are inserted into the prompt rather than executed.

export interface CommandItem {
  name: string
  description: string
  source: "local" | "agy"
}

export const localCommands: CommandItem[] = [
  { name: "new", description: "Start a new session", source: "local" },
  { name: "sessions", description: "Resume a previous session", source: "local" },
  { name: "history", description: "Find a prompt in this conversation", source: "local" },
  { name: "files", description: "Insert a workspace file path", source: "local" },
  { name: "custom-agents", description: "Browse saved custom agents", source: "local" },
  { name: "add-agent", description: "Create a native Antigravity agent", source: "local" },
  { name: "settings", description: "Open settings: models, effort, mode, theme", source: "local" },
  { name: "model", description: "Change the model", source: "local" },
  { name: "effort", description: "Change the thinking effort", source: "local" },
  { name: "mode", description: "Change the permission mode", source: "local" },
  { name: "theme", description: "Change the color theme", source: "local" },
  { name: "animations", description: "Turn animations on or off", source: "local" },
  { name: "sidebar", description: "Show or hide the session and context sidebars", source: "local" },
  { name: "sessions-panel", description: "Show or hide the sessions panel", source: "local" },
  { name: "context-panel", description: "Show or hide the context panel", source: "local" },
  { name: "keys", description: "Show keyboard shortcuts", source: "local" },
  { name: "clear", description: "Clear the transcript", source: "local" },
  { name: "quit", description: "Quit agy-tui", source: "local" },
]

export const commandLabel = (command: { name: string }): string => `/${command.name}`

export const filterCommands = (commands: CommandItem[], query: string): CommandItem[] => {
  const q = query.trim().toLowerCase()
  if (!q) return commands
  return commands.filter(
    c =>
      commandLabel(c).toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      c.description.toLowerCase().includes(q),
  )
}
