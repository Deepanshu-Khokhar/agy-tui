// Generic centered list dialog with a filter box. Used for the command palette,
// config pickers, themes and sessions so they all behave the same way.
import { For, Show, createEffect, createMemo, createSignal, on } from "solid-js"
import { useKeyboard, useTerminalDimensions } from "@opentui/solid"
import { easeOutCubic, gradient, mix, useEntrance } from "../anim"
import { ColorText } from "../Gradient"
import { isDown, isEnter, isEscape, isPress, isUp } from "../keys"
import { theme } from "../theme"

export interface SelectItem {
  id: string
  label: string
  description?: string
  hint?: string
}

const WINDOW = 9

const defaultFilter = (item: SelectItem, query: string): boolean => {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return (
    item.label.toLowerCase().includes(q) ||
    (item.description?.toLowerCase().includes(q) ?? false) ||
    (item.hint?.toLowerCase().includes(q) ?? false)
  )
}

export function SelectDialog(props: {
  title: string
  items: SelectItem[]
  placeholder?: string
  emptyText?: string
  footer?: string
  resetKey?: string
  filter?: (item: SelectItem, query: string) => boolean
  onSelect: (item: SelectItem) => void
  onClose: () => void
}) {
  const [query, setQuery] = createSignal("")
  const [selected, setSelected] = createSignal(0)
  const dimensions = useTerminalDimensions()
  const windowSize = () => Math.max(1, Math.min(WINDOW, dimensions().height - 9))
  const entrance = useEntrance(160)

  createEffect(
    on(
      () => props.resetKey,
      () => {
        setQuery("")
        setSelected(0)
      },
      { defer: true },
    ),
  )

  const filtered = createMemo(() => {
    const match = props.filter ?? defaultFilter
    return props.items.filter(item => match(item, query()))
  })

  const selection = () => {
    const length = filtered().length
    return length === 0 ? 0 : Math.max(0, Math.min(selected(), length - 1))
  }

  const start = () => {
    const length = filtered().length
    if (length <= windowSize()) return 0
    return Math.max(0, Math.min(selection() - Math.floor(windowSize() / 2), length - windowSize()))
  }

  const rows = createMemo(() =>
    filtered().slice(start(), start() + windowSize()).map((item, i) => ({ item, index: start() + i })),
  )

  const move = (delta: number) => {
    const length = filtered().length
    if (length === 0) return
    setSelected(Math.max(0, Math.min(selection() + delta, length - 1)))
  }

  useKeyboard(key => {
    if (!isPress(key)) return
    if (isEscape(key)) {
      key.preventDefault()
      props.onClose()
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
    if (isEnter(key) && !key.shift) {
      key.preventDefault()
      const item = filtered()[selection()]
      if (item) props.onSelect(item)
    }
  })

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
    >
      <box
        width={Math.min(dimensions().width, 80, Math.max(40, Math.round(dimensions().width * 0.75)))}
        backgroundColor={theme().panel}
        borderStyle="rounded"
        borderColor={mix(theme().border, theme().borderActive, easeOutCubic(entrance()))}
        flexDirection="column"
        padding={1}
      >
        <box height={1} flexDirection="row" paddingLeft={1} flexShrink={0}>
          <ColorText text="◆" colors={gradient(theme().gradient, 1)} />
          <text fg={theme().text} wrapMode="none">
            {"  "}
            <strong>{props.title}</strong>
          </text>
        </box>
        <box height={1} flexDirection="row" flexShrink={0}>
          <text fg={theme().primary} wrapMode="none" flexShrink={0}>
            {"❯ "}
          </text>
          <input
            focused
            flexGrow={1}
            minWidth={0}
            value={query()}
            placeholder={props.placeholder ?? "Type to filter…"}
            placeholderColor={theme().muted}
            backgroundColor={theme().panel}
            textColor={theme().text}
            onInput={value => { setQuery(value); setSelected(0) }}
          />
        </box>
        <box height={1} flexShrink={0} overflow="hidden">
          <text fg={theme().border} wrapMode="none">
            {"─".repeat(200)}
          </text>
        </box>
        <Show
          when={filtered().length > 0}
          fallback={
            <text fg={theme().muted} wrapMode="none">
              {props.emptyText ?? "No matches"}
            </text>
          }
        >
          <For each={rows()}>
            {row => (
              <box
                height={1}
                flexDirection="row"
                paddingLeft={1}
                paddingRight={1}
                overflow="hidden"
                onMouseUp={event => { if (event.button === 0) props.onSelect(row.item) }}
                backgroundColor={row.index === selection() ? theme().element : undefined}
              >
                <text fg={row.index === selection() ? theme().primary : theme().muted} wrapMode="none" flexShrink={0}>
                  {row.index === selection() ? "▸ " : "  "}
                </text>
                <text fg={theme().text} wrapMode="none" truncate flexShrink={1}>
                  {row.item.label}
                </text>
                <Show when={row.item.description}>
                  <text fg={theme().muted} wrapMode="none" flexShrink={1}>
                    {"  "}
                    {row.item.description}
                  </text>
                </Show>
                <box flexGrow={1} minWidth={0} />
                <Show when={row.item.hint}>
                  <text fg={theme().muted} wrapMode="none" flexShrink={0}>
                    {"  "}
                    {row.item.hint}
                  </text>
                </Show>
              </box>
            )}
          </For>
        </Show>
        <box height={1} flexShrink={0} />
        <box height={1} flexDirection="row" flexShrink={0}>
          <text fg={theme().muted} wrapMode="none" flexShrink={0}>
            {props.footer ?? "↑/↓ move · enter select · esc close"}
          </text>
          <box flexGrow={1} minWidth={0} />
          <text fg={theme().muted} wrapMode="none" flexShrink={0}>
            {filtered().length ? `${selection() + 1}/${filtered().length}` : "0/0"}
          </text>
        </box>
      </box>
    </box>
  )
}
