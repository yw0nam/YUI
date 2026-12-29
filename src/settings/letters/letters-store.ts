/** One character's letters under yui.<id>.letters: the stored record and every rule on it. */

import {
  createPersistedStore,
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../persisted-store";

const LETTERS_KEY = "yui.letters";

const OPEN_MAX = 3;
/** The longest letter in the letters mock is 557 characters, in English. */
const TEXT_LENGTH = 800;
/** Keeps the key near 1 MB of the origin's localStorage. */
const PAST_MAX = 500;

export interface Letter {
  id: string;
  text: string;
  written_at: number;
  read_at: number | null;
  closed_at: number | null;
}

interface StoredLetters {
  letters: Letter[];
}

export type LettersStorage = PersistedStorage<StoredLetters>;

type WriteRefusal = "full" | "unknown" | "too_long" | "empty" | "not_saved";
type CloseResult = "ok" | "unknown" | "not_saved";

function isTimeOrNull(v: unknown): boolean {
  return v === null || typeof v === "number";
}

function isLetter(v: unknown): v is Letter {
  if (!isPlainObject(v)) return false;
  const { id, text, written_at, read_at, closed_at } = v as Record<string, unknown>;
  return (
    typeof id === "string" &&
    typeof text === "string" &&
    typeof written_at === "number" &&
    isTimeOrNull(read_at) &&
    isTimeOrNull(closed_at)
  );
}

/** The stored letters without the malformed ones, or null for a value that holds no list. */
function parse(raw: unknown): StoredLetters | null {
  if (!isPlainObject(raw)) return null;
  const { letters } = raw as Record<string, unknown>;
  return Array.isArray(letters) ? { letters: letters.filter(isLetter) } : null;
}

const sameRecord = (a: StoredLetters, b: StoredLetters): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** One character's open and past letters. */
export function createLettersStore(opts?: { storage?: LettersStorage }) {
  const storage = opts?.storage;
  const core = createPersistedStore<StoredLetters>({
    storage,
    defaults: { letters: [] },
    parse,
    equals: sameRecord,
    clone: (v) => ({ letters: v.letters.map((l) => ({ ...l })) }),
  });

  const all = (): Letter[] => core.get().letters;
  const open = (): Letter[] =>
    all()
      .filter((l) => l.closed_at === null)
      .sort((a, b) => b.written_at - a.written_at);
  const past = (): Letter[] =>
    all()
      .filter((l) => l.closed_at !== null)
      .sort((a, b) => (b.closed_at as number) - (a.closed_at as number));

  /**
   * Saves `next` and adopts it only when storage reads it back, without storage in memory alone.
   * `false` when the save failed: the record and subscribers stay as they were.
   */
  function persist(next: StoredLetters): boolean {
    if (sameRecord(core.current(), next)) return true;
    if (!storage) {
      core.commit(next);
      return true;
    }
    try {
      storage.save(next);
    } catch {
      return false;
    }
    let loaded: StoredLetters | null;
    try {
      loaded = parse(storage.load());
    } catch {
      return false;
    }
    if (!loaded || !sameRecord(loaded, next)) return false;
    core.reloadFromStorage();
    return true;
  }

  return {
    open,
    past,
    /** Adds a letter, or rewrites the open letter `id` names, which makes it unread. */
    write(input: { id?: string; text: string }, now: number): Letter | WriteRefusal {
      const text = input.text.trim();
      if (!text) return "empty";
      if (text.length > TEXT_LENGTH) return "too_long";
      if (input.id === undefined) {
        if (open().length >= OPEN_MAX) return "full";
      } else if (!open().some((l) => l.id === input.id)) {
        return "unknown";
      }

      const letter: Letter = {
        id: input.id ?? crypto.randomUUID(),
        text,
        written_at: now,
        read_at: null,
        closed_at: null,
      };
      const next = { letters: [...all().filter((l) => l.id !== letter.id), letter] };
      return persist(next) ? letter : "not_saved";
    },
    /** Moves an open letter to past, dropping the oldest past letters over the cap. */
    close(id: string, now: number): CloseResult {
      if (!open().some((l) => l.id === id)) return "unknown";
      const closed = all().map((l) => (l.id === id ? { ...l, closed_at: now } : l));
      const kept = new Set(
        closed
          .filter((l) => l.closed_at !== null)
          .sort((a, b) => (b.closed_at as number) - (a.closed_at as number))
          .slice(0, PAST_MAX)
          .map((l) => l.id),
      );
      const next = {
        letters: closed.filter((l) => l.closed_at === null || kept.has(l.id)),
      };
      return persist(next) ? "ok" : "not_saved";
    },
    /** Marks the open letter of this version read, keeping its first read time. */
    markRead(id: string, written_at: number, now: number): void {
      const target = all().find((l) => l.id === id && l.written_at === written_at);
      if (!target || target.read_at !== null) return;
      const next = {
        letters: all().map((l) => (l.id === id ? { ...l, read_at: now } : l)),
      };
      persist(next);
    },
    /** Removes the letter of this version and answers it, or null when it is gone or the save failed. */
    throwAway(id: string, written_at: number): Letter | null {
      const letter = all().find((l) => l.id === id);
      if (!letter || letter.written_at !== written_at) return null;
      const next = { letters: all().filter((l) => l.id !== id) };
      return persist(next) ? letter : null;
    },
    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type LettersStore = ReturnType<typeof createLettersStore>;

/** `yui.letters` for this window's preset. */
export function localStorageLetters(): LettersStorage {
  return localStorageStore<StoredLetters>(LETTERS_KEY);
}
