/** Suspends the pet window while the effective hold keeps her away or the screen is locked. */

import type { EffectiveHold } from "../dispatcher/effective-hold";

export function createSuspension(_deps: {
  hold: Pick<EffectiveHold, "suspended" | "away" | "subscribe">;
  frameLoop: { suspend(): void; resume(): void };
  locomotion: { hold(holder: string, on: boolean): void };
  stopTurn(): void;
  stage: { leave(): void; arrive(): void };
  setTimeout?: typeof globalThis.setTimeout;
  clearTimeout?: typeof globalThis.clearTimeout;
}): { dispose(): void } {
  return { dispose() {} };
}