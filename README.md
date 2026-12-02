<div align="center">

# agy-tui

**A quiet, OpenCode-style terminal UI for the Antigravity CLI.**

A large centered composer, a clean conversation view, every model and effort
level in one settings dialog, and native custom agents, all on top of the real
`agy`.

<img src="docs/screenshots/home.png" alt="agy-tui home: the AGY wordmark above a wide, centered composer" width="900">

</div>

## Highlights

- **Calm by default.** The home screen is just the wordmark and a wide composer.
  Model, effort and mode sit on one line inside it.
- **Conversation view.** Plain messages, collapsible thoughts, tool cards,
  diffs and plans. Recent workspace sessions appear on the left and context
  usage on the right. Hide either panel to give its columns to the editor and reply.
- **Turn stats.** Each new reply shows how long you waited for the first text,
  how long the whole turn took, average output tokens per second and the input cache hit rate when available.
  The latest turn also stays at the top of the right panel, above conversation context.
- **Everything in Settings.** `ctrl+s` lists every model, effort level, mode,
  theme and interface option that `agy` reports.
- **Long-chat memory by default.** Starting the TUI also starts [Billion Context](https://github.com/ranxianglei/billion-context).
  No flag or Settings change is needed. Use `--no-billion-context` for a direct run.
- **Codebase Memory MCP by default.** Sessions also attach `codebase-memory-mcp`
  over ACP so `agy` starts it automatically. Use `--no-codebase-memory` to skip it for a run.
- **Two composer shortcuts.** `ctrl+r` searches the current conversation's
  prompts; `ctrl+f` finds a workspace filename and inserts its path into your draft.
- **Custom agents.** Browse and create native Antigravity agents from `shift+tab`.
- **Your `agy`, unchanged.** Login, models, tools, permissions and saved
  conversations stay in the installed CLI.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/chat.png" alt="A conversation with a diff and test result"></td>
    <td width="50%"><img src="docs/screenshots/settings.png" alt="Settings with every model grouped by family"></td>
  </tr>
  <tr>
    <td align="center"><sub>Conversation: sessions left, context right, composer docked</sub></td>
    <td align="center"><sub>Settings: model, effort, mode, theme, interface and keys</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/add-agent.png" alt="The New agent form"></td>
    <td width="50%"><img src="docs/screenshots/home-narrow.png" alt="The home screen in an 80 by 24 terminal"></td>
  </tr>
  <tr>
    <td align="center"><sub>Add agent: writes a native Markdown definition</sub></td>
    <td align="center"><sub>80x24: rails step aside so the input stays usable</sub></td>
  </tr>
</table>

## How it works

agy-tui starts `agy` through `bili` by default and talks to it over the Agent Client
Protocol (ACP). It does not patch the installed CLI or provide a separate model backend. Google's
[public CLI repository](https://github.com/google-antigravity/antigravity-cli)
contains documentation and examples, not the CLI source to fork. See the
[Antigravity ACP docs](https://antigravity.google/docs/cli/acp/).

```
you ──keys──▶ agy-tui (Bun + OpenTUI + Solid) ──JSON-RPC/stdio──▶ agy acp ──▶ bili proxy ──▶ model
                 ▲                                                   │
                 └──────────── session/update stream ◀───────────────┘
```

## Run

For a normal launch, `agy`, `bili`, and `codebase-memory-mcp` must be on `PATH` and `agy` must be logged in
(`agy` once interactively, or `agy acp --login`). See [Billion Context setup](#billion-context-for-long-chats)
if `bili` isn't installed, or pass `--no-codebase-memory` if `codebase-memory-mcp` isn't installed. A direct run without either needs only `agy`.

```bash
bun install
bun run dev                 # run from this checkout in a terminal
bun run build                # writes the single binary dist/agy-tui
```

Run the built binary from the project you want to work in (for example, link
it as `~/.local/bin/agy-tui`). Within this checkout use `bun run dev`:
Bun 1.4.2 reads the source directory's `bunfig.toml` even for compiled binaries.

```bash
agy-tui                      # start a session with Billion Context and codebase-memory-mcp
agy-tui -c                   # continue the latest session for this folder
agy-tui -r <id>              # resume a saved session by id
agy-tui --agent reviewer     # ask agy to use a native primary agent
agy-tui --native-agent       # use agy's own default agent
agy-tui --billion-context    # use bili even if turned off in Settings
agy-tui --no-billion-context # launch agy directly for this run
agy-tui --codebase-memory    # attach codebase-memory-mcp even if turned off in Settings
agy-tui --no-codebase-memory # skip attaching codebase-memory-mcp for this run
agy-tui --theme catppuccin
agy-tui --no-anim            # turn animations off (remembered)
```

### First run with Titan Lead

If `agy agents` already lists `titan-lead`, just launch the TUI. Otherwise,
run `agy-tui --install-titan-lead` once (from source:
`bun run dev --install-titan-lead`), then launch again. Installation is explicit:
it creates a native user definition at `~/.gemini/config/agents/titan-lead.md`
and never overwrites your own profile. The portable profile tells the agent to
plan, delegate when useful, and verify; it does not install delegation tools,
change permissions, or select a model. Normal startup only checks the native
listing. It won't silently switch agents or write to your account configuration.

### Billion Context for long chats

Run `agy-tui` (from this checkout: `bun run dev`). It starts Billion Context automatically.
For one direct session use `agy-tui --no-billion-context`. To keep using direct sessions,
turn off **Ctrl+S → Interface → Billion Context · next launch**. A previously saved **off**
stays off. The row also shows the current route; changing it does not restart the open chat.
Either CLI flag applies only to that launch. **Direct** means the TUI starts `agy` itself;
it does not clear proxy settings you supplied in the shell.

The TUI uses the [upstream Antigravity launcher](https://github.com/ranxianglei/billion-context#quickstart),
not an OpenCode plugin. It needs both `agy` and `bili` on `PATH`. If `bili --version` fails,
follow the [upstream install instructions](https://github.com/ranxianglei/billion-context#install)
or use `--no-billion-context`. The TUI does not download it, configure a provider, or silently fall back.

```
agy-tui ──ACP over stdio──▶ agy acp --agent titan-lead
                               └──model requests──▶ bili proxy ──▶ Antigravity upstream
```

The launch command is `bili --no-auto-update antigravity acp --agent titan-lead`;
`--agent` and `--native-agent` work the same way as in a direct launch. Antigravity
still owns login, models, permissions and sessions. **Privacy:** by default `bili` can see model requests and responses and keep
local history and logs under its own [storage settings](https://github.com/ranxianglei/billion-context/blob/master/docs/configuration.md).
Turning the option off stops using the launcher; it does not delete that history.
On quit the TUI closes its connection and lets `bili` manage shutdown. It does not
stop a shared proxy that another chat may still need.

Billion Context can fold older turns into summaries. It does **not** give the model a
billion-token native window. The context meter and cache-hit stats still show what `agy`
reports; **via bili** identifies the launcher, not proof that a particular turn was folded.

### Codebase Memory MCP

By default `agy-tui` resolves `codebase-memory-mcp` on `PATH` and passes it to `agy`
in ACP `session/new` and `session/load` (`mcpServers`), so `agy` starts it automatically
for every session. For one run without it use `agy-tui --no-codebase-memory`. To keep
skipping it on future launches, turn off **Ctrl+S → Interface → Codebase Memory · next launch**.
CLI flags override only that run and do not change your saved preference.

If `codebase-memory-mcp` is already configured in `~/.gemini/config/mcp_config.json`, `agy`
deduplicates by server name and keeps your configured entry without starting a duplicate.
Skipping the TUI attachment (`--no-codebase-memory` or turning the setting off) sends an
empty ACP `mcpServers` list; it does not edit or remove servers in `~/.gemini/config/mcp_config.json`.
A missing binary fails closed instead of silently falling back.

## Keys

| Key | Action |
| --- | --- |
| enter / shift+enter | send / new line |
| esc | interrupt the agent, or close a dialog |
| ctrl+p | command palette |
| ctrl+r | find and recall a prompt from this conversation |
| ctrl+f | find and insert a workspace file path at the cursor |
| up / down | recall older / newer prompts from an empty composer; arrows still edit an ordinary draft |
| tab | cycle mode: default → accept-edits → auto → plan |
| shift+tab | browse or add custom agents |
| ctrl+t | cycle thinking level |
| ctrl+s | settings: every model, effort level, mode, theme and interface option |
| ctrl+b | hide both panels when either is enabled; show both when both are off |
| ctrl+n | new session |
| ctrl+l | session list |
| ctrl+c | interrupt, clear prompt, then quit |

Typing `/` opens the palette with local commands (`/settings`, `/model`,
`/effort`, `/mode`, `/theme`, `/animations`, `/sidebar`, `/sessions-panel`, `/context-panel`, `/keys`, `/sessions`,
`/new`, `/history`, `/files`, `/custom-agents`, `/add-agent`, `/clear`, `/quit`) and agy's own slash commands (`/goal`, `/plan`,
`/compact`, …).

**Recall or reference, then review.** Both pickers filter as you type. Enter or
click a result to put it in the composer; nothing is sent until you submit the
draft. Esc closes the picker without changing the draft. Prompt history comes
from the current transcript, including a resumed session, with no second prompt
log. File lookup uses names under the working directory, not file contents. In
Git it respects ignore rules for untracked files; outside Git it uses a bounded
directory walk. The picker skips hidden entries, common build/dependency trees
and symlinks. Paths with spaces are quoted. This is not a file upload.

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

Theme, animations, the two panel choices, and changes to the Billion Context and Codebase Memory launch preferences are saved to
`$XDG_CONFIG_HOME/agy-tui/prefs.json` (default `~/.config/agy-tui/prefs.json`).
`--theme` overrides the saved theme for one run.

## Layout

The start screen keeps the AGY wordmark and a wide, centered composer, with
no model list or decoration around it. Once there's a conversation, the same
composer docks at the bottom. Recent workspace sessions appear on the left at
100 columns; conversation context appears on the right at 120. Both need at
least 16 rows. Select **hide** in either panel to give its columns to the
conversation and composer immediately. With no session rail, even the home
composer expands beyond its usual 78-column limit. Select **+ sessions** or
**+ context** below the editor to bring one back. Keyboard users can use
`Ctrl+S` → **Interface** or the `/sessions-panel` and `/context-panel` commands.
Small terminals automatically drop panels without changing your saved choices.

### Reading a turn footer

`Turn 3.2s   first text 420ms   96 out   30 tok/s avg   62.5% cache hit`

- **Turn** is the time from sending the prompt until agy returns the result.
  **First text** stops at the first nonempty assistant text, not a thought or tool call.
- **tok/s avg** is reported output tokens divided by the whole turn, including
  tools, network and permission waits. It is not the model's raw decoding speed.
- **Cache hit** is the share of input tokens read from cache. agy 1.5.22 reports
  uncached input, cache reads and cache writes separately. For example the
  recorded fixture has 24,504 cached reads and 18,888 uncached input tokens:
  **56.5%**, not 130%. Output and thought tokens aren't part of the denominator.
- A missing cache-read count is **n/a**, not a measured zero. Unreported output
  or first-text timing is not estimated. Timings belong to the turns observed
  in this TUI; loading old messages does not invent timings for them.

| Path | Role |
| --- | --- |
| `src/acp/` | JSON-RPC client for `agy acp` and protocol types |
| `src/state/` | Solid store fed by session updates; actions the UI calls |
| `src/agents.ts` | Discover and create Antigravity agent definitions |
| `src/primary-agent.ts` | Verify the native default and explicitly install the portable profile |
| `src/workspace-files.ts` | List local filenames for the composer without reading file bodies |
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

## Credits

The layout follows [OpenCode](https://github.com/anomalyco/opencode)'s quiet
home and conversation screens. The AGY wordmark is original. Screenshots in
`docs/screenshots/` are rendered from this app's own test renderer against a
fake agent, so they show no real account or workspace.
