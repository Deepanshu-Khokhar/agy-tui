// Hand-drawn ASCII art for the antigravity wordmark and its orbit. Every line
// in a set is the same width so a horizontal gradient stays aligned.

/** Full logo: block letters inside a dotted orbit (44 columns, 9 rows). */
export const LOGO = [
  "             ·······················             ",
  "      ········                     ········       ",
  "   ···██████        ████████    ██      ██····    ",
  " ···        ██    ██      ██    ██      ██   ···   ",
  " ·    ████████    ██      ██    ██      ██     ·   ",
  " ···██      ██      ████████      ████████   ···   ",
  "   ·██·     ██            ██            ██····    ",
  "      ██████··      ██████        ██████···       ",
  "             ·······················             ",
] as const

/** Compact logo for short or narrow terminals: "AGY" in half blocks beside a small planet. */
export const COMPACT_LOGO = [
  "▄▀█ █▀▀ █▄█   ◜◠◝",
  "█▀█ █▄█  █    ◟◡◞",
] as const

/** Sparse stars around the wordmark: [column, row, phase], row 0 = above. */
export const STARS: ReadonlyArray<readonly [number, number, number]> = [
  [7, 0, 0],
  [14, 0, 2.1],
  [2, 1, 4.2],
  [20, 1, 1.3],
]

export const TIPS = [
  "Type / to browse every command, or ctrl+p for the palette.",
  "ctrl+s opens settings: model, effort, mode, theme and keys.",
  "Switch models on the fly with ctrl+s without losing this session.",
  "tab cycles permission modes; shift+tab steps back.",
  "ctrl+t changes the thinking effort, from Low to Extra.",
  "esc interrupts a running turn at any time.",
  "ctrl+l lists your sessions; ctrl+n starts a fresh one.",
  "ctrl+b toggles the sidebar; /animations quiets the motion.",
] as const
