// Right-hand session panel: identity, current model/effort/mode, context gauge,
// last turn usage and the full model list. Every line is clipped to the width.
import { For, Show, createMemo } from "solid-js"
import type { Session } from "../state/session"
import { SPINNERS, gradient, sample, spinner, useFrame } from "./anim"
import { ColorText } from "./Gradient"
import { configOption, currentName, effortLevel, effortMeter, modelFamily } from "./config"
import { clipPath, shortenHome } from "./Header"
import { formatContext, modeColor } from "./StatusBar"
import { theme } from "./theme"

const FAMILY_LABEL: Record<string, string> = {
  gemini: "Gemini",
  claude: "Claude",
  gpt: "GPT",
  other: "Other",
}

export function Sidebar(props: { session: Session; width: number }) {
  const frame = useFrame(12, () => props.session.state.status === "busy")
  const state = () => props.session.state
  const inner = () => Math.max(4, props.width - 4)
  // Trim every line to the pane width; wrapMode none keeps flex from reflowing.
  const fit = (text: string) => text.slice(0, Math.max(1, props.width - 2))
  const section = (text: string) => ` ${text} `.slice(0, Math.max(1, props.width - 2))

  const modelOption = createMemo(() => configOption(state(), "model"))
  const currentModel = () => currentName(state(), "model")
  const effort = () => effortLevel(state())
  const effortName = () => currentName(state(), "thought_level")
  const mode = () => state().config.find(c => c.id === "mode")?.currentValue
  const modeName = () => currentName(state(), "mode") ?? "Default"
  const context = () => state().context
  const usage = () => state().lastUsage

  const contextColor = (pct: number) => sample([theme().success, theme().warning, theme().error], pct)
  const filledCells = () => {
    const { used, size } = context()
    if (!size) return 0
    return Math.min(inner(), Math.max(0, Math.round((used / size) * inner())))
  }
  const contextBar = () => "█".repeat(filledCells()) + "░".repeat(inner() - filledCells())
  const contextColors = () => {
    const fill = contextColor(Math.min(1, context().used / Math.max(1, context().size)))
    return Array.from({ length: inner() }, (_, i) => (i < filledCells() ? fill : theme().border))
  }

  return (
    <box
      width={props.width}
      flexShrink={0}
      flexDirection="column"
      backgroundColor={theme().panel}
      border={["left"]}
      borderColor={theme().border}
      paddingLeft={1}
      paddingRight={1}
      paddingTop={1}
      paddingBottom={1}
      gap={1}
      overflow="hidden"
    >
      {/* Wordmark */}
      <box flexDirection="column" flexShrink={0}>
        <box height={1} flexDirection="row" gap={1}>
          <ColorText text="◆ agy" colors={gradient(theme().gradient, 5)} />
          <box flexGrow={1} />
          <text fg={theme().muted} wrapMode="none" flexShrink={0}>
            {fit(state().agentVersion).slice(0, 10)}
          </text>
        </box>
        <Show when={state().status === "busy"}>
          <text fg={theme().accent} wrapMode="none" flexShrink={0}>
            {fit(spinner(SPINNERS.bars, frame()) + " working")}
          </text>
        </Show>
      </box>

      {/* Session */}
      <box flexDirection="column" flexShrink={0}>
        <text fg={theme().muted} wrapMode="none" flexShrink={0}>
          {section("SESSION")}
        </text>
        <text fg={theme().text} wrapMode="none" flexShrink={0}>
          <strong>{fit(state().title || "New session")}</strong>
        </text>
        <text fg={theme().muted} wrapMode="none" flexShrink={0}>
          {fit(clipPath(shortenHome(state().cwd), inner()))}
        </text>
      </box>

      {/* Model, effort and mode in one block */}
      <box flexDirection="column" flexShrink={0}>
        <text fg={theme().muted} wrapMode="none" flexShrink={0}>
          {section("NOW")}
        </text>
        <box height={1} flexDirection="row" gap={1} flexShrink={0}>
          <text fg={theme().text} wrapMode="none" flexShrink={1}>
            <strong>{fit(currentModel() ?? "—")}</strong>
          </text>
          <box flexGrow={1} />
          <text fg={theme().muted} wrapMode="none" flexShrink={0}>
            {FAMILY_LABEL[modelFamily(modelOption()?.currentValue ?? "")] ?? ""}
          </text>
        </box>
        <box height={1} flexDirection="row" gap={1} flexShrink={0}>
          <text fg={theme().muted} wrapMode="none" flexShrink={0}>
            {"effort"}
          </text>
          <ColorText
            text={effortMeter(effort().level, effort().count)}
            colors={gradient(theme().gradient, Math.max(1, effort().count))}
          />
          <text fg={theme().text} wrapMode="none" flexShrink={0}>
            {effortName() ?? "—"}
          </text>
        </box>
        <box height={1} flexDirection="row" gap={1} flexShrink={0}>
          <text fg={theme().muted} wrapMode="none" flexShrink={0}>
            {"mode  "}
          </text>
          <text fg={modeColor(mode())} wrapMode="none" flexShrink={0}>
            {"● " + modeName()}
          </text>
        </box>
      </box>

      {/* Context gauge */}
      <Show when={context().size > 0}>
        <box flexDirection="column" flexShrink={0}>
          <text fg={theme().muted} wrapMode="none" flexShrink={0}>
            {section("CONTEXT")}
          </text>
          <ColorText text={contextBar()} colors={contextColors()} />
          <text fg={theme().muted} wrapMode="none" flexShrink={0}>
            {fit(formatContext(context().used, context().size) ?? "")}
          </text>
        </box>
      </Show>

      {/* Last turn usage */}
      <Show when={usage()}>
        <box flexDirection="column" flexShrink={0}>
          <text fg={theme().muted} wrapMode="none" flexShrink={0}>
            {section("LAST TURN")}
          </text>
          <text fg={theme().text} wrapMode="none" flexShrink={0}>
            {fit(`in ${usage()!.inputTokens}  out ${usage()!.outputTokens}  thought ${usage()!.thoughtTokens ?? 0}`)}
          </text>
        </box>
      </Show>

      {/* All models, current one highlighted */}
      <box flexDirection="column" flexShrink={0}>
        <text fg={theme().muted} wrapMode="none" flexShrink={0}>
          {section("MODELS")}
        </text>
        <For each={modelOption()?.options ?? []}>
          {item => (
            <text
              fg={item.value === modelOption()?.currentValue ? theme().text : theme().muted}
              wrapMode="none"
              flexShrink={0}
            >
              {fit((item.value === modelOption()?.currentValue ? "● " : "· ") + item.name)}
            </text>
          )}
        </For>
      </box>

      <box flexGrow={1} flexShrink={1} />

      <text fg={theme().muted} wrapMode="none" flexShrink={0}>
        {fit("ctrl+s settings · ctrl+b hide")}
      </text>
    </box>
  )
}
