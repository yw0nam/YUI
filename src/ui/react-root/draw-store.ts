/** A facade's snapshot for its React view, rendered before `set` returns so a caller can read the DOM at once. */

import { flushSync } from "react-dom";

export interface DrawStore<T> {
  get(): T;
  subscribe(cb: () => void): () => void;
  /** Merges `next` into the snapshot; the DOM shows it when this returns. */
  set(next: Partial<T>): void;
}

export function createDrawStore<T extends object>(initial: T): DrawStore<T> {
  let draw = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => draw,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    set(next) {
      draw = { ...draw, ...next };
      flushSync(() => {
        for (const cb of listeners) cb();
      });
    },
  };
}
