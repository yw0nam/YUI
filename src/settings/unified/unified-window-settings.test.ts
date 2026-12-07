import { describe, expect, it } from "vitest";
import type { PersistedStorage } from "../persisted-store";
import { createUnifiedWindowSettings, type UnifiedWindowSettings } from "./unified-window-settings";

function inMemoryStorage(
  initial: unknown = null,
): PersistedStorage<UnifiedWindowSettings> & { saved: unknown } {
  const box = {
    saved: initial,
    load: () => box.saved as UnifiedWindowSettings | null,
    save: (s: UnifiedWindowSettings) => {
      box.saved = { ...s };
    },
  };
  return box;
}

describe("createUnifiedWindowSettings", () => {
  it.each([
    [null, { screenX: null, screenY: null }],
    [
      { screenX: 120, screenY: 40 },
      { screenX: 120, screenY: 40 },
    ],
    [
      { screenX: Number.NaN, screenY: "12" },
      { screenX: null, screenY: null },
    ],
    [[], { screenX: null, screenY: null }],
    [
      { x: 10, y: 20 },
      { screenX: null, screenY: null },
    ],
  ])("reads the stored %j as %j", (stored, expected) => {
    expect(createUnifiedWindowSettings({ storage: inMemoryStorage(stored) }).get()).toEqual(
      expected,
    );
  });

  it("persists a position and ignores a non-finite one", () => {
    const storage = inMemoryStorage();
    const store = createUnifiedWindowSettings({ storage });

    store.setPosition(300, 180);
    store.setPosition(Number.NaN, 10);

    expect(storage.saved).toEqual({ screenX: 300, screenY: 180 });
    expect(store.get()).toEqual({ screenX: 300, screenY: 180 });
  });
});
