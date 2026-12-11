/** Gaze target selection for the held tool panel. */

import type * as THREE from "three";
import type { ToolPanelHandle } from "./panel-art";
import type { ToolPanelPhase } from "./sequence";

/** Returns the held panel's world centre while she pulls, taps, or holds it, else null. */
export function selectPanelGazeTarget(opts: {
  reducedMotion: boolean;
  exiting: boolean;
  phase: ToolPanelPhase;
  heldPanel: ToolPanelHandle | null;
}): THREE.Vector3 | null {
  if (opts.reducedMotion || opts.exiting || !opts.heldPanel?.group.visible) return null;
  if (opts.phase === "pulling" || opts.phase === "tapping" || opts.phase === "holding") {
    return opts.heldPanel.group.position;
  }
  return null;
}
