/** Per-window-label Click-through flag — device-wide per label, off by default. */

import type { FlagSettingsStore, PersistedStorage } from "../persisted-store";

export function localStorageClickThroughStorage(
  _label: string,
): PersistedStorage<{ enabled: boolean }> {
  return { load: () => null, save() {} };
}

export function createClickThroughSettings(_opts?: {
  storage?: PersistedStorage<{ enabled: boolean }>;
}): FlagSettingsStore {
  return {
    get: () => ({ enabled: false }),
    current: () => ({ enabled: false }),
    setEnabled() {},
    reloadFromStorage() {},
    subscribe: () => () => {},
    dispose() {},
  };
}

export type ClickThroughSettings = FlagSettingsStore;
