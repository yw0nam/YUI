/** The face held over a wake: from the light doze as the light wake opens her eyes, from the deep doze once the deep wake reaches the watch rest. */

import type { EmotionId } from "../../contract";
import type { RenderEmotionSignal } from "../expression/emotion-resolver";
import type { FaceLease, FaceLeases } from "../expression/face-leases";

const WAKE_FACES: Record<
  "light" | "deep",
  { signal(id: EmotionId): RenderEmotionSignal; holdS: number; revealMs: number }
> = {
  // Starts at 0.2 s of `chair_wake_01`; the hold ends at 2 s, where a wake by a turn moves her to the watching pose.
  light: { signal: (id) => ({ id }), holdS: 1.8, revealMs: 400 },
  deep: {
    signal: (id) => ({ id, variant: 0, transition_ms: 0 }),
    holdS: 3.5,
    revealMs: 2000,
  },
};
const WAKE_FACE_CUT_MS = 250;

export interface WakeFace {
  /** Shows the face over the rest, releasing any lease before it. */
  hold(depth: "light" | "deep", emotion: EmotionId): void;
  /** Advances the hold by `dt` while the clip she is in plays live. */
  step(dt: number, clipLive: boolean): void;
  /** Gives the face back now, revealing the rest over `revealMs`. */
  release(revealMs?: number): void;
}

export function createWakeFace(expression: Pick<FaceLeases, "showIfResting">): WakeFace {
  let held: { lease: FaceLease; remainingS: number; revealMs: number } | null = null;

  function release(revealMs: number = WAKE_FACE_CUT_MS): void {
    const lease = held?.lease;
    held = null;
    lease?.release(revealMs);
  }

  return {
    hold(depth, emotion) {
      release();
      const { signal, holdS, revealMs } = WAKE_FACES[depth];
      const lease = expression.showIfResting(signal(emotion));
      if (lease) held = { lease, remainingS: holdS, revealMs };
    },
    step(dt, clipLive) {
      if (!held || !clipLive) return;
      held.remainingS -= dt;
      if (held.remainingS <= 0) release(held.revealMs);
    },
    release,
  };
}
