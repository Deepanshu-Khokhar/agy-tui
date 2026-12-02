// Theme tokens. Components must take every color from `theme()`; never hard-code hex values.
import { createSignal } from "solid-js"
import { savePrefs } from "./prefs"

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
  /** Brand gradient stops, left to right: ASCII art, logo, accents. 3 colors. */
  gradient: string[]
}

/** Theme keys that hold a single color. */
export type ColorToken = Exclude<keyof Theme, "name" | "gradient">

export const themes: Record<string, Theme> = {
  forest: {
    name: "forest",
    bg: "#101f1a",
    panel: "#192e25",
    element: "#243d31",
    border: "#3a5142",
    borderActive: "#c4cc96",
    text: "#d1d8ad",
    muted: "#94a680",
    primary: "#f2826d",
    secondary: "#adc4d0",
    accent: "#8fc6a9",
    success: "#91c490",
    warning: "#efd381",
    error: "#ffa093",
    info: "#9bc3ca",
    diffAdd: "#a8d1a1",
    diffAddBg: "#203a2a",
    diffDel: "#ffb3a8",
    diffDelBg: "#3b2625",
    gradient: ["#879b76", "#a8b58a", "#c7cf9c"],
  },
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
    gradient: ["#4c8dff", "#a77bff", "#2ed3b7"],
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
    gradient: ["#fab283", "#e06c75", "#9d7cd8"],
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
    gradient: ["#cba6f7", "#f5c2e7", "#89b4fa"],
  },
  tokyonight: {
    name: "tokyonight",
    bg: "#1a1b26",
    panel: "#16161e",
    element: "#292e42",
    border: "#3b4261",
    borderActive: "#7aa2f7",
    text: "#c0caf5",
    muted: "#737aa2",
    primary: "#7aa2f7",
    secondary: "#bb9af7",
    accent: "#7dcfff",
    success: "#9ece6a",
    warning: "#e0af68",
    error: "#f7768e",
    info: "#2ac3de",
    diffAdd: "#9ece6a",
    diffAddBg: "#1f2d24",
    diffDel: "#f7768e",
    diffDelBg: "#2d1f27",
    gradient: ["#7aa2f7", "#bb9af7", "#ff9e64"],
  },
  dracula: {
    name: "dracula",
    bg: "#21222c",
    panel: "#282a36",
    element: "#343746",
    border: "#44475a",
    borderActive: "#bd93f9",
    text: "#f8f8f2",
    muted: "#7d82a8",
    primary: "#bd93f9",
    secondary: "#ff79c6",
    accent: "#8be9fd",
    success: "#50fa7b",
    warning: "#f1fa8c",
    error: "#ff5555",
    info: "#8be9fd",
    diffAdd: "#50fa7b",
    diffAddBg: "#1e3326",
    diffDel: "#ff5555",
    diffDelBg: "#3a1f25",
    gradient: ["#ff79c6", "#bd93f9", "#8be9fd"],
  },
  gruvbox: {
    name: "gruvbox",
    bg: "#1d2021",
    panel: "#282828",
    element: "#3c3836",
    border: "#504945",
    borderActive: "#fabd2f",
    text: "#ebdbb2",
    muted: "#928374",
    primary: "#fabd2f",
    secondary: "#d3869b",
    accent: "#8ec07c",
    success: "#b8bb26",
    warning: "#fe8019",
    error: "#fb4934",
    info: "#83a598",
    diffAdd: "#b8bb26",
    diffAddBg: "#2a2e1c",
    diffDel: "#fb4934",
    diffDelBg: "#3a1e1a",
    gradient: ["#fb4934", "#fabd2f", "#8ec07c"],
  },
  nord: {
    name: "nord",
    bg: "#2e3440",
    panel: "#3b4252",
    element: "#434c5e",
    border: "#4c566a",
    borderActive: "#88c0d0",
    text: "#eceff4",
    muted: "#8a93a6",
    primary: "#88c0d0",
    secondary: "#b48ead",
    accent: "#8fbcbb",
    success: "#a3be8c",
    warning: "#ebcb8b",
    error: "#bf616a",
    info: "#81a1c1",
    diffAdd: "#a3be8c",
    diffAddBg: "#344038",
    diffDel: "#bf616a",
    diffDelBg: "#45363d",
    gradient: ["#5e81ac", "#88c0d0", "#a3be8c"],
  },
  rosepine: {
    name: "rosepine",
    bg: "#191724",
    panel: "#1f1d2e",
    element: "#26233a",
    border: "#403d52",
    borderActive: "#ebbcba",
    text: "#e0def4",
    muted: "#6e6a86",
    primary: "#ebbcba",
    secondary: "#c4a7e7",
    accent: "#9ccfd8",
    success: "#31748f",
    warning: "#f6c177",
    error: "#eb6f92",
    info: "#9ccfd8",
    diffAdd: "#9ccfd8",
    diffAddBg: "#1d2a30",
    diffDel: "#eb6f92",
    diffDelBg: "#2f1d2a",
    gradient: ["#eb6f92", "#ebbcba", "#c4a7e7"],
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
    gradient: ["#2563eb", "#7c3aed", "#0d9488"],
  },
}

const [current, setCurrent] = createSignal<Theme>(themes.forest)
export const theme = current
export const setTheme = (name: string) => {
  if (!Object.hasOwn(themes, name)) return false
  const t = themes[name]
  if (t) setCurrent(t)
  return !!t
}

/** Switch theme and remember it for the next start. */
export const applyTheme = (name: string) => {
  const ok = setTheme(name)
  if (ok) savePrefs({ theme: name })
  return ok
}
