/**
 * Focus queue — the Focus and break ends waiting for a slot, and the retry of the turn that closes a Focus.
 *
 * Pure: no clock, no I/O.
 */

import type { BusEnvelope } from "./event-bus";

const RETRY_MS = 30_000;

/** The turn that closes a Focus, as opposed to the question at its break's end. */
export const isClosingTurn = (env: BusEnvelope | undefined): boolean =>
  env?.event_name === "focus.ended";

export interface FocusQueue {
  push(env: BusEnvelope): void;
  /** Returns an attempt that did not speak to the head; its pending retry stays pending. */
  putBack(env: BusEnvelope): void;
  /** Puts a failed attempt back, due 30 s after `now`; the retry is pending until `end`, `expire` or `clear`. */
  retry(env: BusEnvelope, now: number): void;
  /** The attempt is over and does not come back. */
  end(env: BusEnvelope): void;
  isRetryPending(): boolean;
  /** Past its `expires_at`, or a closing turn whose break is not running. */
  isPast(env: BusEnvelope, now: number): boolean;
  /** Takes out the events that are past. */
  expire(now: number): BusEnvelope[];
  /** The event due at `now`, left in place; none while a retry waits for its time. */
  next(now: number): BusEnvelope | undefined;
  /** Takes out the event `next` returned. */
  shift(): void;
  /** Takes out everything and forgets a pending retry. */
  clear(): BusEnvelope[];
  snapshot(): BusEnvelope[];
}

export function createFocusQueue(deps: {
  /** Whether the break of the Focus started at this time is running; absent counts as running. */
  isBreakOf?: (focusStartedAt: number) => boolean;
}): FocusQueue {
  let queue: BusEnvelope[] = [];
  let pending: { env: BusEnvelope; at: number } | null = null;

  const isPast = (env: BusEnvelope, now: number): boolean => {
    const { expires_at, focus_started_at } = env.payload ?? {};
    if (typeof expires_at === "number" && expires_at <= now) return true;
    return (
      isClosingTurn(env) &&
      typeof focus_started_at === "number" &&
      deps.isBreakOf?.(focus_started_at) === false
    );
  };
  const end = (env: BusEnvelope): void => {
    if (pending?.env === env) pending = null;
  };

  return {
    push: (env) => void queue.push(env),
    putBack: (env) => void queue.unshift(env),
    retry(env, now) {
      queue.unshift(env);
      pending = { env, at: now + RETRY_MS };
    },
    end,
    isRetryPending: () => pending !== null,
    isPast,
    expire(now) {
      const past = queue.filter((env) => isPast(env, now));
      queue = queue.filter((env) => !past.includes(env));
      past.forEach(end);
      return past;
    },
    next: (now) => (pending && now < pending.at ? undefined : queue[0]),
    shift: () => void queue.shift(),
    clear() {
      pending = null;
      return queue.splice(0);
    },
    snapshot: () => [...queue],
  };
}
