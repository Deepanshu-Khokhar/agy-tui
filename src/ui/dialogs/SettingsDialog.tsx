// Tabbed settings: every model, effort level, mode, theme and interface
// preference in one place. A full-screen overlay with a centred panel.
import { For, Show, createEffect, createMemo, createSignal, on } from "solid-js"
import { useKeyboard, useTerminalDimensions } from "@opentui/solid"
import type { ScrollBoxRenderable } from "@opentui/core"
import type { ConfigOption } from "../../acp/types"
import type { Session } from "../../state/session"
import { easeOutCubic, gradient, mix, useEntrance, useFrame } from "../anim"
import { ColorText } from "../Gradient"
import { configOption, effortMeter, modelFamily, type ConfigId, type ModelFamily } from "../config"
import { isDown, isEnter, isEscape, isPress, isUp } from "../keys"
import {
  animations,
  billionContext,
  codebaseMemory,
  contextPanel,
  sessionPanel,
  setAnimations,
  setBillionContext,
  setCodebaseMemory,
  setContextPanel,
  setSessionPanel,
} from "../prefs"
import { CONTEXT_MIN_COLUMNS, SESSIONS_MIN_COLUMNS } from "../layout"
import { applyTheme, setTheme, theme, themes } from "../theme"
import { modeColor } from "../StatusBar"

export const SETTINGS_TABS = ["model", "effort", "mode", "theme", "interface", "keys"] as const
export type SettingsTab = (typeof SETTINGS_TABS)[number]

const TAB_LABELS: Record<SettingsTab, string> = {
  model: "Model",
  effort: "Effort",
  mode: "Mode",
  theme: "Theme",
  interface: "Interface",
  keys: "Keys",
}

/** Column where each tab cell starts in the strip, and the cell width (label plus one space each side). */
const TAB_GAP = 1
const tabWidth = (i: number) => TAB_LABELS[SETTINGS_TABS[i]].length + 2
const tabStart = (i: number) => {
  let x = 0
  for (let j = 0; j < i; j++) x += tabWidth(j) + TAB_GAP
  return x
}
const STRIP_WIDTH = tabStart(SETTINGS_TABS.length - 1) + tabWidth(SETTINGS_TABS.length - 1)
const SLIDE_FRAMES = 5 // 150 ms at 30 fps

const FAMILY_LABELS: Record<ModelFamily, string> = {
  gemini: "Gemini",
  claude: "Claude",
  gpt: "GPT",
  other: "Other",
}

const FAMILY_ORDER: ModelFamily[] = ["gemini", "claude", "gpt", "other"]

const EFFORT_HINTS: Record<string, string> = {
  low: "quick answers",
  medium: "balanced",
  high: "deep reasoning",
  xhigh: "maximum reasoning, slower",
}

const KEY_WIDTH = 16

const KEY_ROWS: [string, string][] = [
  ["enter", "send"],
  ["shift+enter", "newline"],
  ["/", "commands"],
  ["ctrl+p", "palette"],
  ["ctrl+r", "find a previous prompt"],
  ["ctrl+f", "insert a file path"],
  ["ctrl+s", "settings"],
  ["tab", "mode"],
  ["shift+tab", "custom agents"],
  ["ctrl+t", "effort"],
  ["ctrl+n", "new session"],
  ["ctrl+l", "sessions"],
  ["ctrl+b", "sidebars"],
  ["esc", "interrupt or close"],
  ["ctrl+c", "interrupt, clear, quit"],
]

/** Rows of the active tab. Headers are not selectable. */
interface Row {
  key: string
  label: string
  description?: string
  hint?: string
  header?: boolean
  value?: string
}

