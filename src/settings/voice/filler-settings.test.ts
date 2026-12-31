/**
 * filler-settings.test.ts — Filler reactive settings store.
 *
 * Pins the contract for src/settings/voice/filler-settings.ts:
 *   createFillerSettings({ storage?, locale? }) store
 *   localStorageFillerStorage(key?) localStorage adapter
 *
 * Priority: stored > defaults (enabled:true, language:the locale, "ja" without one, customPools:{})
 */

import { describe, expect, it, vi } from "vitest";
import type { FillerPool } from "../../config/validators/filler";
import type { FillerSettings, FillerStorage } from "./filler-settings";
import { createFillerSettings, localStorageFillerStorage } from "./filler-settings";

// ─────────────────────────────────────────────────────────────────────────────
// in-memory storage helper
// ─────────────────────────────────────────────────────────────────────────────

function makeMemStorage(): FillerStorage & { _data: FillerSettings | null } {
  let data: FillerSettings | null = null;
  return {
    get _data() {
      return data;
    },
    set _data(v: FillerSettings | null) {
      data = v;
    },
    load() {
      return data;
    },
    save(s) {
      data = { ...s, customPools: { ...s.customPools } };
    },
  };
}

function pool(first: string[], repeat: string[] = []): Partial<FillerPool> {
  return { first, repeat };
}

// ─────────────────────────────────────────────────────────────────────────────
// Defaults
// ─────────────────────────────────────────────────────────────────────────────

