/** YUI's own windows a push targets, classified once from their Tauri labels. */

import type { WindowPushWindow } from "../../../../contract";

export type OwnWindowKind = "settings" | "threads";

const WINDOW_NAMES: Record<OwnWindowKind, WindowPushWindow> = {
  settings: "Settings",
  threads: "Threads",
};

/** The own window family a Tauri label names, or null outside the push's own windows. */
export function ownWindowOf(label: string): OwnWindowKind | null {
  if (label === "threads") return "threads";
  if (label === "settings" || label.startsWith("settings-")) return "settings";
  return null;
}

/** Settings stays wholly on its monitor's work area; Threads may leave half off screen. */
export function staysWholeOnScreen(label: string): boolean {
  return ownWindowOf(label) === "settings";
}

/** The body-fact window name of an own window label, or null outside the push's own windows. */
export function pushWindowOf(label: string): WindowPushWindow | null {
  const kind = ownWindowOf(label);
  return kind === null ? null : WINDOW_NAMES[kind];
}
