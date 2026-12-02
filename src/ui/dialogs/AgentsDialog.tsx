// Native Antigravity agent manager. A small, keyboard-first dialog:
// list mode shows local definitions with their scope/role and a startup hint;
// Add (or create=true) opens a short form. Saving writes Markdown only — it
// never starts a session, switches the current process or changes the ACP
// connection. The hint 'agy-tui --agent <id>' is informational.
import { For, Show, createMemo, createSignal, type Accessor } from "solid-js"
import { useKeyboard, useTerminalDimensions } from "@opentui/solid"
import type { TextareaRenderable } from "@opentui/core"
import {
  type AgentDefinition,
  type AgentDraft,
  type AgentRole,
  type AgentScope,
  type AgentTier,
  AGENT_TIERS,
  canBePrimary,
  listAgents,
  saveAgentDefinition,
  startupHint,
  validateDraft,
} from "../../agents"
import { easeOutCubic, mix, useEntrance } from "../anim"
import { isDown, isEnter, isEscape, isPress, isUp } from "../keys"
import { clipColumns } from "../text"
import { theme } from "../theme"

const SCOPES: AgentScope[] = ["workspace", "global"]
const ROLES: AgentRole[] = ["primary", "subagent", "both"]
const ROLE_LABEL: Record<AgentDefinition["role"], string> = {
  primary: "primary",
  subagent: "subagent",
  both: "both roles",
  disabled: "disabled",
}

const SCOPE_LABEL: Record<AgentScope, string> = {
  workspace: "workspace",
  global: "global",
}

/** Optional: keep the entrance fade; it freezes when animations are off. */
function useBorder() {
  const entrance = useEntrance(160)
  return () => mix(theme().border, theme().borderActive, easeOutCubic(entrance()))
}

