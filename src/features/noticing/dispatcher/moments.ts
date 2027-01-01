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

/** Reports a window once it has held its app and title for its settle time. */
export function createSettleDetector(settleMs: () => number) {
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
      if (!seen.reported && ts - seen.since >= settleMs()) {
        seen.reported = true;
        return { app: window.app, title: window.title };
      }
      return null;
    },
    /** Whether `window` is the one this detector reported and has not left since. */
    isSettled(window: WindowNow | null): boolean {
      return (
        window !== null &&
        seen?.reported === true &&
        seen.app === window.app &&
        seen.title === window.title
      );
    },
    reset(): void {
      seen = null;
    },
  };
}

/** Reports true on the tick the user is present again after staying away at least the away time. */
export function createPresenceTracker(cameBackMs: () => number) {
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
        const back = awaySince !== null && ts - awaySince >= cameBackMs();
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
