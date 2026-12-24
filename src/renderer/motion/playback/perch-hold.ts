/** Held-posture suppression and baseline rules. */
import type { MotionKind, MotionSignal } from "../../../contract";
import type { PinController } from "../../pin-controller";
import type { RootPoint } from "../clip/recenter-root-motion";
import type { RenderMotionSignal } from "./motion-controller";

/** A posture something holds her in, the non-state clip ids its holder lets through, and where they play. */
export interface HeldPosture {
  posture: "sitting" | "peeking";
  admitted: ReadonlySet<string>;
  rootAt?: RootPoint;
}

const NOTHING_ADMITTED: ReadonlySet<string> = new Set();

/** The posture a window pin holds, or null; a peek admits nothing. */
export function pinnedPosture(
  pins: Pick<PinController, "isPerched" | "isPeeking">,
  admittedWhileSitting: ReadonlySet<string>,
): HeldPosture | null {
  if (pins.isPerched()) return { posture: "sitting", admitted: admittedWhileSitting };
  if (pins.isPeeking()) return { posture: "peeking", admitted: NOTHING_ADMITTED };
  return null;
}

/** A held posture ignores idle returns and every non-state motion its holder does not admit. */
export function suppressWhileHeld(
  requested: MotionSignal | null,
  held: boolean,
  kindOf: (id: string) => MotionKind | undefined,
  admitted: ReadonlySet<string>,
): boolean {
  if (!held) return false;
  if (requested === null) return true;
  return !admitted.has(requested.id) && kindOf(requested.id) !== "state";
}

/** A held posture restores its last state motion instead of the ambient baseline. */
export function baselineWhileHeld(
  held: boolean,
  lastState: RenderMotionSignal | null,
  baseline: string,
): RenderMotionSignal {
  return held && lastState ? lastState : { id: baseline };
}
