/** The Mood in force: the store's reading while the Mood switch is on, and nothing while it is off. */
import type { ActiveMood, MoodStore } from "./mood-store";

export function createActiveMood(_deps: {
  store: MoodStore;
  enabled: () => boolean;
  subscribeEnabled: (cb: () => void) => () => void;
}) {
  return {
    read(_nowMs: number): ActiveMood | null {
      return undefined as unknown as ActiveMood | null;
    },
    subscribe(_cb: () => void): () => void {
      return () => {};
    },
  };
}

export type ActiveMoodReader = ReturnType<typeof createActiveMood>;
