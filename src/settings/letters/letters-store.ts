/** One character's letters under yui.<id>.letters. */

import type { PersistedStorage } from "../persisted-store";

export interface Letter {
  id: string;
  text: string;
  written_at: number;
  read_at: number | null;
  closed_at: number | null;
}

export type LettersStorage = PersistedStorage<{ letters: Letter[] }>;

type WriteRefusal = "full" | "unknown" | "too_long" | "empty" | "not_saved";

export function createLettersStore(_opts?: { storage?: LettersStorage }) {
  return {
    open: (): Letter[] => [],
    past: (): Letter[] => [],
    write: (_input: { id?: string; text: string }, _now: number): Letter | WriteRefusal =>
      "unknown",
    close: (_id: string, _now: number): boolean => false,
    markRead: (_id: string, _now: number): void => {},
    throwAway: (_id: string): Letter | null => null,
  };
}
