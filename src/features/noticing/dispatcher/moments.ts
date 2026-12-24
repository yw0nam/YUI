/** The moment detectors and timings the noticing source reads from ticks. */

import type { TriggerMeta } from "../../../contract";

export type MomentKind = NonNullable<TriggerMeta["noticed"]>["moment"];

export interface WindowNow {
  app: string;
  title: string;
}

/** A due idle cue handed to the noticing source with its decision question. */
export interface IdleCue {
  id: string;
  label: string;
  context: string;
  gap_ms: number;
}

/** Four 5 s polls: a window has settled when app and title have not changed for 20 s. */
export const SETTLE_MS = 20_000;
export const CAME_BACK_MS = 5 * 60_000;

/** Reports a window once it has held its app and title for `settleMs`. */
export function createSettleDetector(settleMs = SETTLE_MS) {
  let seen: { app: string; title: string; since: number; reported: boolean } | null = null;
  return {
    observe(ts: number, window: WindowNow | null): WindowNow | null {
      if (window === null) {
        seen = null;
        return null;
      }
      if (!seen || seen.app !== window.app || seen.title !== window.title) {
        seen = { app: window.app, title: window.title, since: ts, reported: false };
        return null;
      }
      if (!seen.reported && ts - seen.since >= settleMs) {
        seen.reported = true;
        return { app: window.app, title: window.title };
      }
      return null;
    },
    reset(): void {
      seen = null;
    },
  };
}

/** Reports true on the tick the user is present again after staying away at least `cameBackMs`. */
export function createPresenceTracker(cameBackMs = CAME_BACK_MS) {
  let present: boolean | null = null;
  let awaySince: number | null = null;
  return {
    observe(ts: number, isPresent: boolean): boolean {
      if (present === null) {
        present = isPresent;
        awaySince = isPresent ? null : ts;
        return false;
      }
      if (isPresent) {
        const back = awaySince !== null && ts - awaySince >= cameBackMs;
        present = true;
        awaySince = null;
        return back;
      }
      if (present) {
        present = false;
        awaySince = ts;
      }
      return false;
    },
    reset(): void {
      present = null;
      awaySince = null;
    },
  };
}
