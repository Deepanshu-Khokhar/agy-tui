// Column geometry shared by the shell and the components inside the main column.
import type { Accessor } from "solid-js"
import { sidebar } from "./prefs"

/** The sidebar shows only when the terminal is at least this wide. */
export const SIDEBAR_MIN_COLUMNS = 110
export const SIDEBAR_WIDTH = 36

export const sidebarVisible = (columns: number): boolean => sidebar() && columns >= SIDEBAR_MIN_COLUMNS

/** Width of the main column (header, transcript, prompt, status bar) for a terminal width. */
export function mainWidth(dimensions: Accessor<{ width: number }>): number {
  const width = dimensions().width
  return sidebarVisible(width) ? width - SIDEBAR_WIDTH : width
}
