/** The lingering drowsy face held after the deep wake finishes into the watch rest. */

import type { FaceLease, FaceLeases } from "../expression/face-leases";

const WAKE_DROWSY_HOLD_S = 3.5;
const WAKE_DROWSY_REVEAL_MS = 2000;
const WAKE_DROWSY_CUT_MS = 250;

export interface WakeFace {
  /** Shows the drowsy face over the rest, releasing any lease before it. */
  hold(): void;
  /** Advances the hold by `dt` while the watching rest plays live. */
  step(dt: number, watchingLive: boolean): void;
  /** Gives the drowsy face back now, revealing the rest over `revealMs`. */
  release(revealMs?: number): void;
}

export function createWakeFace(expression: Pick<FaceLeases, "showIfResting">): WakeFace {
  let lease: FaceLease | null = null;
  let remainingS = 0;

  function clear(): void {
    lease = null;
    remainingS = 0;
  }

  function release(revealMs: number = WAKE_DROWSY_CUT_MS): void {
    const held = lease;
    clear();
    held?.release(revealMs);
  }

  return {
    hold() {
      release(WAKE_DROWSY_CUT_MS);
      const next = expression.showIfResting({ id: "sleepy", variant: 0, transition_ms: 0 });
      if (!next) return;
      lease = next;
      remainingS = WAKE_DROWSY_HOLD_S;
    },
    step(dt, watchingLive) {
      if (!lease || !watchingLive) return;
      remainingS -= dt;
      if (remainingS > 0) return;
      const held = lease;
      clear();
      held.release(WAKE_DROWSY_REVEAL_MS);
    },
    release,
  };
}
