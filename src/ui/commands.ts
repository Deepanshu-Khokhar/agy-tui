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
  { name: "model", description: "Change the model", source: "local" },
  { name: "effort", description: "Change the thinking effort", source: "local" },
  { name: "mode", description: "Change the permission mode", source: "local" },
  { name: "theme", description: "Change the color theme", source: "local" },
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
