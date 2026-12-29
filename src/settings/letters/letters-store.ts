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

/** One character's open and past letters. */
export function createLettersStore(opts?: { storage?: LettersStorage }) {
  const core = createPersistedStore<StoredLetters>({
    storage: opts?.storage,
    defaults: { letters: [] },
    parse,
    equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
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

  function replace(id: string, change: Partial<Letter>): void {
    core.commit({ letters: all().map((l) => (l.id === id ? { ...l, ...change } : l)) });
  }

  /** True when storage holds the letter; the core keeps a value its storage refused. */
  function isStored(letter: Letter): boolean {
    if (!opts?.storage) return true;
    const stored = parse(opts.storage.load())?.letters.find((l) => l.id === letter.id);
    return JSON.stringify(stored) === JSON.stringify(letter);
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
      const previous = core.get();
      core.commit({ letters: [...previous.letters.filter((l) => l.id !== letter.id), letter] });
      if (isStored(letter)) return letter;
      core.commit(previous);
      return "not_saved";
    },
    /** Moves an open letter to past, dropping the oldest past letters over the cap. */
    close(id: string, now: number): boolean {
      if (!open().some((l) => l.id === id)) return false;
      replace(id, { closed_at: now });
      const dropped = new Set(
        past()
          .slice(PAST_MAX)
          .map((l) => l.id),
      );
      core.commit({ letters: all().filter((l) => !dropped.has(l.id)) });
      return true;
    },
    markRead(id: string, now: number): void {
      if (all().some((l) => l.id === id && l.read_at === null)) replace(id, { read_at: now });
    },
    throwAway(id: string): Letter | null {
      const letter = all().find((l) => l.id === id);
      if (!letter) return null;
      core.commit({ letters: all().filter((l) => l.id !== id) });
      return letter;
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
