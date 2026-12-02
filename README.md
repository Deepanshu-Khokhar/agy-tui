# agy-tui

An [OpenCode](https://github.com/anomalyco/opencode)-style terminal UI for the
Antigravity CLI (`agy`).

agy-tui does not patch agy. It starts `agy acp` (the Agent Client Protocol
server built into agy) and draws its own interface over it. Login, models,
tools, permissions and saved conversations all stay in agy. ACP is the supported
interface to the installed CLI, not a separate model backend. Google's
[public CLI repository](https://github.com/google-antigravity/antigravity-cli)
contains documentation and examples, not the CLI source to fork. See the
[Antigravity ACP docs](https://antigravity.google/docs/cli/acp/).

```
you ──keys──▶ agy-tui (Bun + OpenTUI + Solid) ──JSON-RPC/stdio──▶ agy acp ──▶ Gemini / Claude
                 ▲                                                   │
                 └──────────── session/update stream ◀───────────────┘
```

## Run

```bash
bun install
bun run dev                 # run from this checkout in a terminal
bun run build                # writes the single binary dist/agy-tui
```

Run the built binary from the project you want to work in (for example, link
it as `~/.local/bin/agy-tui`). Within this checkout use `bun run dev`:
Bun 1.4.2 reads the source directory's `bunfig.toml` even for compiled binaries.

```bash
agy-tui                      # new session in this folder
agy-tui -c                   # continue the latest session for this folder
agy-tui -r <id>              # resume a saved session by id
agy-tui --agent reviewer     # ask agy to use a native primary agent
agy-tui --theme catppuccin
agy-tui --no-anim            # turn animations off (remembered)
```

agy must be on `PATH` and logged in (`agy` once interactively, or `agy acp --login`).

## Keys

| Key | Action |
| --- | --- |
| enter / shift+enter | send / new line |
| esc | interrupt the agent, or close a dialog |
| ctrl+p | command palette |
| tab | cycle mode: default → accept-edits → auto → plan |
| shift+tab | browse or add custom agents |
| ctrl+t | cycle thinking level |
| ctrl+s | settings: every model, effort level, mode, theme and interface option |
| ctrl+b | show or hide the session and context sidebars |
| ctrl+n | new session |
| ctrl+l | session list |
| ctrl+c | interrupt, clear prompt, then quit |

Typing `/` opens the palette with local commands (`/settings`, `/model`,
`/effort`, `/mode`, `/theme`, `/animations`, `/sidebar`, `/keys`, `/sessions`,
`/new`, `/custom-agents`, `/add-agent`, `/clear`, `/quit`) and agy's own slash commands (`/goal`, `/plan`,
`/compact`, …).

## Custom agents

Use **Shift+Tab** and choose **Add agent**, or pick `/add-agent` in the
command palette. Give it a name, description, role and instructions. Save it
for this workspace (`.agents/agents/<name>.md`) or for your user
(`~/.gemini/config/agents/<name>.md`). The form writes
[native Antigravity Markdown definitions](https://antigravity.google/docs/subagents.md),
without replacing an existing file or changing the current conversation.

Choose a primary agent on a fresh launch with `agy-tui --agent <name>`.
The TUI forwards the flag to `agy acp`; Antigravity owns discovery and
execution. The TUI's custom-agent browser displays definitions on disk, not
proof that the running CLI loaded them. Antigravity's own `/agents` command
still shows running background agents.

In a clean Antigravity CLI 1.5.22 profile, `agy agents` listed a definition
in the user directory but not one in the workspace directory. If your CLI
doesn't pick up a workspace agent, try its User scope instead.

## Settings and themes

Mode, model, and effort are shown on one row inside the composer. The settings
dialog (ctrl+s) has tabs for Model, Effort, Mode, Theme,
Interface and Keys. Model, effort and mode lists come from agy, so new models
appear without a change here. Moving through themes previews them live; esc
restores the previous one.

Themes: forest (default), antigravity, opencode, catppuccin, tokyonight, dracula,
gruvbox, nord, rosepine, light.

Theme, animations and sidebar choices are saved to
`$XDG_CONFIG_HOME/agy-tui/prefs.json` (default `~/.config/agy-tui/prefs.json`).
`--theme` overrides the saved theme for one run.

## Layout

The start screen keeps the AGY wordmark and a wide, centered composer, with
no model list or decoration around it. Once there's a conversation, the same
composer docks at the bottom. Recent workspace sessions appear on the left at
100 columns when the CLI supports listing them; conversation context appears on
the right at 120 columns. Short or narrow terminals drop the sidebars first so
the input stays usable.

| Path | Role |
| --- | --- |
| `src/acp/` | JSON-RPC client for `agy acp` and protocol types |
| `src/state/` | Solid store fed by session updates; actions the UI calls |
| `src/agents.ts` | Discover and create Antigravity agent definitions |
| `src/ui/` | OpenTUI components, themes, dialogs |
| `src/ui/anim.ts` | The one animation clock (`useFrame`), spinners and color blending; all motion stops when animations are off |
| `src/ui/prefs.ts` | Saved preferences |
| `test/fake-agent.ts` | Fake agy that replays recorded traffic from `test/fixtures/` |

## Develop

```bash
bun test
bun run typecheck
```

Tests never start the real agy. To record new fixture traffic, drive
`agy acp` with a short script and save its stdout lines as NDJSON.

## Protocol notes (agy 1.5.22)

- Model, thinking level and mode are config options changed with
  `session/set_config_option` (`model`, `thought_level`, `mode`).
- Edits arrive as `tool_call_update` with `content: [{type: "diff", oldText, newText}]`.
- Shell output arrives in `rawOutput.output` with a short agy preamble.
- The client advertises no `fs` or `terminal` capability, so agy uses its own tools.

## OpenTUI notes (0.9.12)

- Color single characters with `<span style={{ fg }}>`. A bare `fg` prop on
  `<span>` is ignored without an error.
- Animate only through `useFrame` in `src/ui/anim.ts`; it runs on the
  renderer's shared clock and pauses when nothing is active.
