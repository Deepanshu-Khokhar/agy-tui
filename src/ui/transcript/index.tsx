// Transcript blocks: user panel, streamed markdown, thoughts, tool cards,
// plans and notices. Colors come from the theme; motion stops with animations.
import { For, Show, createMemo, createSignal, type Accessor } from "solid-js"
import { SyntaxStyle } from "@opentui/core"
import { useRenderer, useTerminalDimensions } from "@opentui/solid"
import type { ToolCallUpdate, ToolKind, ToolStatus } from "../../acp/types"
import type { Session } from "../../state/session"
import type { TranscriptItem } from "../../state/store"
import type { TurnStats } from "../../state/turn-stats"
import { SPINNERS, mix, spinner, useFrame } from "../anim"
import { modeColor } from "../StatusBar"
import { theme, type ColorToken, type Theme } from "../theme"
import { formatDuration, formatTurnNumber } from "../turn-format"
import { unifiedDiff } from "./diff"
import {
  cleanCommandOutput,
  contentText,
  lastLines,
  relativePath,
} from "./format"

const STATUS_GLYPH: Record<ToolStatus, string> = {
  pending: "○",
  in_progress: "◌",
  completed: "✓",
  failed: "✗",
}

const STATUS_COLOR: Record<ToolStatus, ColorToken> = {
  pending: "warning",
  in_progress: "warning",
  completed: "success",
  failed: "error",
}

const KIND_ICON: Record<ToolKind, string> = {
  edit: "✎",
  read: "→",
  execute: "$",
  search: "⌕",
  fetch: "⇣",
  delete: "✗",
  move: "⇄",
  think: "✻",
  other: "•",
}

type Item = TranscriptItem
type AssistantItem = Extract<Item, { kind: "assistant" }>
type ThoughtItem = Extract<Item, { kind: "thought" }>
type ToolItem = Extract<Item, { kind: "tool" }>
type PlanItem = Extract<Item, { kind: "plan" }>
type NoticeItem = Extract<Item, { kind: "notice" }>
type SyntaxOwner = Parameters<typeof SyntaxStyle.fromStyles>[1]

const syntaxCache = new WeakMap<object, Map<string, SyntaxStyle>>()

function syntaxFor(owner: SyntaxOwner, t: Theme): SyntaxStyle {
  let byTheme = syntaxCache.get(owner)
  if (!byTheme) {
    byTheme = new Map()
    syntaxCache.set(owner, byTheme)
  }
  const cached = byTheme.get(t.name)
  if (cached) return cached

  const style = SyntaxStyle.fromStyles(
    {
      default: { fg: t.text },
      "markup.heading": { fg: t.primary, bold: true },
      "markup.strong": { fg: t.text, bold: true },
      "markup.italic": { fg: t.text, italic: true },
      "markup.list": { fg: t.secondary },
      "markup.quote": { fg: t.muted, italic: true },
      "markup.strikethrough": { fg: t.muted, strikethrough: true },
      "markup.raw": { fg: t.accent },
      "markup.link": { fg: t.info, underline: true },
      "markup.link.label": { fg: t.info },
      conceal: { fg: t.muted },
      comment: { fg: t.muted, italic: true },
      keyword: { fg: t.primary },
      string: { fg: t.success },
      number: { fg: t.accent },
      "function": { fg: t.secondary },
      type: { fg: t.info },
      variable: { fg: t.text },
      operator: { fg: t.muted },
    },
    owner,
  )
  byTheme.set(t.name, style)
  return style
}

function useSyntaxStyle(): Accessor<SyntaxStyle> {
  const renderer = useRenderer()
  return createMemo(() => syntaxFor(renderer.nativeScene.resourceContext, theme()))
}

function filetypeOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1)
  const dot = name.lastIndexOf(".")
  return dot === -1 ? "txt" : name.slice(dot + 1).toLowerCase()
}

function relativeLocation(tool: ToolCallUpdate, cwd: string): string | undefined {
  const location = tool.locations?.[0]
  if (!location) return undefined
  const path = relativePath(location.path, cwd)
  return location.line === undefined ? path : `${path}:${location.line}`
}

function UserBlock(props: { item: Item & { kind: "user" }; inset: number; color: string }) {
  return (
    <box
      flexDirection="column"
      backgroundColor={mix(theme().bg, theme().panel, 0.5)}
      border={["left"]}
      borderStyle="heavy"
      borderColor={props.color}
      paddingLeft={props.inset - 1}
      paddingRight={props.inset}
      paddingTop={props.inset >= 3 ? 1 : 0}
      paddingBottom={props.inset >= 3 ? 1 : 0}
    >
      <text fg={theme().text} wrapMode="word" flexShrink={1}>
        {props.item.text}
      </text>
    </box>
  )
}

