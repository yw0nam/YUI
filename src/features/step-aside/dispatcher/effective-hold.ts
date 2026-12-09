/** The one hold a pet window reads: Rest, Step aside, presentation and the OS screen lock. */

export interface HoldSource<T> {
  get(): T;
  subscribe(cb: (value: T) => void): () => void;
}

export interface AwayState {
  manual: boolean;
  presentation: boolean;
}

export interface EffectiveHold {
  held(): boolean;
  suspended(): boolean;
  away(): boolean;
  subscribe(cb: () => void): () => void;
}

export function createEffectiveHold(_deps: {
  rest: HoldSource<boolean>;
  away: HoldSource<AwayState>;
  lock: HoldSource<boolean>;
}): EffectiveHold {
  return { held: () => false, suspended: () => false, away: () => false, subscribe: () => () => {} };
}