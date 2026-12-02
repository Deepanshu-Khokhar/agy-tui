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

/** Compact logo for short or narrow terminals (34 columns, 3 rows). */
export const COMPACT_LOGO = [
  "  ▄▀▀▄   ▄▀▀▄   ▄▀▀▄      · · ·  ",
  "  █  █   █  █   █  █   ·   ◜ ◠ ◝  ",
  "  ▀▀▀▀   ▀▀▀▀   ▀▀▀▀      · · ·  ",
] as const

/** Positions of the orbiting dot for the full logo, clockwise from the left. */
export const ORBIT: ReadonlyArray<readonly [number, number]> = [
  [1, 4], [1, 3], [2, 2], [3, 1], [5, 1], [7, 1], [9, 2],
  [10, 3], [11, 4], [11, 5], [11, 6], [10, 7], [9, 8], [7, 8],
  [5, 8], [3, 8], [2, 7], [1, 6], [1, 5],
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
