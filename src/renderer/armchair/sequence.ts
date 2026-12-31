/** Which chair clip takes her from where she is to the rest asked for. */

import type { ReactionMarkId } from "../../contract";
import { type ArmchairRest, CHAIR_CLIP } from "./presentation";

/** Where she is once the clip in hand ends: out of the chair, just sat, or at a rest. */
export type ArmchairPose = "up" | "sat" | ArmchairRest;

export interface ArmchairStep {
  clip: string;
  arrives: ArmchairPose;
  /** Crossfade when the clip starts out of a loop; after a one-shot the clips join. */
  fadeMs: number;
  mark?: ReactionMarkId;
}

/** The loop that holds her at each rest. */
export const REST_LOOP: Record<ArmchairRest, string> = {
  watch: CHAIR_CLIP.watch,
  light_doze: CHAIR_CLIP.dozeLight,
  deep_doze: CHAIR_CLIP.dozeDeep,
};

const standUp = (fadeMs: number): ArmchairStep => ({
  clip: CHAIR_CLIP.standUp,
  arrives: "up",
  fadeMs,
});

/** The next one-shot from `at` toward `rest` (null: out of the chair), or null when none is needed. */
export function armchairStep(at: ArmchairPose, rest: ArmchairRest | null): ArmchairStep | null {
  switch (at) {
    case "up":
      return rest && { clip: CHAIR_CLIP.sitDown, arrives: "sat", fadeMs: 500 };
    case "sat":
      return rest ? { clip: CHAIR_CLIP.watchIn, arrives: "watch", fadeMs: 400 } : standUp(400);
    case "watch":
      if (rest === null) return standUp(400);
      if (rest === "watch") return null;
      return { clip: CHAIR_CLIP.dozeInLight, arrives: "light_doze", fadeMs: 400 };
    case "light_doze":
      if (rest === null) return standUp(500);
      if (rest === "light_doze") return null;
      if (rest === "deep_doze") {
        return { clip: CHAIR_CLIP.dozeInDeep, arrives: "deep_doze", fadeMs: 500 };
      }
      return { clip: CHAIR_CLIP.wakeLight, arrives: "watch", fadeMs: 400, mark: "exclamation" };
    case "deep_doze":
      // Waking from a deep doze passes through watching, also on the way out.
      if (rest === "deep_doze") return null;
      return { clip: CHAIR_CLIP.wakeDeep, arrives: "watch", fadeMs: 400 };
  }
}
