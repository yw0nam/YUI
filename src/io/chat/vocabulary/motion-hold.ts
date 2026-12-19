/** The posture hold rule: when the body's pose keeps motion and drops a cue's motion_id. */
import type { Posture } from "../../../contract";

/** A held posture that keeps her base motion and drops a cue's motion_id. */
export type MotionHold = "sitting" | "peeking";

/** The pose holding motion, or null when the posture is free. */
export function motionHoldOf(posture: Posture): MotionHold | null {
  return posture.state === "sitting" || posture.state === "peeking" ? posture.state : null;
}

/**
 * Subscribes to posture changes and calls `onChange` when the hold enters, leaves or
 * switches between sitting and peeking. Returns the unsubscribe function.
 */
export function watchMotionHold(deps: {
  getPosture: () => Posture;
  onPosture: (listener: (posture: Posture) => void) => () => void;
  onChange: () => void;
}): () => void {
  let held = motionHoldOf(deps.getPosture());
  return deps.onPosture((posture) => {
    const next = motionHoldOf(posture);
    if (next === held) return;
    held = next;
    deps.onChange();
  });
}
