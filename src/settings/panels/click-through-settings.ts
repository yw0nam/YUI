/** Per-window-label Click-through flag — device-wide per label, off by default. */

import {
  createFlagSettings,
  type FlagSettingsStore,
  localStorageStore,
  type PersistedStorage,
} from "../persisted-store";

/** Device-wide per label, never per preset: `main` keeps its Click-through across preset switches. */
export function localStorageClickThroughStorage(
  label: string,
): PersistedStorage<{ enabled: boolean }> {
  return localStorageStore(`yui.click-through.${label}`, { resolve: false });
}

export function createClickThroughSettings(opts?: {
  storage?: PersistedStorage<{ enabled: boolean }>;
}): ClickThroughSettings {
  return createFlagSettings(false, opts);
}

export type ClickThroughSettings = FlagSettingsStore;
