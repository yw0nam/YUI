/** The stage foot's Mood reader: reuses the window's store for the same preset, or keys its own store to the foot's character. */

import type { ActiveMood, MoodStorage, MoodStore } from "./mood-store";

export interface StageMoodDeps {
  /** The preset id the stage foot names (`boundId ?? active`). */
  footPresetId: string;
  /** The preset id the window's own conversation stores follow (`presetIdForWindow()`). */
  windowPresetId: string;
  /** The window's own Mood store from the conversation bag. */
  windowStore: MoodStore;
  /** The device-wide Mood switch. */
  moodSwitch: {
    get(): { enabled: boolean };
    subscribe(cb: () => void): () => void;
  };
  /** Storage factory for a keyed store; defaults to localStorage keyed to `presetId`. */
  storageFor?: (presetId: string) => MoodStorage;
}

export function createStageMood(_deps: StageMoodDeps): {
  reader: {
    read(nowMs: number): ActiveMood | null;
    subscribe(cb: () => void): () => void;
  };
  reload(): void;
  dispose(): void;
} {
  return {
    reader: {
      read: () => null,
      subscribe: () => () => {},
    },
    reload() {},
    dispose() {},
  };
}
