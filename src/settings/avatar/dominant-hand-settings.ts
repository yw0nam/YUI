/** The persisted Dominant hand setting: the hand a character works tool panels with. */
import type { Hand } from "../../renderer";
import type { PersistedStorage } from "../persisted-store";

export const HANDS = ["right", "left"] as const;

export interface DominantHandSettings {
  hand: Hand;
}

/** Placeholder: hands back whatever was stored, unchecked, and writes nothing. */
export function createDominantHandSettings(opts?: {
  storage?: PersistedStorage<DominantHandSettings>;
}) {
  const stored = opts?.storage?.load();
  const state = { hand: stored?.hand as Hand };
  return {
    get: () => ({ ...state }),
    current: () => state,
    setHand(_hand: Hand): void {},
    subscribe: () => () => {},
    reloadFromStorage(): void {},
    dispose(): void {},
  };
}

export type DominantHandSettingsStore = ReturnType<typeof createDominantHandSettings>;