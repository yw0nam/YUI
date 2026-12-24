/** Counts of the same source and title in the last seven local days, stored as hashes and numbers. */

import { isPlainObject, localStorageStore, type PersistedStorage } from "../persisted-store";

const MAX_DAYS = 7;
const HASH_KEY = /^[0-9a-f]{64}$/;

export type NewsCounts = Record<string, number[]>;

export interface NewsCountStore {
  /** Records a new occurred_at for this source and title. */
  record(source: string, title: string, occurredAt: number): Promise<void>;
  /** How many earlier occurred_at values that source and title had in the last seven local days. */
  count(source: string, title: string, occurredAt: number): Promise<number>;
  clear(): void;
  read(): NewsCounts;
}

/** A leading unread count "(n) " comes off, then the title is trimmed and lowered. */
export function normalizeNewsTitle(title: string): string {
  const trimmed = title.trim();
  const withoutCount = trimmed.replace(/^\(\d+\) /, "").trimStart();
  return withoutCount.trim().toLowerCase();
}

async function hashNotice(source: string, title: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${source}\n${normalizeNewsTitle(title)}`);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function parse(raw: unknown): NewsCounts {
  if (!isPlainObject(raw)) return {};
  const counts: NewsCounts = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!HASH_KEY.test(key) || !Array.isArray(value)) continue;
    const times: unknown[] = Array.from(new Set<unknown>(value));
    const kept = times.filter(
      (entry): entry is number => typeof entry === "number" && Number.isFinite(entry),
    );
    if (kept.length > 0) counts[key] = kept;
  }
  return counts;
}

function firstKeptDay(now: number): number {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  today.setDate(today.getDate() - (MAX_DAYS - 1));
  return today.getTime();
}

function prune(times: readonly number[], now: number): number[] {
  const first = firstKeptDay(now);
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  end.setDate(end.getDate() + 1);
  return times.filter((at) => at >= first && at < end.getTime());
}

export function createNewsCountStore(opts?: {
  storage?: PersistedStorage<NewsCounts>;
  now?: () => number;
}): NewsCountStore {
  const storage = opts?.storage ?? localStorageNewsCountsStorage();
  const now = opts?.now ?? Date.now;

  function load(): NewsCounts {
    try {
      return parse(storage.load());
    } catch {
      return {};
    }
  }

  function save(counts: NewsCounts): void {
    try {
      storage.save(counts);
    } catch {
      // Keep asking with the counts in hand when storage is unavailable.
    }
  }

  return {
    async record(source, title, occurredAt) {
      const hash = await hashNotice(source, title);
      const current = load();
      const nowMs = now();
      const next: NewsCounts = {};
      for (const [key, times] of Object.entries(current)) {
        const kept = prune(times, nowMs);
        if (kept.length > 0) next[key] = kept;
      }
      const existing = next[hash] ?? [];
      if (!existing.includes(occurredAt)) next[hash] = [...existing, occurredAt];
      save(next);
    },
    async count(source, title, occurredAt) {
      const hash = await hashNotice(source, title);
      const times = prune(load()[hash] ?? [], now());
      return times.filter((at) => at !== occurredAt).length;
    },
    clear() {
      save({});
    },
    read() {
      return load();
    },
  };
}

/** localStorage adapter for the notice counts, shared by every window. */
export function localStorageNewsCountsStorage(): PersistedStorage<NewsCounts> {
  return localStorageStore<NewsCounts>("yui.news-counts", { resolve: false });
}
