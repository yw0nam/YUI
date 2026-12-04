import { describe, expect, it, vi } from "vitest";
import type { PersistedStorage } from "../../persisted-store";
import { createTtsParamsSettings, type TtsParamsSettings } from "./tts-params-settings";

function memoryStorage(stored: unknown) {
  let value: unknown = stored;
  return {
    load: (): TtsParamsSettings | null => value as TtsParamsSettings | null,
    save: (s: TtsParamsSettings): void => {
      value = s;
    },
    stored: (): unknown => value,
  } satisfies PersistedStorage<TtsParamsSettings> & { stored(): unknown };
}

describe("createTtsParamsSettings", () => {
  it("stores a parameter under its provider", () => {
    const storage = memoryStorage(null);
    const store = createTtsParamsSettings({ storage });

    store.setParam("fish", "speed", 1.2);

    expect(store.get()).toEqual({ fish: { speed: 1.2 } });
    expect(storage.stored()).toEqual({ fish: { speed: 1.2 } });
  });

  it("resets one provider and leaves the others stored", () => {
    const store = createTtsParamsSettings({
      storage: memoryStorage({ fish: { speed: 1.2 }, irodori: { num_steps: 20 } }),
    });

    store.resetProvider("fish");

    expect(store.get()).toEqual({ irodori: { num_steps: 20 } });
  });

  it("drops a provider entry and a value that do not have the stored shape", () => {
    const store = createTtsParamsSettings({
      storage: memoryStorage({ fish: { speed: "x", top_p: 0.5 }, irodori: 3 }),
    });

    expect(store.get()).toEqual({ fish: { top_p: 0.5 } });
  });

  it("notifies once per change and not for a write of the same value", () => {
    const store = createTtsParamsSettings();
    const seen = vi.fn();
    store.subscribe(seen);

    store.setParam("fish", "speed", 1.2);
    store.setParam("fish", "speed", 1.2);

    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenCalledWith({ fish: { speed: 1.2 } });
  });
});