describe("createFillerSettings — defaults", () => {
  it("current returns the same object until a write", () => {
    const store = createFillerSettings({ storage: makeMemStorage() });
    const before = store.current();

    expect(store.current()).toBe(before);

    store.setEnabled(!before.enabled);

    expect(store.current()).not.toBe(before);
    expect(store.current().enabled).toBe(!before.enabled);
  });

  it("no storage → enabled:true, language:'ja', customPools:{}", () => {
    const store = createFillerSettings();
    const s = store.get();
    expect(s.enabled).toBe(true);
    expect(s.language).toBe("ja");
    expect(s.customPools).toEqual({});
  });

  it("no stored value → language follows the app locale", () => {
    expect(createFillerSettings({ locale: "en" }).get().language).toBe("en");
    expect(createFillerSettings({ locale: "ko" }).get().language).toBe("ko");
  });

  it("a stored language wins over the app locale", () => {
    const storage: FillerStorage = {
      load: () => ({ enabled: true, language: "ko", customPools: {}, customEmotions: {} }),
      save: vi.fn(),
    };
    expect(createFillerSettings({ storage, locale: "en" }).get().language).toBe("ko");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Priority: stored > defaults
// ─────────────────────────────────────────────────────────────────────────────

describe("createFillerSettings — priority", () => {
  it("stored value with old string-array customPools shape falls back to defaults", () => {
    // old shape: customPools.ja is string[] instead of {first,repeat}
    const load = vi.fn(
      () =>
        ({
          enabled: false,
          language: "en",
          customPools: { ja: ["うーん…"] }, // old shape — array not object
        }) as unknown as FillerSettings,
    );
    const storage: FillerStorage = { load, save: vi.fn() };
    const store = createFillerSettings({ storage });
    // validation rejects old shape → falls back to defaults
    expect(store.get().language).toBe("ja");
    expect(store.get().enabled).toBe(true);
    expect(load).toHaveBeenCalled();
  });

  it("stored customPools predating the new tiers (only first/repeat) stays valid, not falling back", () => {
    const storage: FillerStorage = {
      load: () =>
        ({
          enabled: false,
          language: "en",
          customPools: { ja: { first: ["うーん…"], repeat: ["ええと…"] } }, // no long_wait/tool/timeout/unreachable
        }) as unknown as FillerSettings,
      save: vi.fn(),
    };
    const store = createFillerSettings({ storage });
    expect(store.get().language).toBe("en");
    expect(store.get().customPools.ja).toEqual({ first: ["うーん…"], repeat: ["ええと…"] });
  });

  it("invalid stored value falls back to defaults (bad language)", () => {
    const load = vi.fn(() => ({
      enabled: false,
      language: "zz" as "ja",
      customPools: {},
      customEmotions: {},
    }));
    const storage: FillerStorage = { load, save: vi.fn() };
    const store = createFillerSettings({ storage });
    expect(store.get().language).toBe("ja");
    expect(store.get().enabled).toBe(true);
    expect(load).toHaveBeenCalled();
  });

  it("setCustomPool keeps a threads_open pool through the store's copy", () => {
    const storage: FillerStorage = { load: () => null, save: vi.fn() };
    const store = createFillerSettings({ storage });

    store.setCustomPool("ja", { threads_open: ["開けるね"] });

    expect(store.get().customPools.ja).toEqual({ threads_open: ["開けるね"] });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// custom emotions
// ─────────────────────────────────────────────────────────────────────────────

describe("createFillerSettings — custom emotions", () => {
  it("a value stored without customEmotions keeps its phrases and reads {}", () => {
    const storage: FillerStorage = {
      load: () =>
        ({
          enabled: false,
          language: "en",
          customPools: { ja: { first: ["うーん…"] } },
        }) as unknown as FillerSettings,
      save: vi.fn(),
    };
    const store = createFillerSettings({ storage });

    expect(store.get().customPools.ja).toEqual({ first: ["うーん…"] });
    expect(store.get().customEmotions).toEqual({});
  });

  it("stored emotions with an unknown kind and unknown value keep the valid entries and the phrases", () => {
    const storage: FillerStorage = {
      load: () =>
        ({
          enabled: false,
          language: "en",
          customPools: { ja: { first: ["うーん…"] } },
          customEmotions: { first: "happy", bogus: "sad", repeat: "cheerful" },
        }) as unknown as FillerSettings,
      save: vi.fn(),
    };
    const store = createFillerSettings({ storage });

    expect(store.get().customPools.ja).toEqual({ first: ["うーん…"] });
    expect(store.get().customEmotions).toEqual({ first: "happy" });
  });

  it("set, none and null each survive a restart with one notification per change", () => {
    const storage = makeMemStorage();
    const store = createFillerSettings({ storage });
    const cb = vi.fn();
    store.subscribe(cb);

    store.setCustomEmotion("first", "happy");
    expect(createFillerSettings({ storage }).get().customEmotions).toEqual({ first: "happy" });
    store.setCustomEmotion("first", "none");
    expect(createFillerSettings({ storage }).get().customEmotions).toEqual({ first: "none" });
    store.setCustomEmotion("first", null);
    expect(createFillerSettings({ storage }).get().customEmotions).toEqual({});

    expect(cb).toHaveBeenCalledTimes(3);
  });

  it("resetEmotions clears every stored emotion in one write, keeps phrases, and is a no-op when empty", () => {
    const storage = makeMemStorage();
    const store = createFillerSettings({ storage });
    store.setCustomPool("en", pool(["Hmm..."]));
    store.setCustomEmotion("first", "happy");
    store.setCustomEmotion("long_wait", "sad");
    const saveSpy = vi.spyOn(storage, "save");
    const cb = vi.fn();
    store.subscribe(cb);

    store.resetEmotions();

    expect(store.get().customEmotions).toEqual({});
    expect(store.get().customPools.en).toEqual({ first: ["Hmm..."], repeat: [] });
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledTimes(1);

    store.resetEmotions();

    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledTimes(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// two windows on one storage
// ─────────────────────────────────────────────────────────────────────────────

describe("createFillerSettings — two windows on one storage", () => {
  type Store = ReturnType<typeof createFillerSettings>;

  it.each<{
    name: string;
    first: (store: Store) => void;
    second: (store: Store) => void;
    want: {
      customPools: FillerSettings["customPools"];
      customEmotions: FillerSettings["customEmotions"];
    };
  }>([
    {
      name: "the first stores a phrase and the second sets an emotion",
      first: (store) => store.setCustomPool("ja", pool(["A"])),
      second: (store) => store.setCustomEmotion("first", "happy"),
      want: {
        customPools: { ja: { first: ["A"], repeat: [] } },
        customEmotions: { first: "happy" },
      },
    },
    {
      name: "the first sets an emotion and the second stores a phrase",
      first: (store) => store.setCustomEmotion("first", "happy"),
      second: (store) => store.setCustomPool("ja", pool(["B"])),
      want: {
        customPools: { ja: { first: ["B"], repeat: [] } },
        customEmotions: { first: "happy" },
      },
    },
    {
      name: "the first sets an emotion and the second sets another kind's emotion",
      first: (store) => store.setCustomEmotion("first", "happy"),
      second: (store) => store.setCustomEmotion("wake_light", "curious"),
      want: {
        customPools: {},
        customEmotions: { first: "happy", wake_light: "curious" },
      },
    },
    {
      name: "the first stores a phrase of one kind and the second a phrase of another kind",
      first: (store) => store.setCustomPool("ja", { first: ["A"] }),
      second: (store) => store.setCustomPool("ja", { repeat: ["B"] }),
      want: {
        customPools: { ja: { first: ["A"], repeat: ["B"] } },
        customEmotions: {},
      },
    },
  ])("keeps both writes when $name", ({ first, second, want }) => {
    const storage = makeMemStorage();
    const a = createFillerSettings({ storage });
    const b = createFillerSettings({ storage });

    first(a);
    second(b);

    expect(storage.load()).toMatchObject(want);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// setEnabled
// ─────────────────────────────────────────────────────────────────────────────

describe("createFillerSettings — setEnabled", () => {
  it("setEnabled(false) updates enabled and notifies", () => {
    const store = createFillerSettings();
    const cb = vi.fn();
    store.subscribe(cb);
    store.setEnabled(false);
    expect(store.get().enabled).toBe(false);
    expect(cb).toHaveBeenCalledOnce();
    expect(cb.mock.calls[0][0].enabled).toBe(false);
  });

  it("idempotent: setEnabled(true) after default(true) is no-op, no notify", () => {
    const store = createFillerSettings();
    const cb = vi.fn();
    store.subscribe(cb);
    store.setEnabled(true);
    expect(cb).not.toHaveBeenCalled();
  });

  it("setEnabled calls storage.save", () => {
    const storage = makeMemStorage();
    const saveSpy = vi.spyOn(storage, "save");
    const store = createFillerSettings({ storage });
    store.setEnabled(false);
    expect(saveSpy).toHaveBeenCalled();
    expect(saveSpy.mock.calls[0][0].enabled).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// setLanguage
// ─────────────────────────────────────────────────────────────────────────────

describe("createFillerSettings — setLanguage", () => {
  it("setLanguage('en') updates language and notifies", () => {
    const store = createFillerSettings();
    const cb = vi.fn();
    store.subscribe(cb);
    store.setLanguage("en");
    expect(store.get().language).toBe("en");
    expect(cb).toHaveBeenCalledOnce();
  });

  it("idempotent: setLanguage('ja') after default('ja') is no-op, no notify", () => {
    const store = createFillerSettings();
    const cb = vi.fn();
    store.subscribe(cb);
    store.setLanguage("ja");
    expect(cb).not.toHaveBeenCalled();
  });

  it("setLanguage calls storage.save", () => {
    const storage = makeMemStorage();
    const saveSpy = vi.spyOn(storage, "save");
    const store = createFillerSettings({ storage });
    store.setLanguage("ko");
    expect(saveSpy).toHaveBeenCalled();
    expect(saveSpy.mock.calls[0][0].language).toBe("ko");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// setCustomPool
// ─────────────────────────────────────────────────────────────────────────────

describe("createFillerSettings — setCustomPool", () => {
  it("setCustomPool('en', pool) sets en pool and notifies", () => {
    const store = createFillerSettings();
    const cb = vi.fn();
    store.subscribe(cb);
    store.setCustomPool("en", pool(["Let me think...", "Hmm..."], ["Still thinking..."]));
    expect(store.get().customPools.en).toEqual({
      first: ["Let me think...", "Hmm..."],
      repeat: ["Still thinking..."],
    });
    expect(cb).toHaveBeenCalledOnce();
  });

  it("idempotent: same pool value is no-op (deep content compare)", () => {
    const store = createFillerSettings();
    store.setCustomPool("en", pool(["Hmm..."]));
    const cb = vi.fn();
    store.subscribe(cb);
    store.setCustomPool("en", pool(["Hmm..."]));
    expect(cb).not.toHaveBeenCalled();
  });

  it("setCustomPool calls storage.save with updated customPools", () => {
    const storage = makeMemStorage();
    const saveSpy = vi.spyOn(storage, "save");
    const store = createFillerSettings({ storage });
    store.setCustomPool("ko", pool(["글쎄…"], ["음…"]));
    expect(saveSpy).toHaveBeenCalled();
    expect(saveSpy.mock.calls[0][0].customPools.ko).toEqual({ first: ["글쎄…"], repeat: ["음…"] });
  });

  it("idempotent: unset → {first:[],repeat:[]} is a no-op (both mean 'use config pool')", () => {
    const store = createFillerSettings();
    const cb = vi.fn();
    store.subscribe(cb);
    store.setCustomPool("ja", pool([]));
    store.setCustomPool("ja", pool([], []));
    expect(cb).not.toHaveBeenCalled();
  });

  it("get() customPools is a copy — mutation does not affect store", () => {
    const store = createFillerSettings();
    store.setCustomPool("ja", pool(["うーん…"]));
    const s = store.get();
    s.customPools.ja = pool(["mutated"]);
    expect(store.get().customPools.ja).toEqual({ first: ["うーん…"], repeat: [] });
  });

  it("setting only first list differs from setting only repeat list (per-lang independence)", () => {
    const store = createFillerSettings();
    const cb = vi.fn();
    store.subscribe(cb);
    store.setCustomPool("ja", pool(["ちょっと待って"], []));
    store.setCustomPool("en", pool([], ["Still here..."]));
    expect(cb).toHaveBeenCalledTimes(2);
    expect(store.get().customPools.ja).toEqual({ first: ["ちょっと待って"], repeat: [] });
    expect(store.get().customPools.en).toEqual({ first: [], repeat: ["Still here..."] });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// subscribe / unsubscribe / dispose
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// reloadFromStorage (cross-window sync)
// ─────────────────────────────────────────────────────────────────────────────

describe("createFillerSettings — reloadFromStorage", () => {
  it("invalid stored value on reload is ignored (no notify)", () => {
    const storage = makeMemStorage();
    const store = createFillerSettings({ storage });
    const cb = vi.fn();
    store.subscribe(cb);

    storage._data = {
      enabled: "yes" as unknown as boolean,
      language: "ja",
      customPools: {},
      customEmotions: {},
    };
    store.reloadFromStorage();

    expect(cb).not.toHaveBeenCalled();
  });

  it("invalid customPools shape on reload is ignored (no notify)", () => {
    const storage = makeMemStorage();
    const store = createFillerSettings({ storage });
    const cb = vi.fn();
    store.subscribe(cb);

    storage._data = {
      enabled: true,
      language: "ja",
      customPools: "bad" as unknown as Record<string, never>,
      customEmotions: {},
    };
    store.reloadFromStorage();

    expect(cb).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Persistence: round-trip through storage
// ─────────────────────────────────────────────────────────────────────────────

describe("createFillerSettings — persistence", () => {
  it("a new store created with same storage loads persisted settings", () => {
    const storage = makeMemStorage();
    const store1 = createFillerSettings({ storage });
    store1.setEnabled(false);
    store1.setLanguage("ko");
    store1.setCustomPool("en", pool(["Hmm..."], ["Still thinking..."]));

    const store2 = createFillerSettings({ storage });
    expect(store2.get().enabled).toBe(false);
    expect(store2.get().language).toBe("ko");
    expect(store2.get().customPools.en).toEqual({
      first: ["Hmm..."],
      repeat: ["Still thinking..."],
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// localStorageFillerStorage adapter
// ─────────────────────────────────────────────────────────────────────────────

describe("localStorageFillerStorage", () => {
  it("default key is 'yui.filler'", () => {
    const written: Array<[string, string]> = [];
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: () => null,
      setItem: (k: string, v: string) => written.push([k, v]),
    };

    const adapter = localStorageFillerStorage();
    adapter.save({ enabled: true, language: "ja", customPools: {}, customEmotions: {} });
    expect(written[0][0]).toBe("yui.filler");

    delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  it("custom key is used when provided", () => {
    const written: Array<[string, string]> = [];
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: () => null,
      setItem: (k: string, v: string) => written.push([k, v]),
    };

    const adapter = localStorageFillerStorage("yui.filler.test");
    adapter.save({ enabled: true, language: "ja", customPools: {}, customEmotions: {} });
    expect(written[0][0]).toBe("yui.filler.test");

    delete (globalThis as { localStorage?: unknown }).localStorage;
  });
});
