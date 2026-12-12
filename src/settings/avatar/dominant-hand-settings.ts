/** The persisted Dominant hand setting: the hand a character works tool panels with. */
import type { Hand } from "../../renderer";
import { createPersistedStore, isPlainObject, type PersistedStorage } from "../persisted-store";

export const HANDS = ["right", "left"] as const;

export interface DominantHandSettings {
  hand: Hand;
}

export function createDominantHandSettings(opts?: {
  storage?: PersistedStorage<DominantHandSettings>;
}) {
  const core = createPersistedStore<DominantHandSettings>({
    storage: opts?.storage,
    defaults: { hand: "right" },
    parse: (value) => {
      if (!isPlainObject(value)) return null;
      const hand = (value as DominantHandSettings).hand;
      return HANDS.includes(hand) ? { hand } : null;
    },
    equals: (a, b) => a.hand === b.hand,
  });
  return {
    get: core.get,
    /** The live state without a copy; a render reads one field from it. */
    current: core.current as () => Readonly<DominantHandSettings>,
    setHand(hand: Hand): void {
      core.commit({ hand });
    },
    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type DominantHandSettingsStore = ReturnType<typeof createDominantHandSettings>;
