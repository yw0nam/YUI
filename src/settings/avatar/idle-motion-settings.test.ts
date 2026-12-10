import { describe, expect, it, vi } from "vitest";
import type { Closeness, MoodEmotion } from "../../contract";
import {
  createIdleMotionSettings,
  enabledIdleVariants,
  type IdleMotionSettings,
  type IdleMotionStorage,
} from "./idle-motion-settings";

const POOL = {
  vrma_path: "/motions/calm.vrma",
  variants: [
    "/motions/calm.vrma",
    "/motions/idle_01.vrma",
    "/motions/idle_04.vrma",
    "/motions/idle_12.vrma",
  ],
};

function memoryStorage(initial?: IdleMotionSettings): IdleMotionStorage {
  let value: IdleMotionSettings | null = initial ? { ...initial } : null;
  return {
    load: () => (value ? { ...value } : null),
    save: (s) => {
      value = { ...s };
    },
  };
}

describe("enabledIdleVariants — read-side pool derivation", () => {
  it("returns the whole catalog pool when nothing is disabled", () => {
    expect(enabledIdleVariants(POOL, { disabled: [] }, "neutral", null)).toEqual(POOL.variants);
  });

  it("drops disabled variants and keeps catalog order", () => {
    expect(
      enabledIdleVariants(POOL, { disabled: ["/motions/idle_04.vrma"] }, "neutral", null),
    ).toEqual(["/motions/calm.vrma", "/motions/idle_01.vrma", "/motions/idle_12.vrma"]);
  });

  it("clamps the baseline back on when storage claims it is disabled", () => {
    const enabled = enabledIdleVariants(
      POOL,
      { disabled: ["/motions/calm.vrma"] },
      "neutral",
      null,
    );
    expect(enabled).toContain("/motions/calm.vrma");
  });

  it("never returns an empty pool — the baseline survives disabling everything", () => {
    expect(enabledIdleVariants(POOL, { disabled: [...POOL.variants] }, "neutral", null)).toEqual([
      "/motions/calm.vrma",
    ]);
  });

  it("ignores disabled paths that are not in the catalog", () => {
    expect(
      enabledIdleVariants(POOL, { disabled: ["/motions/gone.vrma"] }, "neutral", null),
    ).toEqual(POOL.variants);
  });

  it("falls back to the single baseline path for a pool with no variants", () => {
    expect(
      enabledIdleVariants({ vrma_path: "/motions/calm.vrma" }, { disabled: [] }, "neutral", null),
    ).toEqual(["/motions/calm.vrma"]);
  });
});

describe("enabledIdleVariants — closeness pools", () => {
  const STAGED = {
    ...POOL,
    closeness_variants: {
      closer: [
        "/motions/idle_14.vrma",
        "/motions/idle_04.vrma",
        "/motions/calm.vrma",
        "/motions/idle_01.vrma",
        "/motions/stretch.vrma",
      ],
      distant: ["/motions/idle_14.vrma", "/motions/calm.vrma", "/motions/stretch.vrma"],
    },
  };

  it("reads the pool of the asked closeness, the plain variants for neutral or a missing pool", () => {
    expect(enabledIdleVariants(STAGED, { disabled: [] }, "closer", null)).toEqual(
      STAGED.closeness_variants.closer,
    );
    expect(enabledIdleVariants(STAGED, { disabled: [] }, "neutral", null)).toEqual(POOL.variants);
    expect(enabledIdleVariants(STAGED, { disabled: [] }, "distant", null)).toEqual(
      STAGED.closeness_variants.distant,
    );
    const { distant: _distant, ...closerOnly } = STAGED.closeness_variants;
    expect(
      enabledIdleVariants(
        { ...POOL, closeness_variants: closerOnly },
        { disabled: [] },
        "distant",
        null,
      ),
    ).toEqual(POOL.variants);
  });

  it("drops a disabled clip from every pool and keeps only the baseline when all are disabled", () => {
    const off = { disabled: ["/motions/stretch.vrma"] };
    expect(enabledIdleVariants(STAGED, off, "closer", null)).toEqual([
      "/motions/idle_14.vrma",
      "/motions/idle_04.vrma",
      "/motions/calm.vrma",
      "/motions/idle_01.vrma",
    ]);
    expect(enabledIdleVariants(STAGED, off, "distant", null)).toEqual([
      "/motions/idle_14.vrma",
      "/motions/calm.vrma",
    ]);
    const allOff = {
      disabled: [...new Set(Object.values(STAGED.closeness_variants).flat()), ...POOL.variants],
    };
    for (const closeness of ["closer", "neutral", "distant"] as const) {
      expect(enabledIdleVariants(STAGED, allOff, closeness, null)).toEqual(["/motions/calm.vrma"]);
    }
  });
});

