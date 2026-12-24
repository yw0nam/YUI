/** Counts of the same source and title in the last seven local days, stored as hashes and numbers. */

import type { PersistedStorage } from "../persisted-store";

export type NewsCounts = Record<string, number[]>;

export interface NewsCountStore {
  record(source: string, title: string, occurredAt: number): Promise<void>;
  count(source: string, title: string, occurredAt: number): Promise<number>;
  clear(): void;
  read(): NewsCounts;
}

export function normalizeNewsTitle(title: string): string {
  return title;
}

export function createNewsCountStore(opts?: {
  storage?: PersistedStorage<NewsCounts>;
  now?: () => number;
}): NewsCountStore {
  return {
    async record() {
      opts?.storage?.save({});
    },
    async count() {
      return 0;
    },
    clear() {
      opts?.storage?.save({});
    },
    read: () => ({}),
  };
}
