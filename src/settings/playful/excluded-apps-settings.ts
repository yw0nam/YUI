/** Device-wide excluded-apps list under yui.excluded-apps. */

import { createPersistedStore, localStorageStore, type PersistedStorage } from "../persisted-store";

const MAX_APPS = 64;

/** Trims names, drops blanks, dedupes case-insensitively and caps the list at 64. */
function normalize(raw: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const apps: string[] = [];
  for (const value of raw) {
    if (typeof value !== "string") continue;
    const app = value.trim();
    if (app.length === 0) continue;
    const key = app.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    apps.push(app);
    if (apps.length === MAX_APPS) break;
  }
  return apps;
}

function parse(raw: unknown): string[] | null {
  return Array.isArray(raw) ? normalize(raw) : null;
}

export function createExcludedAppsSettings(opts?: { storage?: PersistedStorage<string[]> }) {
  const core = createPersistedStore<string[]>({
    storage: opts?.storage,
    defaults: [],
    parse,
    equals: (a, b) => a.length === b.length && a.every((app, i) => app === b[i]),
    clone: (apps) => [...apps],
  });

  return {
    get: core.get,
    set(apps: readonly string[]): void {
      core.commit(normalize(apps));
    },
    add(app: string): void {
      const trimmed = app.trim();
      if (trimmed.length === 0) return;
      const key = trimmed.toLowerCase();
      core.update((current) => {
        if (current.length >= MAX_APPS) return current;
        if (current.some((existing) => existing.toLowerCase() === key)) return current;
        return [...current, trimmed];
      });
    },
    remove(app: string): void {
      const key = app.trim().toLowerCase();
      if (key.length === 0) return;
      core.update((current) => {
        const next = current.filter((existing) => existing.toLowerCase() !== key);
        return next.length === current.length ? current : next;
      });
    },
    includes(app: string | undefined | null): boolean {
      if (typeof app !== "string") return false;
      const key = app.trim().toLowerCase();
      if (key.length === 0) return false;
      return core.current().some((existing) => existing.toLowerCase() === key);
    },
    isFull(): boolean {
      return core.current().length >= MAX_APPS;
    },
    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type ExcludedAppsSettings = ReturnType<typeof createExcludedAppsSettings>;

export function localStorageExcludedAppsStorage(
  key = "yui.excluded-apps",
): PersistedStorage<string[]> {
  return localStorageStore<string[]>(key);
}
