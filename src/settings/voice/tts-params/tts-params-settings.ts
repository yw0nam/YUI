/** Each character's TTS parameter values, by provider then parameter name, under yui.tts-params. */

import {
  createPersistedStore,
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../../persisted-store";

/** A character's TTS parameter values, by provider name then parameter name. */
export type TtsParamsSettings = Record<string, Record<string, number>>;

export function createTtsParamsSettings(opts?: { storage?: PersistedStorage<TtsParamsSettings> }) {
  const core = createPersistedStore<TtsParamsSettings>({
    storage: opts?.storage,
    defaults: {},
    // Shape only: the store sits left of io, so it cannot read a provider's parameter spec.
    parse: (v) => {
      if (!isPlainObject(v)) return null;
      const out: TtsParamsSettings = {};
      for (const [provider, entry] of Object.entries(v as Record<string, unknown>)) {
        if (!isPlainObject(entry)) continue;
        const values: Record<string, number> = {};
        for (const [name, value] of Object.entries(entry as Record<string, unknown>)) {
          if (typeof value === "number" && Number.isFinite(value)) values[name] = value;
        }
        out[provider] = values;
      }
      return out;
    },
    equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    clone: (v) => structuredClone(v),
  });

  return {
    get: core.get,
    /** The live state without a copy; a render reads one provider's values from it. */
    current: core.current as () => Readonly<TtsParamsSettings>,

    setParam(provider: string, name: string, value: number): void {
      const current = core.current();
      core.commit({ ...current, [provider]: { ...current[provider], [name]: value } });
    },

    resetProvider(provider: string): void {
      const next = { ...core.current() };
      delete next[provider];
      core.commit(next);
    },

    reloadFromStorage: core.reloadFromStorage,
    subscribe: core.subscribe,
    dispose: core.dispose,
  };
}

export type TtsParamsSettingsStore = ReturnType<typeof createTtsParamsSettings>;

/** localStorage-based TtsParamsSettings adapter. Gracefully ignored in environments without localStorage. */
export function localStorageTtsParamsStorage(
  key = "yui.tts-params",
): PersistedStorage<TtsParamsSettings> {
  return localStorageStore<TtsParamsSettings>(key);
}
