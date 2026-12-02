// Theme tokens. Components must take every color from `theme()`; never hard-code hex values.
import { createSignal } from "solid-js"

export interface Theme {
  name: string
  bg: string
  panel: string // raised surface: prompt box, dialogs, tool cards
  element: string // selected row, hover
  border: string
  borderActive: string
  text: string
  muted: string
  primary: string // brand accent
  secondary: string
  accent: string
  success: string
  warning: string
  error: string
  info: string
  diffAdd: string
  diffAddBg: string
  diffDel: string
  diffDelBg: string
}

export const themes: Record<string, Theme> = {
  antigravity: {
    name: "antigravity",
    bg: "#0b0e14",
    panel: "#131822",
    element: "#1c2331",
    border: "#262f40",
    borderActive: "#4c8dff",
    text: "#e3e8f2",
    muted: "#7a8599",
    primary: "#4c8dff",
    secondary: "#a77bff",
    accent: "#2ed3b7",
    success: "#4ade80",
    warning: "#fbbf24",
    error: "#f87171",
    info: "#60a5fa",
    diffAdd: "#86efac",
    diffAddBg: "#10291c",
    diffDel: "#fca5a5",
    diffDelBg: "#2e1416",
  },
  opencode: {
    name: "opencode",
    bg: "#0a0a0a",
    panel: "#141414",
    element: "#1e1e1e",
    border: "#2a2a2a",
    borderActive: "#fab283",
    text: "#eeeeee",
    muted: "#808080",
    primary: "#fab283",
    secondary: "#5c9cf5",
    accent: "#9d7cd8",
    success: "#7fd88f",
    warning: "#f5a742",
    error: "#e06c75",
    info: "#56b6c2",
    diffAdd: "#7fd88f",
    diffAddBg: "#14261a",
    diffDel: "#e06c75",
    diffDelBg: "#2b1619",
  },
  catppuccin: {
    name: "catppuccin",
    bg: "#1e1e2e",
    panel: "#181825",
    element: "#313244",
    border: "#45475a",
    borderActive: "#cba6f7",
    text: "#cdd6f4",
    muted: "#7f849c",
    primary: "#cba6f7",
    secondary: "#89b4fa",
    accent: "#94e2d5",
    success: "#a6e3a1",
    warning: "#f9e2af",
    error: "#f38ba8",
    info: "#89dceb",
    diffAdd: "#a6e3a1",
    diffAddBg: "#24312b",
    diffDel: "#f38ba8",
    diffDelBg: "#3a2533",
  },
  light: {
    name: "light",
    bg: "#fbfbfd",
    panel: "#f1f2f6",
    element: "#e4e7ee",
    border: "#d4d8e1",
    borderActive: "#2563eb",
    text: "#1b1f29",
    muted: "#6b7280",
    primary: "#2563eb",
    secondary: "#7c3aed",
    accent: "#0d9488",
    success: "#15803d",
    warning: "#b45309",
    error: "#b91c1c",
    info: "#0369a1",
    diffAdd: "#166534",
    diffAddBg: "#dcfce7",
    diffDel: "#991b1b",
    diffDelBg: "#fee2e2",
  },
}

const [current, setCurrent] = createSignal<Theme>(themes.antigravity)
export const theme = current
export const setTheme = (name: string) => {
  const t = themes[name]
  if (t) setCurrent(t)
  return !!t
}
