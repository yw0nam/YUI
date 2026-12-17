/** Device-wide excluded-apps list under yui.excluded-apps. */

import { localStorageStore, type PersistedStorage } from "../persisted-store";

export function createExcludedAppsSettings(_opts?: { storage?: PersistedStorage<string[]> }) {
  return {
    get: (): string[] => undefined as unknown as string[],
    set: (_apps: readonly string[]): void => {},
    add: (_app: string): void => {},
    remove: (_app: string): void => {},
    includes: (_app: string | undefined | null): boolean => undefined as unknown as boolean,
    reloadFromStorage: (): void => {},
    subscribe: (_cb: (apps: string[]) => void) => () => {},
    dispose: (): void => {},
  };
}

export type ExcludedAppsSettings = ReturnType<typeof createExcludedAppsSettings>;

export function localStorageExcludedAppsStorage(key = "yui.excluded-apps"): PersistedStorage<string[]> {
  return localStorageStore<string[]>(key);
}
