import { For, Show, createMemo, type Accessor } from "solid-js"
import { SyntaxStyle } from "@opentui/core"
import { useRenderer } from "@opentui/solid"
import type { ToolCallUpdate, ToolKind, ToolStatus } from "../../acp/types"
import type { Session } from "../../state/session"
import type { TranscriptItem } from "../../state/store"
import { theme, type ColorToken, type Theme } from "../theme"
import { unifiedDiff } from "./diff"
import {
  cleanCommandOutput,
  contentText,
  lastLines,
  relativePath,
  thoughtPreview,
} from "./format"

const STATUS_GLYPH: Record<ToolStatus, string> = {
  pending: "◌",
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

// @opentui/solid types `span` without TextNodeOptions (no fg/bg) and its
// reconciler stringifies a text's `content` prop, so colored runs are separate
// text renderables in a row.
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

function planMarker(status: string): string {
  if (status === "completed") return "[x]"
  if (status === "in_progress") return "[~]"
  return "[ ]"
}

function UserBlock(props: { item: Item & { kind: "user" } }) {
  return (
    <box
      flexDirection="column"
      backgroundColor={theme().panel}
      border={["left"]}
      borderColor={theme().primary}
      paddingLeft={1}
      paddingRight={1}
    >
      <text fg={theme().text} wrapMode="word">
        {props.item.text}
      </text>
    </box>
  )
}

function AssistantBlock(props: { item: AssistantItem; streaming: boolean; syntax: Accessor<SyntaxStyle> }) {
  return (
    <markdown
      content={props.item.text}
      syntaxStyle={props.syntax()}
      streaming={props.streaming}
      fg={theme().text}
    />
  )
}

function ThoughtBlock(props: { item: ThoughtItem; expanded: boolean }) {
  return (
    <Show
      when={props.expanded}
      fallback={
        <text fg={theme().muted} wrapMode="word">
          <i>Thinking: {thoughtPreview(props.item.text)}</i>
        </text>
      }
    >
      <text fg={theme().muted} wrapMode="word">
        <i>{props.item.text.trim()}</i>
      </text>
    </Show>
  )
}

function ToolCard(props: { item: ToolItem; cwd: string; syntax: Accessor<SyntaxStyle> }) {
  const tool = () => props.item.tool
  const status = (): ToolStatus => tool().status ?? "pending"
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
    <box flexDirection="column" backgroundColor={theme().panel} marginLeft={1} paddingLeft={1} paddingRight={1}>
      <box flexDirection="row">
        <text fg={theme()[STATUS_COLOR[status()]]}>{STATUS_GLYPH[status()]} </text>
        <text fg={theme().muted}>{KIND_ICON[kind()]} </text>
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
        <text fg={theme().muted} wrapMode="word">
          {commandOutput()}
        </text>
      </Show>

      <Show when={!diffContent() && kind() !== "execute" && location()}>
        <text fg={theme().muted} wrapMode="word">
          {location()}
        </text>
      </Show>
    </box>
  )
}

function PlanBlock(props: { item: PlanItem }) {
  return (
    <box flexDirection="column">
      <text fg={theme().muted}>Plan</text>
      <For each={props.item.entries}>
        {entry => (
          <box flexDirection="row">
            <text fg={entry.status === "completed" ? theme().success : theme().muted}>
              {planMarker(entry.status)}{" "}
            </text>
            <text fg={theme().text} flexShrink={1} wrapMode="word">
              {entry.content}
            </text>
          </box>
        )}
      </For>
    </box>
  )
}

function NoticeBlock(props: { item: NoticeItem }) {
  return (
    <text fg={props.item.tone === "error" ? theme().error : theme().muted} wrapMode="word">
      ! {props.item.text}
    </text>
  )
}

function TranscriptItemView(props: {
  item: Item
  last: boolean
  busy: boolean
  cwd: string
  syntax: Accessor<SyntaxStyle>
}) {
  switch (props.item.kind) {
    case "user":
      return <UserBlock item={props.item} />
    case "assistant":
      return (
        <AssistantBlock
          item={props.item}
          streaming={props.busy && props.last}
          syntax={props.syntax}
        />
      )
    case "thought":
      return <ThoughtBlock item={props.item} expanded={props.busy && props.last} />
    case "tool":
      return <ToolCard item={props.item} cwd={props.cwd} syntax={props.syntax} />
    case "plan":
      return <PlanBlock item={props.item} />
    case "notice":
      return <NoticeBlock item={props.item} />
  }
}

export function Transcript(props: { session: Session }) {
  const syntax = useSyntaxStyle()
  const items = () => props.session.state.items
  const busy = () => props.session.state.status === "busy"

  return (
    <scrollbox flexGrow={1} stickyScroll stickyStart="bottom" paddingLeft={2} paddingRight={2}>
      <box flexDirection="column" gap={1}>
        <For each={items()}>
          {(item, index) => (
            <TranscriptItemView
              item={item}
              last={index() === items().length - 1}
              busy={busy()}
              cwd={props.session.state.cwd}
              syntax={syntax}
            />
          )}
        </For>
      </box>
    </scrollbox>
  )
}