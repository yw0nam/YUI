/** The one hold a pet window reads: Rest, Step aside, presentation and the OS screen lock. */

import type { AwayKind } from "../../../contract";
import { isStepAsideAway } from "../io/step-aside-client";

export interface HoldSource<T> {
  get(): T;
  subscribe(cb: (value: T) => void): () => void;
}

export interface AwayState {
  manual: boolean;
  presentation: boolean;
}

export interface EffectiveHold {
  /** Rest, Step aside, presentation or the lock: no self-started trigger may speak. */
  held(): boolean;
  /** Away or locked: the window stops rendering and locomotion. */
  suspended(): boolean;
  /** Step aside or presentation: the window is hidden. */
  away(): boolean;
  /** Which away kind holds her: manual Step aside, a presentation, or the OS screen lock. */
  awayKind(): AwayKind;
  /** Calls `cb` when held, suspended or away changes; an input change that changes none of them stays quiet. */
  subscribe(cb: () => void): () => void;
}

/** The away kind in precedence order: manual Step aside, presentation, then the screen lock. */
export function awayKindOf(away: AwayState, locked: boolean): AwayKind {
  if (away.manual) return "stepped_aside";
  if (away.presentation) return "presenting";
  return locked ? "screen_locked" : null;
}

export function createEffectiveHold(deps: {
  rest: HoldSource<boolean>;
  away: HoldSource<AwayState>;
  lock: HoldSource<boolean>;
}): EffectiveHold {
  const away = (): boolean => isStepAsideAway(deps.away.get());
  const suspended = (): boolean => away() || deps.lock.get();
  const held = (): boolean => suspended() || deps.rest.get();

  const listeners = new Set<() => void>();
  let shown = { held: held(), suspended: suspended(), away: away() };
  const onChange = (): void => {
    const next = { held: held(), suspended: suspended(), away: away() };
    if (
      next.held === shown.held &&
      next.suspended === shown.suspended &&
      next.away === shown.away
    ) {
      return;
    }
    shown = next;
    for (const cb of listeners) cb();
  };
  deps.rest.subscribe(onChange);
  deps.away.subscribe(onChange);
  deps.lock.subscribe(onChange);

  return {
    held,
    suspended,
    away,
    awayKind: () => awayKindOf(deps.away.get(), deps.lock.get()),
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
