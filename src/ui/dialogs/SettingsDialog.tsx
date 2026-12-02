// Tabbed settings: every model, effort level, mode, theme and interface
// preference in one place. STUB: owned by the "settings" worker.
import { useKeyboard } from "@opentui/solid"
import type { Session } from "../../state/session"
import { isEscape, isPress } from "../keys"
import { theme } from "../theme"

export const SETTINGS_TABS = ["model", "effort", "mode", "theme", "interface", "keys"] as const
export type SettingsTab = (typeof SETTINGS_TABS)[number]

export function SettingsDialog(props: {
  session: Session
  tab: SettingsTab
  /** Changes each time the dialog is opened; reset local state when it changes. */
  resetKey: string
  onClose: () => void
}) {
  useKeyboard(key => {
    if (isPress(key) && isEscape(key)) {
      key.preventDefault()
      props.onClose()
    }
  })
  return (
    <box position="absolute" top={0} left={0} width="100%" height="100%" alignItems="center" justifyContent="center" zIndex={100}>
      <box width="70%" border borderColor={theme().borderActive} backgroundColor={theme().panel} title="Settings" padding={1}>
        <text fg={theme().text}>Settings: {props.tab}</text>
      </box>
    </box>
  )
}
