# agy-tui

An opencode-style terminal UI for the Antigravity CLI (`agy`).

agy-tui does not patch agy. It starts `agy acp` (the Agent Client Protocol
server built into agy) and draws its own interface over it. Login, models,
tools, permissions and saved conversations all stay in agy.

```
you ──keys──▶ agy-tui (Bun + OpenTUI + Solid) ──JSON-RPC/stdio──▶ agy acp ──▶ Gemini / Claude
                 ▲                                                   │
                 └──────────── session/update stream ◀───────────────┘
```

## Run

```bash
bun install
bun run build                # writes the single binary dist/agy-tui
dist/agy-tui                 # new session in the current folder
dist/agy-tui -c              # continue the latest session for this folder
dist/agy-tui -r <id>         # resume a session by id
dist/agy-tui --theme catppuccin
dist/agy-tui --no-anim       # turn animations off (remembered)
```

`bun src/index.tsx` works only from this folder, because Bun reads the
Solid JSX preload from `bunfig.toml` in the current directory. Use the
built binary everywhere else (for example, link it as `~/.local/bin/agy-tui`).

agy must be on `PATH` and logged in (`agy` once interactively, or `agy acp --login`).

## Keys

| Key | Action |
| --- | --- |
| enter / shift+enter | send / new line |
| esc | interrupt the agent, or close a dialog |
| ctrl+p | command palette |
| tab | cycle mode: default → accept-edits → auto → plan |
| ctrl+t | cycle thinking level |
| ctrl+s | settings: every model, effort level, mode, theme and interface option |
| ctrl+b | show or hide the sidebar (needs a terminal at least 110 columns wide) |
| ctrl+n | new session |
| ctrl+l | session list |
| ctrl+c | interrupt, clear prompt, then quit |

Typing `/` opens the palette with local commands (`/settings`, `/model`,
`/effort`, `/mode`, `/theme`, `/animations`, `/sidebar`, `/keys`, `/sessions`,
`/new`, `/clear`, `/quit`) and agy's own slash commands (`/goal`, `/plan`,
`/compact`, …).

## Settings and themes

The settings dialog (ctrl+s) has tabs for Model, Effort, Mode, Theme,
Interface and Keys. Model, effort and mode lists come from agy, so new models
appear without a change here. Moving through themes previews them live; esc
restores the previous one.

Themes: antigravity (default), opencode, catppuccin, tokyonight, dracula,
gruvbox, nord, rosepine, light.

Theme, animations and sidebar choices are saved to
`$XDG_CONFIG_HOME/agy-tui/prefs.json` (default `~/.config/agy-tui/prefs.json`).
`--theme` overrides the saved theme for one run.

## Layout

| Path | Role |
| --- | --- |
| `src/acp/` | JSON-RPC client for `agy acp` and protocol types |
| `src/state/` | Solid store fed by session updates; actions the UI calls |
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
