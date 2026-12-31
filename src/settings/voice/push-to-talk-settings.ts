/** Device-wide push-to-talk shortcut: null = bundled value applies, "" = off. */

import {
  createPersistedStore,
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../persisted-store";

export interface PushToTalkSettings {
  accelerator: string | null;
}

export type PushToTalkStorage = PersistedStorage<PushToTalkSettings>;

export function createPushToTalkSettings(opts?: { storage?: PushToTalkStorage }) {
  const core = createPersistedStore<PushToTalkSettings>({
    storage: opts?.storage,
    defaults: { accelerator: null },
    parse: (value) => {
      if (!isPlainObject(value)) return null;
      const accelerator = (value as PushToTalkSettings).accelerator;
      return typeof accelerator === "string" || accelerator === null ? { accelerator } : null;
    },
    equals: (a, b) => a.accelerator === b.accelerator,
  });

  return {
    get: (): string | null => core.get().accelerator,
    set(accelerator: string): void {
      core.commit({ accelerator });
    },
    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type PushToTalkSettingsStore = ReturnType<typeof createPushToTalkSettings>;

export function mergePushToTalk(bundled: string, stored: string | null): string {
  return stored ?? bundled;
}

/** localStorage-backed PushToTalkStorage adapter. Gracefully ignored where localStorage is absent. */
export function localStoragePushToTalkStorage(key = "yui.push-to-talk"): PushToTalkStorage {
  return localStorageStore<PushToTalkSettings>(key);
}