function AssistantBlock(props: { item: AssistantItem; streaming: boolean; syntax: Accessor<SyntaxStyle> }) {
  return (
    <markdown content={props.item.text} syntaxStyle={props.syntax()} streaming={props.streaming} fg={theme().text} />
  )
}

function ThoughtBlock(props: { item: ThoughtItem; streaming: boolean }) {
  const [open, setOpen] = createSignal(false)
  const expanded = () => props.streaming || open()
  return (
    <box flexDirection="column">
      <text fg={theme().muted} wrapMode="none" selectable={false} onMouseUp={event => {
        if (event.button === 0 && !props.streaming) setOpen(value => !value)
      }}>
        {props.streaming ? "Thinking…" : expanded() ? "− 1 thought" : "+ 1 thought"}
      </text>
      <Show when={expanded()}>
        <text fg={theme().muted} wrapMode="word"><i>{props.item.text.trim()}</i></text>
      </Show>
    </box>
  )
}

function ToolCard(props: { item: ToolItem; cwd: string; syntax: Accessor<SyntaxStyle> }) {
  const tool = () => props.item.tool
  const status = (): ToolStatus => tool().status ?? "pending"
  const running = () => status() === "pending" || status() === "in_progress"
  const frame = useFrame(10, running)
  const glyph = () => (running() ? spinner(SPINNERS.dots, frame()) : STATUS_GLYPH[status()])
  const kind = (): ToolKind => tool().kind ?? "other"
  const title = () => tool().title ?? tool().name ?? "tool"
  const exitCode = () => {
    const explicit = tool().rawOutput?.exit_code
    if (typeof explicit === "number") return explicit
    const output = tool().rawOutput?.output
    if (typeof output !== "string") return undefined
    const match = /^Command exited with code (-?\d+)\.?$/m.exec(output)
    return match ? Number(match[1]) : undefined
  }

  const diffContent = () =>
    tool().content?.find((c): c is Extract<typeof c, { type: "diff" }> => c.type === "diff")

  const unified = createMemo(() => {
    const diff = diffContent()
    return diff ? unifiedDiff(diff.path, diff.oldText, diff.newText) : ""
  })
  const diffPath = createMemo(() => diffContent()?.path ?? "")

  const commandOutput = createMemo(() => {
    if (kind() !== "execute") return undefined
    const raw = tool().rawOutput?.output
    const fromRaw = typeof raw === "string" ? raw : undefined
    const fromContent = (tool().content ?? [])
      .map(contentText)
      .find((text): text is string => typeof text === "string" && text.length > 0)
    const text = fromRaw ?? fromContent
    if (!text) return undefined
    return lastLines(cleanCommandOutput(text), 12)
  })

  const location = createMemo(() => relativeLocation(tool(), props.cwd))
  const exitSuffix = () => {
    const code = exitCode()
    return code !== undefined && code !== 0 ? ` · exit ${code}` : ""
  }

  return (
    <box
      flexDirection="column"
      backgroundColor={theme().panel}
      border={["left"]}
      borderColor={theme()[STATUS_COLOR[status()]]}
      paddingLeft={1}
      paddingRight={1}
    >
      <box flexDirection="row">
        <text fg={theme()[STATUS_COLOR[status()]]} flexShrink={0}>
          {glyph()}{" "}
        </text>
        <text fg={theme().secondary} flexShrink={0}>
          {KIND_ICON[kind()]}{" "}
        </text>
        <text fg={theme().text} flexShrink={1} wrapMode="word">
          {title()}
          {exitSuffix()}
        </text>
      </box>

      <Show when={diffContent()}>
        <box paddingTop={0}>
          <diff
            diff={unified()}
            view="unified"
            filetype={filetypeOf(diffPath())}
            syntaxStyle={props.syntax()}
            fg={theme().text}
            addedBg={theme().diffAddBg}
            addedContentBg={theme().diffAddBg}
            removedBg={theme().diffDelBg}
            removedContentBg={theme().diffDelBg}
            addedSignColor={theme().diffAdd}
            removedSignColor={theme().diffDel}
            lineNumberBg={theme().panel}
            addedLineNumberBg={theme().diffAddBg}
            removedLineNumberBg={theme().diffDelBg}
          />
        </box>
      </Show>

      <Show when={!diffContent() && commandOutput()}>
        <box flexDirection="row" backgroundColor={theme().element}>
          <text fg={theme().muted} flexShrink={0} wrapMode="none">
            $ 
          </text>
          <text fg={theme().text} flexShrink={1} wrapMode="word">
            {commandOutput()}
          </text>
        </box>
      </Show>

      <Show when={!diffContent() && kind() !== "execute" && location()}>
        <text fg={theme().muted} wrapMode="word" flexShrink={1}>
          {location()}
        </text>
      </Show>
    </box>
  )
}

const PLAN_PULSE = ["◐", "◓", "◑", "◒"]

function planMarker(status: string, frame = 0): string {
  if (status === "completed") return "✓"
  if (status === "in_progress") return spinner(PLAN_PULSE, frame)
  return "○"
}