export function AgentsDialog(props: {
  cwd: string
  home?: string
  create?: boolean
  onClose: () => void
}) {
  const dimensions = useTerminalDimensions()
  const borderColor = useBorder()

  // List state
  const [agents, setAgents] = createSignal<AgentDefinition[]>([])
  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal("")
  const [selected, setSelected] = createSignal(0)
  const [status, setStatus] = createSignal("")

  // Form state
  const [editing, setEditing] = createSignal(!!props.create)
  const [scope, setScope] = createSignal<AgentScope>("workspace")
  const [role, setRole] = createSignal<AgentRole>("both")
  const [model, setModel] = createSignal<AgentTier>("inherit")
  // 0 id, 1 description, 2 body, 3 scope, 4 role, 5 model, 6 Save, 7 Cancel
  const [field, setField] = createSignal(0)
  const [saving, setSaving] = createSignal(false)
  const [inlineError, setInlineError] = createSignal("")
  let bodyArea: TextareaRenderable | undefined
  let idInput: TextareaRenderable | undefined
  let descriptionInput: TextareaRenderable | undefined
  // OpenTUI inputs own their buffers. Read them on Save rather than reapplying
  // value props on keystrokes, which would also reset cursor and selection.
  const draft = (): AgentDraft => ({
    id: idInput?.plainText ?? "",
    description: descriptionInput?.plainText ?? "",
    body: bodyArea?.plainText ?? "",
    role: role(),
    model: model(),
  })
  const clearError = () => { if (inlineError()) setInlineError("") }
  const panelWidth = () => Math.min(76, Math.max(1, dimensions().width - 2))
  const panelHeight = () => Math.min(editing() ? 20 : 18, dimensions().height >= 16 ? dimensions().height - 2 : dimensions().height)
  const width = () => Math.max(1, panelWidth() - 4)
  const roomy = () => panelHeight() >= 16
  const windowSize = () => Math.max(1, panelHeight() - (roomy() ? 9 : 7))

  const refresh = async () => {
    setLoading(true)
    setLoadError("")
    try {
      setAgents(await listAgents({ cwd: props.cwd, home: props.home }))
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error))
    } finally {
      setLoading(false)
    }
  }
  void refresh()

  const selection = () => {
    const length = agents().length
    return length === 0 ? 0 : Math.max(0, Math.min(selected(), length - 1))
  }
  const current = () => agents()[selection()]
  const start = () => {
    const count = windowSize()
    return Math.max(0, Math.min(selection() - Math.floor(count / 2), agents().length - count))
  }
  const rows = createMemo(() => agents().map((a, i) => ({ a, i })).slice(start(), start() + windowSize()))

  const move = (delta: number) => {
    const length = agents().length
    if (length === 0) return
    setSelected(Math.max(0, Math.min(selection() + delta, length - 1)))
  }

  const nextField = (delta: number) => setField(f => (f + delta + 8) % 8)

  const openForm = () => {
    setStatus("")
    setScope("workspace")
    setRole("both")
    setModel("inherit")
    setField(0)
    setInlineError("")
    setEditing(true)
  }

  const cancel = () => {
    if (saving()) return
    if (props.create) props.onClose()
    else setEditing(false)
  }

  const save = async () => {
    if (saving() || panelHeight() < 12) return
    const content = draft()
    const error = validateDraft(content, agents())
    if (error) {
      setInlineError(error)
      return
    }
    setSaving(true)
    setInlineError("")
    try {
      const saved = await saveAgentDefinition(content, scope(), { cwd: props.cwd, home: props.home })
      await refresh()
      setSelected(Math.max(0, agents().findIndex(agent => agent.id === saved.id)))
      const dir = saved.scope === "workspace" ? ".agents/agents" : "~/.gemini/config/agents"
      setStatus(`Saved ${dir}/${saved.id}.md`)
      setEditing(false)
    } catch (error) {
      setInlineError(error instanceof Error ? error.message : String(error))
    } finally {
      setSaving(false)
    }
  }

  const hint = (agent: AgentDefinition) => canBePrimary(agent.role) ? startupHint(agent.id)
    : agent.role === "subagent" ? "Available for delegation by Antigravity" : "Disabled in both roles"
  const rotate = <T,>(list: readonly T[], value: T, step: number) => list[(list.indexOf(value) + step + list.length) % list.length]

  useKeyboard(key => {
    if (!isPress(key) || key.defaultPrevented) return
    if (saving()) {
      key.preventDefault()
      return
    }
    if (isEscape(key)) {
      key.preventDefault()
      if (editing()) cancel()
      else props.onClose()
      return
    }
    if (key.name === "a" && !key.ctrl && !key.meta && !editing()) {
      key.preventDefault()
      openForm()
      return
    }

    if (editing()) {
      if (panelHeight() < 12) return
      if (key.ctrl && key.name === "s") {
        key.preventDefault()
        void save()
        return
      }
      if (key.ctrl || key.meta || key.super || key.option) return
      if (key.name === "tab") {
        key.preventDefault()
        nextField(key.shift ? -1 : 1)
        return
      }
      if (field() === 2) return // instructions editor handles Enter and arrows
      if (isEnter(key)) {
        key.preventDefault()
        if (field() === 6) void save()
        else if (field() === 7) cancel()
        else nextField(1)
        return
      }
      if (isUp(key)) {
        key.preventDefault()
        nextField(-1)
        return
      }
      if (isDown(key)) {
        key.preventDefault()
        nextField(1)
        return
      }
      if (field() >= 3 && field() <= 5 && (key.name === "left" || key.name === "right")) {
        key.preventDefault()
        const step = key.name === "right" ? 1 : -1
        if (field() === 3) setScope(rotate(SCOPES, scope(), step))
        else if (field() === 4) setRole(rotate(ROLES, role(), step))
        else setModel(rotate(AGENT_TIERS, model(), step))
      }
      return
    }

    if (isUp(key) || isDown(key)) {
      key.preventDefault()
      move(isUp(key) ? -1 : 1)
      setStatus("")
      return
    }
    if (isEnter(key)) {
      key.preventDefault()
      if (!current()) openForm()
    }
  })

  const active = (index: number) => field() === index

  const fieldLabel = (index: number) => active(index) ? theme().primary : theme().muted
  const options = <T extends string,>(index: number, label: string, values: readonly T[], selectedValue: () => T, set: (value: T) => void) => (
    <box flexDirection="row" gap={1} height={1} flexShrink={0}>
      <text fg={fieldLabel(index)} wrapMode="none" flexShrink={0}>{label}</text>
      <For each={values}>{value => (
        <text fg={selectedValue() === value ? theme().primary : theme().muted} wrapMode="none" flexShrink={0} selectable={false}
          onMouseUp={event => {
            if (event.button === 0 && !saving()) {
              setField(index)
              set(value)
            }
          }}>
          {selectedValue() === value ? `[${value}]` : value}
        </text>
      )}</For>
    </box>
  )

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
        maxWidth="100%"
        maxHeight="100%"
        border
        borderStyle="rounded"
        borderColor={borderColor()}
        backgroundColor={theme().panel}
        paddingLeft={1}
        paddingRight={1}
        paddingTop={roomy() ? 1 : 0}
        flexDirection="column"
        overflow="hidden"
        >
        <box height={1} flexDirection="row" alignItems="center" gap={1} flexShrink={0}>
          <text fg={theme().text} wrapMode="none" height={1} flexShrink={0}>
            <strong>{editing() ? "New agent" : "Agents"}</strong>
          </text>
          <box flexGrow={1} />
          <Show when={!editing()}>
            <text fg={theme().primary} wrapMode="none" flexShrink={0} selectable={false} onMouseUp={event => {
              if (event.button === 0) openForm()
            }}>{"+ Add agent"}</text>
          </Show>
        </box>
        <Show when={roomy()}><box height={1} flexShrink={0} /></Show>

        <Show
          when={editing()}
          fallback={
            <>
              <Show when={loading() || loadError() || agents().length === 0}>
                <text fg={loadError() ? theme().error : theme().muted} wrapMode="none" flexShrink={0}>
                  {clipColumns(loading() ? "Loading local agents…" : loadError() || "No local agent definitions yet.", width())}
                </text>
              </Show>
              <For each={rows()}>
                {row => {
                  const meta = `${SCOPE_LABEL[row.a.scope]} · ${ROLE_LABEL[row.a.role]}`
                  const name = () => clipColumns(row.a.id, width() - 3 - (width() >= 35 ? Bun.stringWidth(meta) + 2 : 0))
                  return (
                    <box height={1} flexDirection="row" paddingLeft={1} flexShrink={0}
                      backgroundColor={row.i === selection() ? theme().element : undefined}
                      onMouseUp={event => {
                        if (event.button === 0) {
                          setSelected(row.i)
                          setStatus("")
                        }
                      }}>
                      <text fg={theme().text} wrapMode="none" flexShrink={0} selectable={false}>
                        {row.i === selection() ? "▸ " : "  "}{name()}
                      </text>
                      <box flexGrow={1} minWidth={0} />
                      <Show when={width() >= 35}>
                        <text fg={theme().muted} wrapMode="none" flexShrink={0} selectable={false}>{meta}</text>
                      </Show>
                    </box>
                  )
                }}
              </For>
              <box flexGrow={1} minHeight={0} />
              <Show when={status()}>
                <text fg={theme().success} wrapMode="none" flexShrink={0}>
                  {clipColumns(status(), width())}
                </text>
              </Show>
              <Show when={current()}>{(agent: Accessor<AgentDefinition>) => (
                <>
                  <text fg={theme().muted} wrapMode="none" flexShrink={0}>{clipColumns(agent().description, width())}</text>
                  <text fg={theme().text} wrapMode="none" flexShrink={0}>{clipColumns(hint(agent()), width())}</text>
                </>
              )}</Show>
              <text fg={theme().muted} wrapMode="none" flexShrink={0}>
                {clipColumns("a add · ↑/↓ select · esc close", width())}
              </text>
            </>
          }
        >
          <Show when={panelHeight() < 12}>
            <text fg={theme().muted} wrapMode="none">{clipColumns("Enlarge terminal to edit · esc close", width())}</text>
          </Show>
          <box flexGrow={1} minHeight={0} flexDirection="column" visible={panelHeight() >= 12}>
            <box height={1} flexDirection="row" flexShrink={0}>
              <text fg={fieldLabel(0)} wrapMode="none" flexShrink={0}>Name        </text>
              <input ref={element => { idInput = element }} focused={active(0) && panelHeight() >= 12}
                flexGrow={1} minWidth={0} placeholder="my-agent" placeholderColor={theme().muted}
                backgroundColor={theme().panel} textColor={theme().text} onInput={clearError}
                onMouseDown={() => { if (!saving()) setField(0) }} />
            </box>
            <box height={1} flexDirection="row" flexShrink={0}>
              <text fg={fieldLabel(1)} wrapMode="none" flexShrink={0}>Description </text>
              <input ref={element => { descriptionInput = element }} focused={active(1) && panelHeight() >= 12}
                flexGrow={1} minWidth={0} placeholder="What this agent does" placeholderColor={theme().muted}
                backgroundColor={theme().panel} textColor={theme().text} onInput={clearError}
                onMouseDown={() => { if (!saving()) setField(1) }} />
            </box>
            <Show when={roomy()}><box height={1} flexShrink={0} /></Show>
            <text fg={fieldLabel(2)} wrapMode="none" flexShrink={0}>Instructions</text>
            <textarea ref={element => { bodyArea = element }} focused={active(2) && panelHeight() >= 12}
              flexGrow={1} minHeight={1} width="100%" wrapMode="word"
              placeholder="Markdown instructions for the agent…" placeholderColor={theme().muted}
              backgroundColor={theme().element} focusedBackgroundColor={theme().element}
              textColor={theme().text} focusedTextColor={theme().text} onContentChange={clearError}
              onMouseDown={() => { if (!saving()) setField(2) }}
              keyBindings={[
                { name: "return", action: "newline" },
                { name: "return", shift: true, action: "newline" },
                { name: "linefeed", action: "newline" },
              ]} />
            <Show when={roomy()}><box height={1} flexShrink={0} /></Show>
            {options(3, "Scope", SCOPES, scope, setScope)}
            {options(4, "Role ", ROLES, role, setRole)}
            {options(5, "Model", AGENT_TIERS, model, setModel)}
            <Show when={inlineError()}>
              <text fg={theme().error} wrapMode="none" flexShrink={0}>{clipColumns(inlineError(), width())}</text>
            </Show>
            <box height={1} flexDirection="row" flexShrink={0} gap={2}>
              <text fg={active(6) ? theme().text : theme().primary} bg={active(6) ? theme().element : undefined}
                wrapMode="none" flexShrink={0} selectable={false} onMouseUp={event => { if (event.button === 0) void save() }}>
                {saving() ? "Saving…" : "[Save]"}
              </text>
              <text fg={fieldLabel(7)} bg={active(7) ? theme().element : undefined} wrapMode="none" flexShrink={0} selectable={false}
                onMouseUp={event => { if (event.button === 0) cancel() }}>{"Cancel"}</text>
              <box flexGrow={1} />
              <Show when={roomy() && width() >= 48}>
                <text fg={theme().muted} wrapMode="none" flexShrink={0}>tab next · ←/→ change · ctrl+s save</text>
              </Show>
            </box>
          </box>
        </Show>
      </box>
    </box>
  )
}
