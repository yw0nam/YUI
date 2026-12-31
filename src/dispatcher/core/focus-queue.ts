/**
 * Focus queue — the Focus and break ends waiting for a slot, and the retry of the turn that closes a Focus.
 *
 * Pure: no clock, no I/O.
 */

import type { TurnOutcome } from "../backend/turn-outcome";
import type { BusEnvelope } from "./event-bus";

/** The wait before a failed call goes out again. */
export const RETRY_MS = 30_000;

/** The turn that closes a Focus, as opposed to the question at its break's end. */
export const isClosingTurn = (env: BusEnvelope | undefined): boolean =>
  env?.event_name === "focus.ended";

/** How one backend call of a Focus or break end went. */
export interface FocusAttempt {
  outcome: TurnOutcome;
  /** The backend answered with an error of its own. */
  errorAnswer: boolean;
  /** Barge-in or Stop cut it, and already put it back or dropped it. */
  aborted: boolean;
  /** It returned speech text or owed audio. */
  spoke: boolean;
}

export interface FocusQueue {
  push(env: BusEnvelope): void;
  /** Returns an attempt that did not speak to the head; its pending retry stays pending. */
  putBack(env: BusEnvelope): void;
  /** Puts back a closing turn whose attempt only lost the connection, due 30 s after `now`; false for any other attempt. */
  retry(env: BusEnvelope, attempt: FocusAttempt, now: number): boolean;
  /** The attempt is over and does not come back; `answered` when it reached a reply. */
  end(env: BusEnvelope, answered: boolean): void;
  /** Whether a closing turn waits for its next attempt or is in one after the first. */
  isRetryPending(): boolean;
  /** True once after a retry ended unanswered: the urgent groups it held back have no turn. */
  takeUnanswered(): boolean;
  /** A closing turn whose break is not running, or a break end past its `expires_at` or overtaken by a Rest or Focus. */
  isPast(env: BusEnvelope, now: number): boolean;
  /** Takes out the events that are past. */
  expire(now: number): BusEnvelope[];
  /** The event due at `now`, left in place; none while a retry waits for its time. */
  next(now: number): BusEnvelope | undefined;
  /** Takes out the event `next` returned. */
  shift(): void;
  /** Takes out everything and ends a pending retry. */
  clear(): BusEnvelope[];
  snapshot(): BusEnvelope[];
}

export function createFocusQueue(deps: {
  /** Whether the break of the Focus started at this time is running; absent counts as running. */
  isBreakOf?: (focusStartedAt: number) => boolean;
  /** Whether a Rest or Focus the user started is running. */
  isRestOn?: () => boolean;
}): FocusQueue {
  let queue: BusEnvelope[] = [];
  let pending: { env: BusEnvelope; at: number } | null = null;
  let unanswered = false;

  const isPast = (env: BusEnvelope, now: number): boolean => {
    const { expires_at, focus_started_at } = env.payload ?? {};
    if (isClosingTurn(env))
      return typeof focus_started_at === "number" && deps.isBreakOf?.(focus_started_at) === false;
    return (typeof expires_at === "number" && expires_at <= now) || deps.isRestOn?.() === true;
  };
  const end = (env: BusEnvelope, answered: boolean): void => {
    if (pending?.env !== env) return;
    pending = null;
    unanswered = !answered;
  };

  return {
    push: (env) => void queue.push(env),
    putBack: (env) => void queue.unshift(env),
    retry(env, { outcome, errorAnswer, aborted, spoke }, now) {
      if (!isClosingTurn(env) || outcome !== "network_drop" || errorAnswer || aborted || spoke)
        return false;
      queue.unshift(env);
      pending = { env, at: now + RETRY_MS };
      return true;
    },
    end,
    isRetryPending: () => pending !== null,
    takeUnanswered() {
      if (pending || !unanswered) return false;
      unanswered = false;
      return true;
    },
    isPast,
    expire(now) {
      const past = queue.filter((env) => isPast(env, now));
      queue = queue.filter((env) => !past.includes(env));
      for (const env of past) end(env, false);
      return past;
    },
    next: (now) => (pending && now < pending.at ? undefined : queue[0]),
    shift: () => void queue.shift(),
    clear() {
      if (pending) end(pending.env, false);
      return queue.splice(0);
    },
    snapshot: () => [...queue],
  };
}
