/** The stage foot's Mood reader: reuses the window's store for the same preset, or keys its own store to the foot's character. */

import { createActiveMood } from "./active-mood";
import { createMoodStore, localStorageMood, type MoodStorage, type MoodStore } from "./mood-store";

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

export function createStageMood(deps: StageMoodDeps) {
  const { footPresetId, windowPresetId, windowStore, moodSwitch } = deps;
  const storageFor = deps.storageFor ?? ((presetId: string) => localStorageMood({ presetId }));
  const reused = footPresetId === windowPresetId;
  const store = reused ? windowStore : createMoodStore({ storage: storageFor(footPresetId) });
  const reader = createActiveMood({
    store,
    enabled: () => moodSwitch.get().enabled,
    subscribeEnabled: moodSwitch.subscribe,
  });
  return {
    reader,
    reload(): void {
      if (!reused) store.reloadFromStorage();
    },
    dispose(): void {
      if (!reused) store.dispose();
    },
  };
}
