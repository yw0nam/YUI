/** One character's first meeting under yui.<id>.together, and its calendar day count. */
import type { PersistedStorage } from "../persisted-store";

export interface TogetherRecord {
  first_met_on: string;
}

export interface TogetherReading {
  first_met_on: string;
  day: number;
}

export type TogetherStorage = PersistedStorage<TogetherRecord | null>;

export function createTogetherStore(_opts?: { storage?: TogetherStorage }) {
  return {
    meet(_nowMs: number): void {},
    read(_nowMs: number): TogetherReading | null {
      return undefined as unknown as TogetherReading | null;
    },
    reloadFromStorage(): void {},
    subscribe(_cb: (record: TogetherRecord | null) => void): () => void {
      return () => {};
    },
    dispose(): void {},
  };
}

export type TogetherStore = ReturnType<typeof createTogetherStore>;

export function localStorageTogether(_key = "yui.together"): TogetherStorage {
  return undefined as unknown as TogetherStorage;
}
