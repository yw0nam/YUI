/** The Mood in force: the store's reading while the Mood switch is on, and nothing while it is off. */
import type { ActiveMood, MoodStore } from "./mood-store";

/** The one reader of a Mood in force: tasks ask it, so only it pairs the switch with the store. */
export function createActiveMood(deps: {
  store: MoodStore;
  enabled: () => boolean;
  subscribeEnabled: (cb: () => void) => () => void;
}) {
  return {
    read(nowMs: number): ActiveMood | null {
      return deps.enabled() ? deps.store.read(nowMs) : null;
    },
    subscribe(cb: () => void): () => void {
      const offStore = deps.store.subscribe(cb);
      const offEnabled = deps.subscribeEnabled(cb);
      return () => {
        offStore();
        offEnabled();
      };
    },
  };
}

/** The Mood in force: every task that asks reads through this one shape. */
export type ActiveMoodReader = ReturnType<typeof createActiveMood>;