describe("enabledIdleVariants — Mood pools", () => {
  const MOODED = {
    ...POOL,
    mood_variants: {
      happy: ["/motions/happy_01.vrma", "/motions/happy_02.vrma"],
      sad: ["/motions/sad_01.vrma", "/motions/calm.vrma"],
    },
  };

  it("returns the active Mood's pool instead of the Relation-stage pool", () => {
    expect(enabledIdleVariants(MOODED, { disabled: [] }, "neutral", "happy")).toEqual([
      "/motions/happy_01.vrma",
      "/motions/happy_02.vrma",
    ]);
  });

  it("drops a disabled clip from the active Mood's pool", () => {
    expect(
      enabledIdleVariants(MOODED, { disabled: ["/motions/happy_01.vrma"] }, "closer", "happy"),
    ).toEqual(["/motions/happy_02.vrma"]);
  });

  const FALLBACKS: Array<[string, IdleMotionSettings, Closeness, MoodEmotion | null]> = [
    ["no Mood", { disabled: [] }, "neutral", null],
    ["a Mood without a pool", { disabled: [] }, "neutral", "angry"],
    [
      "a Mood pool with every clip disabled",
      { disabled: ["/motions/happy_01.vrma", "/motions/happy_02.vrma"] },
      "neutral",
      "happy",
    ],
  ];

  it.each(
    FALLBACKS,
  )("falls back to the Relation-stage pool for %s", (_name, state, closeness, mood) => {
    expect(enabledIdleVariants(MOODED, state, closeness, mood)).toEqual(POOL.variants);
  });
});

describe("createIdleMotionSettings", () => {
  it("defaults to nothing disabled", () => {
    expect(createIdleMotionSettings().get()).toEqual({ disabled: [] });
  });

  it("setEnabled(path, false) persists the path as disabled", () => {
    const storage = memoryStorage();
    const store = createIdleMotionSettings({ storage });
    store.setEnabled("/motions/idle_12.vrma", false);
    expect(store.get().disabled).toEqual(["/motions/idle_12.vrma"]);
    expect(storage.load()).toEqual({ disabled: ["/motions/idle_12.vrma"] });
  });

  it("setEnabled(path, true) removes the path from disabled", () => {
    const store = createIdleMotionSettings({
      storage: memoryStorage({ disabled: ["/motions/idle_12.vrma"] }),
    });
    store.setEnabled("/motions/idle_12.vrma", true);
    expect(store.get().disabled).toEqual([]);
  });

  it("does not duplicate an already-disabled path", () => {
    const store = createIdleMotionSettings();
    store.setEnabled("/motions/idle_01.vrma", false);
    store.setEnabled("/motions/idle_01.vrma", false);
    expect(store.get().disabled).toEqual(["/motions/idle_01.vrma"]);
  });

  it("notifies subscribers on change", () => {
    const store = createIdleMotionSettings();
    const seen = vi.fn();
    store.subscribe(seen);
    store.setEnabled("/motions/idle_01.vrma", false);
    expect(seen).toHaveBeenCalledWith({ disabled: ["/motions/idle_01.vrma"] });
  });

  it("rejects a malformed stored value and falls back to the default", () => {
    const store = createIdleMotionSettings({
      storage: { load: () => ({ disabled: "nope" }) as never, save: () => {} },
    });
    expect(store.get()).toEqual({ disabled: [] });
  });

  it("reloadFromStorage adopts a value another window wrote", () => {
    const storage = memoryStorage();
    const store = createIdleMotionSettings({ storage });
    storage.save({ disabled: ["/motions/idle_04.vrma"] });
    store.reloadFromStorage();
    expect(store.get().disabled).toEqual(["/motions/idle_04.vrma"]);
  });
});
