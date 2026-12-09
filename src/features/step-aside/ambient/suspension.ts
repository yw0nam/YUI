/** Suspends the pet window while the effective hold keeps her away or the screen is locked. */

import type { EffectiveHold } from "../dispatcher/effective-hold";

/** The fade the stage runs before the shell hides the window, from --yui-dur-fast. */
const LEAVE_MS = 140;

export function createSuspension(deps: {
  hold: Pick<EffectiveHold, "suspended" | "away" | "subscribe">;
  frameLoop: { suspend(): void; resume(): void };
  locomotion: { hold(holder: string, on: boolean): void };
  /** Aborts the running turn but leaves what waits for her return. */
  cutTurn(): void;
  stage: { leave(): void; arrive(): void };
  setTimeout?: typeof globalThis.setTimeout;
  clearTimeout?: typeof globalThis.clearTimeout;
}): { dispose(): void } {
  const setTimer = deps.setTimeout ?? globalThis.setTimeout;
  const clearTimer = deps.clearTimeout ?? globalThis.clearTimeout;
  let suspended = deps.hold.suspended();
  let left = false;
  let fade: ReturnType<typeof globalThis.setTimeout> | undefined;

  // A window born under a hold takes it and stops drawing at once: no fade, and no turn to cut.
  if (suspended) {
    deps.locomotion.hold("step-aside", true);
    deps.frameLoop.suspend();
  }

  const clearFade = (): void => {
    if (fade === undefined) return;
    clearTimer(fade);
    fade = undefined;
  };

  const onChange = (): void => {
    const next = deps.hold.suspended();
    if (next === suspended) return;
    suspended = next;
    if (next) {
      deps.cutTurn();
      deps.locomotion.hold("step-aside", true);
      if (!deps.hold.away()) {
        deps.frameLoop.suspend();
        return;
      }
      deps.stage.leave();
      left = true;
      fade = setTimer(() => {
        fade = undefined;
        deps.frameLoop.suspend();
      }, LEAVE_MS);
      return;
    }
    clearFade();
    deps.frameLoop.resume();
    deps.locomotion.hold("step-aside", false);
    if (!left) return;
    left = false;
    deps.stage.arrive();
  };

  const unsubscribe = deps.hold.subscribe(onChange);
  return {
    dispose() {
      unsubscribe();
      clearFade();
    },
  };
}
