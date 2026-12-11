/** The Mood in force now, on every change and once at its floor crossing, with one armed timer. */

import type { ActiveMoodReader } from "./active-mood";
import type { ActiveMood } from "./mood-store";

/** The longest delay setTimeout holds; a longer one fires at once. */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/** Calls `onReading` with the Mood now, then on each store or switch change and at its floor crossing. */
export function watchMoodFloor(deps: {
  mood: ActiveMoodReader;
  onReading: (mood: ActiveMood | null) => void;
  now?: () => number;
}): { dispose(): void } {
  const now = deps.now ?? Date.now;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function apply(): void {
    if (timer !== null) clearTimeout(timer);
    const at = now();
    const mood = deps.mood.read(at);
    deps.onReading(mood);
    timer = mood
      ? setTimeout(apply, Math.min(Math.max(0, mood.floor_at - at), MAX_TIMEOUT_MS))
      : null;
  }

  apply();
  const unsubscribe = deps.mood.subscribe(apply);
  return {
    dispose() {
      unsubscribe();
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