export function SettingsDialog(props: {
  session: Session
  viaBili?: boolean
  withCodebaseMemory?: boolean
  tab: SettingsTab
  /** Changes each time the dialog is opened; reset local state when it changes. */
  resetKey: string
  onClose: () => void
}) {
  const dimensions = useTerminalDimensions()
  const [tab, setTab] = createSignal<SettingsTab>(props.tab)
  const [selected, setSelected] = createSignal(0)
  const [applied, setApplied] = createSignal("")
  const [saveError, setSaveError] = createSignal(false)
  // Theme to restore when the dialog is dismissed. Applying a theme moves this
  // baseline forward, so a later preview cannot undo a confirmed choice.
  const [restoreTheme, setRestoreTheme] = createSignal(theme().name)
  // The underline slides from the previous tab to the active one; the clock stops when it lands.
  const [slideFrom, setSlideFrom] = createSignal(SETTINGS_TABS.indexOf(props.tab))
  const [sliding, setSliding] = createSignal(false)
  const [slideStartFrame, setSlideStartFrame] = createSignal(0)
  const slideFrame = useFrame(30, sliding)
  const entrance = useEntrance(200)
  const feedbackFrame = useFrame(20, () => applied().length > 0 && feedback() > 0)
  const [feedbackStart, setFeedbackStart] = createSignal(0)
  const feedback = () =>
    applied() ? Math.max(0, 1 - (feedbackFrame() - feedbackStart()) / 20) : 0

  const state = () => props.session.state
  // The Effort tab maps to agy's "thought_level" config option.
  const configId = (tab: SettingsTab): ConfigId =>
    tab === "effort" ? "thought_level" : (tab as ConfigId)
  const option = (tab: SettingsTab) => configOption(state(), configId(tab))
  const currentValue = (tab: SettingsTab) => option(tab)?.currentValue

  const rows = createMemo<Row[]>(() => {
    switch (tab()) {
      case "model": {
        const config = option("model")
        if (!config || config.options.length === 0) return []
        const groups = new Map<ModelFamily, ConfigOption["options"]>()
        for (const family of FAMILY_ORDER) {
          const group = config.options.filter(o => modelFamily(o.value) === family)
          if (group.length > 0) groups.set(family, group)
        }
        const out: Row[] = []
        for (const [family, group] of groups) {
          out.push({ key: "h:" + family, label: FAMILY_LABELS[family], header: true })
          for (const item of group) out.push({ key: item.value, label: item.name, hint: item.value, value: item.value })
        }
        return out
      }
      case "effort": {
        const config = option("effort")
        if (!config) return []
        return config.options.map((item, i) => ({
          key: item.value,
          label: item.name,
          description: item.description ?? EFFORT_HINTS[item.value] ?? "",
          hint: effortMeter(i, config.options.length),
          value: item.value,
        }))
      }
      case "mode": {
        const config = option("mode")
        if (!config) return []
        return config.options.map(item => ({
          key: item.value,
          label: item.name,
          description: item.description,
          value: item.value,
        }))
      }
      case "theme":
        return Object.keys(themes).map(name => ({ key: name, label: name, value: name }))
      case "interface":
        return [
          { key: "animations", label: "Animations", hint: animations() ? "on" : "off", value: "animations" },
          { key: "sessions-panel", label: "Sessions panel", hint: sessionPanel() ? "on" : "off", value: "sessions-panel" },
          { key: "context-panel", label: "Context panel", hint: contextPanel() ? "on" : "off", value: "context-panel" },
          { key: "billion-context", label: "Billion Context · next launch", hint: billionContext() ? "on" : "off",
            description: props.viaBili ? "This run: via bili" : "This run: direct", value: "billion-context" },
          { key: "codebase-memory", label: "Codebase Memory · next launch", hint: codebaseMemory() ? "on" : "off",
            description: props.withCodebaseMemory ? "This run: attached" : "This run: skipped", value: "codebase-memory" },
        ]
      case "keys":
        return KEY_ROWS.map(([key, label]) => ({ key, label: key, description: label, value: key }))
    }
  })

  const selectable = createMemo(() => rows().filter(r => !r.header))
  const selection = () => {
    const length = selectable().length
    return length === 0 ? 0 : Math.max(0, Math.min(selected(), length - 1))
  }
  const current = () => selectable()[selection()]
  // `selected` is an index into selectable(), so headers must never be counted.
  // The Theme tab has no ACP option; its current value is the live theme.
  const indexFor = (target: SettingsTab) => {
    const value = target === "theme" ? theme().name : option(target)?.currentValue
    const index = selectable().findIndex(row => row.value === value)
    return index >= 0 ? index : 0
  }
  // The dialog is newly mounted each time it opens, and the defer: true reset
  // below does not run on mount. Start on the current value now.
  setSelected(indexFor(props.tab))

  // Reset to the requested tab, cursor on the current value, whenever reopened.
  createEffect(
    on(
      () => props.resetKey,
      () => {
        setTab(props.tab)
        setApplied("")
        setSlideFrom(SETTINGS_TABS.indexOf(props.tab))
        setSliding(false)
        setSelected(indexFor(props.tab))
      },
      { defer: true },
    ),
  )

  // Keep the selected row in view inside the scrolling list window.
  let list: ScrollBoxRenderable | undefined
  createEffect(
    on(selection, () => {
      const row = current()
      if (row && list) list.scrollChildIntoView(row.key, { align: "nearest" })
    }),
  )

  // Live preview on the Theme tab; a cursor move re-colours the whole app.
  createEffect(
    on(
      () => (tab() === "theme" ? current()?.key : undefined),
      name => {
        if (name) setTheme(name)
      },
      { defer: true },
    ),
  )

  const move = (delta: number) => {
    const length = selectable().length
    if (length === 0) return
    setSelected(Math.max(0, Math.min(selection() + delta, length - 1)))
  }

  const goTab = (index: number) => {
    if (SETTINGS_TABS[index] === tab()) return
    const next = ((index % SETTINGS_TABS.length) + SETTINGS_TABS.length) % SETTINGS_TABS.length
    setSlideFrom(SETTINGS_TABS.indexOf(tab()))
    setSlideStartFrame(slideFrame())
    setSliding(true)
    setTab(SETTINGS_TABS[next])
    setApplied("")
    setSelected(indexFor(SETTINGS_TABS[next]))
  }

  const flash = (label: string, failed = false) => {
    setSaveError(failed)
    setFeedbackStart(feedbackFrame())
    setApplied(label)
  }

  const apply = () => {
    const row = current()
    if (!row) return
    switch (tab()) {
      case "model":
        void props.session.actions.setConfig("model", row.key)
        flash(row.label + " applied")
        return
      case "effort":
        void props.session.actions.setConfig("thought_level", row.key)
        flash(row.label + " applied")
        return
      case "mode":
        void props.session.actions.setConfig("mode", row.key)
        flash(row.label + " applied")
        return
      case "theme": {
        const ok = applyTheme(row.key)
        if (ok) setRestoreTheme(row.key)
        flash(ok ? row.label + " applied" : "Could not save theme", !ok)
        return
      }
      case "interface":
        if (row.key === "animations") {
          setAnimations(!animations())
          flash("Animations " + (animations() ? "on" : "off"))
        } else if (row.key === "sessions-panel") {
          setSessionPanel(!sessionPanel())
          flash("Sessions panel " + (sessionPanel() ? "on" : "off"))
        } else if (row.key === "context-panel") {
          setContextPanel(!contextPanel())
          flash("Context panel " + (contextPanel() ? "on" : "off"))
        } else if (row.key === "billion-context") {
          const on = !billionContext()
          if (setBillionContext(on)) flash(on ? "Next launch: via bili" : "Next launch: direct")
          else flash("Could not save launch preference", true)
        } else if (row.key === "codebase-memory") {
          const on = !codebaseMemory()
          if (setCodebaseMemory(on)) flash(on ? "Next launch: codebase-memory on" : "Next launch: codebase-memory off")
          else flash("Could not save launch preference", true)
        }
        return
      case "keys":
        return
    }
  }

  const close = () => {
    // A preview is not a choice: leaving without enter keeps the old theme.
    setTheme(restoreTheme())
    props.onClose()
  }

  useKeyboard(key => {
    if (!isPress(key)) return
    if (isEscape(key)) {
      key.preventDefault()
      close()
      return
    }
    if (key.name === "left" || key.name === "arrowleft") {
      key.preventDefault()
      goTab(SETTINGS_TABS.indexOf(tab()) - 1)
      return
    }
    if (key.name === "right" || key.name === "arrowright") {
      key.preventDefault()
      goTab(SETTINGS_TABS.indexOf(tab()) + 1)
      return
    }
    if (key.name === "tab") {
      key.preventDefault()
      goTab(SETTINGS_TABS.indexOf(tab()) + (key.shift ? -1 : 1))
      return
    }
    if (/^[1-6]$/.test(key.name) && !key.ctrl && !key.meta) {
      key.preventDefault()
      goTab(Number(key.name) - 1)
      return
    }
    if (isUp(key)) {
      key.preventDefault()
      move(-1)
      return
    }
    if (isDown(key)) {
      key.preventDefault()
      move(1)
      return
    }
    if (isEnter(key) || key.name === "space") {
      key.preventDefault()
      apply()
    }
  })

  const panelWidth = () => Math.min(96, Math.max(56, Math.round(dimensions().width * 0.9)))
  const panelHeight = () => Math.min(30, Math.max(16, Math.round(dimensions().height * 0.8)))
  // Rows the list gets: the panel minus border, padding, title, tabs, spacers, footer and notes.
  const listHeight = () => Math.max(3, panelHeight() - 13)
  const borderColor = () => mix(theme().border, theme().borderActive, easeOutCubic(entrance()))

  const slideProgress = () => {
    if (!sliding() || !animations()) return 1
    const t = Math.min(1, (slideFrame() - slideStartFrame()) / SLIDE_FRAMES)
    if (t >= 1) queueMicrotask(() => setSliding(false))
    return easeOutCubic(t)
  }
  /** Underline row: a heavy accent segment under the active tab over a faint rule. */
  const underlineColors = () => {
    const to = SETTINGS_TABS.indexOf(tab())
    const from = slideFrom()
    const k = slideProgress()
    const x = Math.round(tabStart(from) + (tabStart(to) - tabStart(from)) * k)
    const w = Math.round(tabWidth(from) + (tabWidth(to) - tabWidth(from)) * k)
    return Array.from({ length: STRIP_WIDTH }, (_, i) => (i >= x && i < x + w ? theme().accent : theme().border))
  }
  const underlineText = () => {
    const colors = underlineColors()
    return colors.map(c => (c === theme().accent ? "━" : "─")).join("")
  }
  const isCurrent = (row: Row) => option(tab())?.currentValue === row.value
  const markerColor = (row: Row) =>
    tab() === "mode" && isCurrent(row) ? modeColor(row.value) : isCurrent(row) ? theme().primary : theme().muted
  const active = (row: Row) => selectable()[selection()]?.key === row.key

  return (
    <box
      position="absolute"
      top={0}
      left={0}
      width="100%"
      height="100%"
      alignItems="center"
      justifyContent="center"
      zIndex={100}
      backgroundColor={mix(theme().bg, theme().panel, 0.25)}
    >
      <box
        width={panelWidth()}
        height={panelHeight()}
        maxHeight="100%"
        border
        borderStyle="rounded"
        borderColor={borderColor()}
        backgroundColor={theme().panel}
        paddingLeft={1}
        paddingRight={1}
        paddingTop={1}
        paddingBottom={0}
        flexDirection="column"
      >
        {/* Title */}
        <box height={1} flexDirection="row" alignItems="center" gap={1}>
          <ColorText text="◆" colors={gradient(theme().gradient, 1)} />
          <text fg={mix(theme().panel, theme().text, entrance())} wrapMode="none" flexShrink={0}>
            <strong>Settings</strong>
          </text>
          <box flexGrow={1} />
          <Show when={applied() && feedback() > 0}>
            <text fg={saveError() ? theme().error : theme().success} wrapMode="none" flexShrink={0}>
              {(saveError() ? "! " : "✓ ") + applied()}
            </text>
          </Show>
        </box>
        <box height={1} />

        {/* Tab strip */}
        <box height={1} flexDirection="row" gap={TAB_GAP} paddingLeft={1}>
          <For each={SETTINGS_TABS}>
            {name => (
              <text
                fg={tab() === name ? theme().primary : theme().muted}
                bg={tab() === name ? theme().element : undefined}
                wrapMode="none"
                flexShrink={0}
              >
                {` ${TAB_LABELS[name]} `}
              </text>
            )}
          </For>
        </box>
        <box height={1} flexDirection="row" paddingLeft={1}>
          <ColorText text={underlineText()} colors={underlineColors()} />
        </box>
        <box height={1} />

        {/* Content */}
        <Show
          when={rows().length > 0}
          fallback={
            <box flexGrow={1} justifyContent="center">
              <text fg={theme().muted} wrapMode="none">
                {tab() === "model" ? "agy has not sent the model list yet" : "No settings available yet"}
              </text>
            </box>
          }
        >
          <scrollbox
            ref={list}
            flexGrow={1}
            flexShrink={1}
            minHeight={3}
            verticalScrollbarOptions={{ visible: false }}
            horizontalScrollbarOptions={{ visible: false }}
          >
            <box flexDirection="column" paddingLeft={1} paddingRight={1}>
              <For each={rows()}>
                {row => (
                  <Show
                    when={!row.header}
                    fallback={
                      <text fg={theme().muted} wrapMode="none" flexShrink={1}>
                        <strong>{row.label}</strong>
                      </text>
                    }
                  >
                    <box
                      id={row.key}
                      onMouseUp={event => {
                        if (event.button !== 0) return
                        setSelected(selectable().findIndex(r => r.key === row.key))
                        apply()
                      }}
                      height={1}
                      flexDirection="row"
                      gap={1}
                      backgroundColor={active(row) ? theme().element : undefined}
                    >
                      <Show
                        when={tab() !== "keys"}
                        fallback={
                          <text fg={theme().primary} wrapMode="none" flexShrink={0}>
                            {row.label.padEnd(KEY_WIDTH)}
                          </text>
                        }
                      >
                        <text fg={markerColor(row)} wrapMode="none" flexShrink={0}>
                          {isCurrent(row) ? "●" : "○"}
                        </text>
                      </Show>
                      <Show when={tab() === "effort" && row.hint}>
                        <ColorText text={row.hint!} colors={gradient(theme().gradient, row.hint!.length)} />
                      </Show>
                      <Show
                        when={tab() !== "keys"}
                        fallback={
                          <text fg={theme().text} wrapMode="none" flexShrink={1}>
                            {row.description}
                          </text>
                        }
                      >
                        <text
                          fg={active(row) ? theme().text : theme().muted}
                          wrapMode="none"
                          flexShrink={1}
                        >
                          {row.label}
                        </text>
                      </Show>
                      <Show when={tab() === "theme"}>
                        <ColorText
                          text="██████"
                          colors={[
                            themes[row.key]?.primary ?? theme().primary,
                            themes[row.key]?.secondary ?? theme().secondary,
                            themes[row.key]?.accent ?? theme().accent,
                            themes[row.key]?.success ?? theme().success,
                            themes[row.key]?.warning ?? theme().warning,
                            themes[row.key]?.error ?? theme().error,
                          ]}
                        />
                        <ColorText
                          text={"█".repeat(12)}
                          colors={gradient(themes[row.key]?.gradient ?? theme().gradient, 12)}
                        />
                      </Show>
                      <Show when={tab() === "interface"}>
                        <text
                          fg={row.hint === "on" ? theme().success : theme().muted}
                          wrapMode="none"
                          flexShrink={0}
                        >
                          {row.hint === "on" ? "●━━ on" : "━━○ off"}
                        </text>
                      </Show>
                      <box flexGrow={1} />
                      <Show when={row.description && tab() !== "keys"}>
                        <text fg={theme().muted} wrapMode="none" flexShrink={1}>
                          {row.description}
                        </text>
                      </Show>
                      <Show
                        when={row.hint && tab() !== "theme" && tab() !== "effort" && tab() !== "interface"}
                      >
                        <text fg={theme().muted} wrapMode="none" flexShrink={0}>
                          {row.hint}
                        </text>
                      </Show>
                    </box>
                  </Show>
                )}
              </For>
            </box>
          </scrollbox>
          <Show when={selectable().length > listHeight()}>
            <text fg={theme().muted} wrapMode="none" flexShrink={0}>
              {`  ${selection() + 1}/${selectable().length}`}
            </text>
          </Show>
        </Show>

        <box height={1} />
        <text fg={theme().muted} wrapMode="none" flexShrink={0}>
          {"  ←/→ tabs · ↑/↓ move · enter apply · esc close"}
        </text>
        <Show when={tab() === "interface"}>
          <text fg={theme().muted} wrapMode="none" flexShrink={0}>
            {current()?.key === "billion-context"
              ? "  bili proxies model requests and stores history locally."
              : current()?.key === "codebase-memory"
                ? "  Passes codebase-memory-mcp to agy over ACP on session start."
                : `  Sessions: ${SESSIONS_MIN_COLUMNS}+ cols · Context: ${CONTEXT_MIN_COLUMNS}+ in chat`}
          </text>
        </Show>
      </box>
    </box>
  )
}
