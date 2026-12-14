/** Gaze target selection for the held tool panel. */

import type * as THREE from "three";
import type { ToolPanelHandle } from "./panel-art";
import { PUZZLED_BEAT_ENDS, PUZZLED_FRAMES, SOLVED_FRAMES, type ToolClipId } from "./presentation";
import type { ToolPanelPhase } from "./sequence";

/** Frames of the puzzled loop where she looks at the panel; the two head tilts look away. */
const PUZZLED_GAZE_WINDOWS: readonly (readonly [number, number])[] = [
  [0, PUZZLED_BEAT_ENDS[0]],
  [PUZZLED_BEAT_ENDS[1], PUZZLED_BEAT_ENDS[2]],
  [200, PUZZLED_FRAMES],
];
/** Frames of tool_solved where she looks at the panel; the bulb and hands-on-hips beats look away. */
const SOLVED_GAZE_WINDOWS: readonly (readonly [number, number])[] = [
  [40, 132],
  [174, SOLVED_FRAMES],
];

function inWindows(frame: number, windows: readonly (readonly [number, number])[]): boolean {
  return windows.some(([from, to]) => frame >= from && frame < to);
}

/** Returns the user while her speech is owed, else the held panel's world centre while she looks at it, else null. */
export function selectPanelGazeTarget(opts: {
  reducedMotion: boolean;
  exiting: boolean;
  lookAtListener: boolean;
  listener: THREE.Vector3;
  phase: ToolPanelPhase;
  clip: ToolClipId | null;
  frame: number;
  heldPanel: ToolPanelHandle | null;
}): THREE.Vector3 | null {
  if (opts.reducedMotion || opts.exiting) return null;
  if (opts.lookAtListener) return opts.listener;
  if (!opts.heldPanel?.group.visible) return null;
  if (opts.phase === "pulling" || opts.phase === "tapping") {
    return opts.heldPanel.group.position;
  }
  if (opts.phase === "puzzled" && opts.clip === "tool_puzzled") {
    return inWindows(opts.frame, PUZZLED_GAZE_WINDOWS) ? opts.heldPanel.group.position : null;
  }
  if (opts.phase === "solving" && opts.clip === "tool_solved") {
    return inWindows(opts.frame, SOLVED_GAZE_WINDOWS) ? opts.heldPanel.group.position : null;
  }
  return null;
}
