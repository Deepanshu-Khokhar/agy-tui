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
bun src/index.tsx            # new session in the current folder
bun src/index.tsx -c         # continue the latest session for this folder
bun src/index.tsx -r <id>    # resume a session by id
bun src/index.tsx --theme catppuccin
```

agy must be on `PATH` and logged in (`agy` once interactively, or `agy acp --login`).

## Keys

| Key | Action |
| --- | --- |
| enter / shift+enter | send / new line |
| esc | interrupt the agent, or close a dialog |
| ctrl+p | command palette |
| tab | cycle mode: default → accept-edits → auto → plan |
| ctrl+t | cycle thinking level |
| ctrl+n | new session |
| ctrl+l | session list |
| ctrl+c | interrupt, clear prompt, then quit |

Typing `/` opens the palette with local commands (`/model`, `/effort`,
`/mode`, `/theme`, `/sessions`, `/new`, `/clear`, `/quit`) and agy's own slash
commands (`/goal`, `/plan`, `/compact`, …).

## Layout

| Path | Role |
| --- | --- |
| `src/acp/` | JSON-RPC client for `agy acp` and protocol types |
| `src/state/` | Solid store fed by session updates; actions the UI calls |
| `src/ui/` | OpenTUI components, themes, dialogs |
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
