/** One character's first meeting under yui.<id>.together, and its calendar day count. */
import {
  createPersistedStore,
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../persisted-store";

export interface TogetherRecord {
  first_met_on: string;
}

export interface TogetherReading {
  first_met_on: string;
  day: number;
}

export type TogetherStorage = PersistedStorage<TogetherRecord | null>;

const DAY = 86_400_000;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A local `YYYY-MM-DD` date's day number; null for a value that is not a real date. */
function dayNumberOf(date: string): number | null {
  const match = DATE.exec(date);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const utc = Date.UTC(year, month, day);
  const back = new Date(utc);
  const real =
    back.getUTCFullYear() === year && back.getUTCMonth() === month && back.getUTCDate() === day;
  return real ? utc / DAY : null;
}

/** The local date `ms` falls on, as `YYYY-MM-DD`. */
function localDate(ms: number): string {
  const d = new Date(ms);
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

/** The local day number `ms` falls on; the calendar difference of two of them counts days. */
function localDayOf(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;
}

function parse(raw: unknown): TogetherRecord | null {
  if (!isPlainObject(raw)) return null;
  const { first_met_on } = raw as Record<string, unknown>;
  if (typeof first_met_on !== "string" || dayNumberOf(first_met_on) === null) return null;
  return { first_met_on };
}

/** The day a character first met the user, written once and counted from. */
export function createTogetherStore(opts?: { storage?: TogetherStorage }) {
  const core = createPersistedStore<TogetherRecord | null>({
    storage: opts?.storage,
    defaults: null,
    parse,
    equals: (a, b) => a?.first_met_on === b?.first_met_on,
    clone: (v) => (v === null ? null : { ...v }),
  });

  return {
    /** Writes the first meeting; a valid stored one keeps its day. */
    meet(nowMs: number): void {
      if (core.current()) return;
      core.commit({ first_met_on: localDate(nowMs) });
    },
    read(nowMs: number): TogetherReading | null {
      const record = core.current();
      if (!record) return null;
      const met = dayNumberOf(record.first_met_on);
      if (met === null) return null;
      return {
        first_met_on: record.first_met_on,
        day: Math.max(1, localDayOf(nowMs) - met + 1),
      };
    },
    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type TogetherStore = ReturnType<typeof createTogetherStore>;

export function localStorageTogether(key = "yui.together"): TogetherStorage {
  return localStorageStore<TogetherRecord | null>(key);
}
