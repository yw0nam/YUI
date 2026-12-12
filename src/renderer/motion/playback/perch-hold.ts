/** Held-posture suppression and baseline rules. */
import type { MotionKind, MotionSignal } from "../../../contract";
import type { RenderMotionSignal } from "./motion-controller";

/** A held posture ignores idle returns and non-state motion requests. */
export function suppressWhileHeld(
  requested: MotionSignal | null,
  held: boolean,
  kindOf: (id: string) => MotionKind | undefined,
): boolean {
  return held && (requested === null || kindOf(requested.id) !== "state");
}

/** A held posture restores its last state motion instead of the ambient baseline. */
export function baselineWhileHeld(
  held: boolean,
  lastState: RenderMotionSignal | null,
  baseline: string,
): RenderMotionSignal {
  return held && lastState ? lastState : { id: baseline };
}