function PlanBlock(props: { item: PlanItem }) {
  const entries = () => props.item.entries
  const done = () => entries().filter(entry => entry.status === "completed").length
  const total = () => entries().length
  const frame = useFrame(8, () => entries().some(entry => entry.status === "in_progress"))
  const cells = () => {
    const count = total() === 0 ? 0 : Math.round((done() / total()) * 10)
    return "▰".repeat(count) + "▱".repeat(10 - count)
  }
  const colorFor = (status: string): ColorToken =>
    status === "completed" ? "success" : status === "in_progress" ? "warning" : "muted"
  return (
    <box flexDirection="column" border={["left"]} borderColor={theme().borderActive} paddingLeft={1}>
      <box flexDirection="row" flexShrink={0}>
        <text fg={theme().primary}>Plan </text>
        <text fg={theme().muted}>{done()}/{total()} </text>
        <text fg={theme().success} wrapMode="none">
          {cells()}
        </text>
      </box>
      <For each={entries()}>
        {entry => (
          <box flexDirection="row">
            <text fg={theme()[colorFor(entry.status)]} flexShrink={0}>
              {planMarker(entry.status, frame())}{" "}
            </text>
            <text fg={entry.status === "pending" ? theme().muted : theme().text} flexShrink={1} wrapMode="word">
              {entry.content}
            </text>
          </box>
        )}
      </For>
    </box>
  )
}

function NoticeBlock(props: { item: NoticeItem }) {
  const error = () => props.item.tone === "error"
  return (
    <box flexDirection="row">
      <text fg={error() ? theme().error : theme().muted} flexShrink={0}>
        {error() ? "✗ " : "ℹ "}
      </text>
      <text fg={error() ? theme().error : theme().muted} wrapMode="word" flexShrink={1}>
        {props.item.text}
      </text>
    </box>
  )
}

/** Keep each label with its number when the column narrows. All rates are per turn. */
function TurnFooter(props: { stats: TurnStats }) {
  const parts = createMemo(() => {
    const s = props.stats
    return [
      `Turn ${formatDuration(s.durationMs)}`,
      ...(s.firstTextMs !== null ? [`first text ${formatDuration(s.firstTextMs)}`] : []),
      ...(s.usage?.outputTokens != null ? [`${formatTurnNumber(s.usage.outputTokens)} out`] : []),
      ...(s.outputPerSecond !== null ? [`${formatTurnNumber(s.outputPerSecond)} tok/s avg`] : []),
      s.cacheHitPercent !== null ? `${formatTurnNumber(s.cacheHitPercent)}% cache hit` : "cache hit n/a",
    ]
  })
  return (
    <box flexDirection="row" flexWrap="wrap" columnGap={2}>
      <For each={parts()}>{part => <text fg={theme().muted} wrapMode="word">{part}</text>}</For>
    </box>
  )
}

function TranscriptItemView(props: {
  item: Exclude<Item, { kind: "user" }>
  last: boolean
  busy: boolean
  cwd: string
  syntax: Accessor<SyntaxStyle>
}) {
  switch (props.item.kind) {
    case "assistant":
      return (
        <AssistantBlock
          item={props.item}
          streaming={props.busy && props.last}
          syntax={props.syntax}
        />
      )
    case "thought":
      return <ThoughtBlock item={props.item} streaming={props.busy && props.last} />
    case "tool":
      return <ToolCard item={props.item} cwd={props.cwd} syntax={props.syntax} />
    case "plan":
      return <PlanBlock item={props.item} />
    case "notice":
      return <NoticeBlock item={props.item} />
    case "turn_stats":
      return <TurnFooter stats={props.item.stats} />
  }
}

export function Transcript(props: { session: Session; width?: number }) {
  const syntax = useSyntaxStyle()
  const dimensions = useTerminalDimensions()
  const items = () => props.session.state.items
  const busy = () => props.session.state.status === "busy"
  const inset = () => (props.width ?? dimensions().width) >= 54 ? 3 : 1
  const color = () => modeColor(props.session.configValue("mode"))

  return (
    <scrollbox width="100%" minHeight={0} flexGrow={1} scrollX={false} stickyScroll stickyStart="bottom"
      verticalScrollbarOptions={{ trackOptions: { foregroundColor: theme().border, backgroundColor: theme().bg } }}>
      <box flexDirection="column" gap={1}>
        <For each={items()}>
          {(item, index) => item.kind === "user"
            ? <UserBlock item={item} inset={inset()} color={color()} />
            : (
              <box flexDirection="column" paddingLeft={inset()} paddingRight={inset()}>
                <TranscriptItemView item={item} last={index() === items().length - 1} busy={busy()}
                  cwd={props.session.state.cwd} syntax={syntax} />
              </box>
            )}
        </For>
      </box>
    </scrollbox>
  )
}
