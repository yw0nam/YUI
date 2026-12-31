/** The persisted bubble display mode setting and its store. */
import type { OutputState } from "../../contract";
import {
  createPersistedStore,
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../persisted-store";

export const BUBBLE_DISPLAYS = ["recede", "keep", "voice_only"] as const;
export type BubbleDisplay = (typeof BUBBLE_DISPLAYS)[number];

export interface BubbleDisplaySettings {
  mode: BubbleDisplay;
}

/** The snapshot's bubble output: every mode but Voice only shows the reply bubble. */
export function bubbleOutputOf(mode: BubbleDisplay): OutputState["bubble"] {
  return mode === "voice_only" ? "voice_only" : "always";
}

export type BubbleDisplayStorage = PersistedStorage<BubbleDisplaySettings>;

export function createBubbleDisplaySettings(opts?: { storage?: BubbleDisplayStorage }) {
  const core = createPersistedStore<BubbleDisplaySettings>({
    storage: opts?.storage,
    defaults: { mode: "recede" },
    parse: (value) => {
      if (!isPlainObject(value)) return null;
      const mode = (value as BubbleDisplaySettings).mode;
      return BUBBLE_DISPLAYS.includes(mode) ? { mode } : null;
    },
    equals: (a, b) => a.mode === b.mode,
  });
  return {
    get: core.get,
    /** The live state without a copy; a render reads one field from it. */
    current: core.current as () => Readonly<BubbleDisplaySettings>,
    setMode(mode: BubbleDisplay): void {
      core.commit({ mode });
    },
    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type BubbleDisplaySettingsStore = ReturnType<typeof createBubbleDisplaySettings>;

export function localStorageBubbleDisplayStorage(key = "yui.bubble-display"): BubbleDisplayStorage {
  return localStorageStore<BubbleDisplaySettings>(key);
}
