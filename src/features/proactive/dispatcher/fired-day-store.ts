/**
 * fired-day-store — the per-id "fired on this local day" marks a source persists across restarts.
 */

import {
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../../../settings/persisted-store";

/** The local calendar day of `ts` as `year-month-date`, month 0-based. */
export function dayKeyOf(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export interface FiredDayStore {
  isFired(id: string, dayKey: string): boolean;
  mark(id: string, dayKey: string): void;
  /** Persists the marks, or only those of `keepDay` when given. */
  save(keepDay?: string): void;
}

export function createFiredDayStore(
  storageKey: string,
  storage?: PersistedStorage<Record<string, string>>,
): FiredDayStore {
  const persisted = storage ?? localStorageStore<Record<string, string>>(storageKey);
  const fired = new Map<string, string>();
  const loaded: unknown = persisted.load();
  if (isPlainObject(loaded)) {
    for (const [id, value] of Object.entries(loaded as Record<string, unknown>)) {
      if (typeof value === "string") fired.set(id, value);
    }
  }

  return {
    isFired: (id, dayKey) => fired.get(id) === dayKey,
    mark: (id, dayKey) => {
      fired.set(id, dayKey);
    },
    save: (keepDay) => {
      const entries = [...fired];
      persisted.save(
        Object.fromEntries(
          keepDay === undefined ? entries : entries.filter(([, value]) => value === keepDay),
        ),
      );
    },
  };
}
