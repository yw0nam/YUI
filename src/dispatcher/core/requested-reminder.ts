/** Requested reminder — what marks a signal group as one, and when one goes out again after a failed call. */

import type { SignalGroup } from "../../contract";
import { RETRY_MS } from "./focus-queue";

const RETRY_MAX_MS = 5 * 60_000;

/** A reminder the user asked for, as opposed to news the producer sends on its own. */
export const isRequestedReminder = ({ envelope }: SignalGroup): boolean =>
  envelope.interruption_level === "time-sensitive";

export interface ReminderRetry {
  /** A reminder's call failed: the next one waits 30 s, and twice as long after each further failure, up to 5 min. */
  failed(now: number): void;
  /** Any backend call succeeded: nothing waits. */
  succeeded(): void;
  isDue(now: number): boolean;
}

/** Pure: no clock, no I/O. */
export function createReminderRetry(): ReminderRetry {
  let wait = 0;
  let dueAt = 0;
  return {
    failed(now) {
      wait = Math.min(wait === 0 ? RETRY_MS : wait * 2, RETRY_MAX_MS);
      dueAt = now + wait;
    },
    succeeded() {
      wait = 0;
      dueAt = 0;
    },
    isDue: (now) => now >= dueAt,
  };
}
