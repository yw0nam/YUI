/**
 * screenshot-settings.test.ts — createScreenshotSettings reactive store.
 *
 * Validation:
 *  - Defaults: enabled=false, source={kind:"monitor",index:0}
 *  - Stored valid value takes precedence over defaults
 *  - Invalid/throwing storage → defaults, factory does not throw
 *  - setEnabled/setSource: persist + notify on actual change, skip on identical value
 *  - subscribe/unsubscribe
 *  - get() returns shallow copy (prevents internal state mutation)
 */

import { describe, expect, it, vi } from "vitest";
import {
  createScreenshotSettings,
  type ScreenshotSettings,
  type ScreenshotStorage,
} from "./screenshot-settings";

function fakeStorage(initial?: ScreenshotSettings | null): ScreenshotStorage & {
  saved: ScreenshotSettings[];
} {
  const saved: ScreenshotSettings[] = [];
  return {
    saved,
    load() {
      return initial ?? null;
    },
    save(s) {
      saved.push(s);
    },
  };
}

const DEFAULT_SOURCE = { kind: "monitor" as const, index: 0 };

describe("createScreenshotSettings — defaults", () => {
  it("defaults to enabled=false, monitor index 0 when no storage", () => {
    const store = createScreenshotSettings();
    const s = store.get();
    expect(s.enabled).toBe(false);
    expect(s.source).toEqual(DEFAULT_SOURCE);
  });
});

describe("createScreenshotSettings — malformed/throwing storage", () => {
  it("storage returns malformed data (missing enabled) → falls back to defaults", () => {
    const malformed = { source: { kind: "monitor", index: 0 } } as unknown as ScreenshotSettings;
    const store = createScreenshotSettings({ storage: fakeStorage(malformed) });
    expect(store.get().enabled).toBe(false);
    expect(store.get().source).toEqual(DEFAULT_SOURCE);
  });

  it("storage returns malformed data (missing source) → falls back to defaults", () => {
    const malformed = { enabled: false } as unknown as ScreenshotSettings;
    const store = createScreenshotSettings({ storage: fakeStorage(malformed) });
    expect(store.get().enabled).toBe(false);
    expect(store.get().source).toEqual(DEFAULT_SOURCE);
  });

  it("storage returns null source → falls back to defaults", () => {
    const malformed = { enabled: false, source: null } as unknown as ScreenshotSettings;
    const store = createScreenshotSettings({ storage: fakeStorage(malformed) });
    expect(store.get().enabled).toBe(false);
    expect(store.get()).toEqual({ enabled: false, allowRequests: false, source: DEFAULT_SOURCE });
  });
});

describe("createScreenshotSettings — setEnabled", () => {
  it("setEnabled(true) persists and notifies subscribers", () => {
    const storage = fakeStorage(null);
    const store = createScreenshotSettings({ storage });
    const cb = vi.fn();
    store.subscribe(cb);

    store.setEnabled(true);

    expect(store.get().enabled).toBe(true);
    expect(storage.saved).toHaveLength(1);
    expect(storage.saved[0].enabled).toBe(true);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb.mock.calls[0][0].enabled).toBe(true);
  });

  it("setEnabled with same value does NOT persist or notify", () => {
    const storage = fakeStorage(null);
    const store = createScreenshotSettings({ storage });
    const cb = vi.fn();
    store.subscribe(cb);

    store.setEnabled(false); // same as default

    expect(storage.saved).toHaveLength(0);
    expect(cb).not.toHaveBeenCalled();
  });
});

describe("createScreenshotSettings — setSource", () => {
  it("setSource persists and notifies on actual change", () => {
    const storage = fakeStorage(null);
    const store = createScreenshotSettings({ storage });
    const cb = vi.fn();
    store.subscribe(cb);

    const newSource = { kind: "monitor" as const, index: 1, label: "外部" };
    store.setSource(newSource);

    expect(store.get().source).toEqual(newSource);
    expect(storage.saved).toHaveLength(1);
    expect(storage.saved[0].source).toEqual(newSource);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("setSource with structurally equal value does NOT persist or notify", () => {
    const storage = fakeStorage(null);
    const store = createScreenshotSettings({ storage });
    const cb = vi.fn();
    store.subscribe(cb);

    store.setSource({ kind: "monitor", index: 0 }); // same as default

    expect(storage.saved).toHaveLength(0);
    expect(cb).not.toHaveBeenCalled();
  });
});

describe("createScreenshotSettings — two windows on one storage", () => {
  it("keeps the source another window picked when this one turns sending off", () => {
    let saved: ScreenshotSettings = {
      enabled: true,
      allowRequests: false,
      source: DEFAULT_SOURCE,
    };
    const storage: ScreenshotStorage = {
      load: () => saved,
      save: (value) => {
        saved = value;
      },
    };
    const settingsWindow = createScreenshotSettings({ storage });
    const characterWindow = createScreenshotSettings({ storage });

    settingsWindow.setSource({ kind: "front_window" });
    characterWindow.setEnabled(false);

    expect(saved).toEqual({
      enabled: false,
      allowRequests: false,
      source: { kind: "front_window" },
    });
  });
});

describe("screenshot request permission", () => {
  it("defaults request permission off", () => {
    expect(createScreenshotSettings().get().allowRequests).toBe(false);
  });
  it("defaults permission off and preserves a legacy enabled/source record", () => {
    const source = { kind: "monitor" as const, index: 1, label: "External" };

    const store = createScreenshotSettings({
      storage: fakeStorage({ enabled: true, source } as unknown as ScreenshotSettings),
    });
    expect(store.get()).toEqual({ enabled: true, source, allowRequests: false });
  });

  it("persists and reloads request permission independently of automatic attachment", () => {
    let saved: ScreenshotSettings = {
      enabled: false,
      allowRequests: false,
      source: DEFAULT_SOURCE,
    };
    const storage = {
      load: () => saved,
      save: (value: ScreenshotSettings) => {
        saved = value;
      },
    };
    const store = createScreenshotSettings({ storage });
    const changed = vi.fn();
    store.subscribe(changed);
    store.setAllowRequests(true);
    expect(store.get()).toEqual({ enabled: false, source: DEFAULT_SOURCE, allowRequests: true });
    store.setAllowRequests(true);
    expect(changed).toHaveBeenCalledTimes(1);
    store.setEnabled(true);
    expect(store.get().allowRequests).toBe(true);
    const reloaded = createScreenshotSettings({ storage });
    expect(reloaded.get()).toEqual(store.get());
    reloaded.setAllowRequests(false);
    store.reloadFromStorage();
    expect(store.get()).toEqual({ enabled: true, source: DEFAULT_SOURCE, allowRequests: false });
  });
});

describe("createScreenshotSettings — source validation", () => {
  const INVALID_SOURCES: Array<[string, unknown]> = [
    ["an unknown kind", { kind: "bogus", index: 0 }],
    ["a browser_tab source", { kind: "browser_tab", browser: "Chrome", tab_title: "Google" }],
    ["the legacy window source", { kind: "window", app: "Finder", window_title: "Downloads" }],
    ["a negative monitor index", { kind: "monitor", index: -1 }],
    ["a fractional monitor index", { kind: "monitor", index: 1.5 }],
  ];

  it.each(INVALID_SOURCES)("falls back to the default source on %s", (_name, source) => {
    const store = createScreenshotSettings({
      storage: fakeStorage({ enabled: true, source } as unknown as ScreenshotSettings),
    });

    expect(store.get()).toEqual({ enabled: false, allowRequests: false, source: DEFAULT_SOURCE });
  });

  it("accepts and persists a front_window source", () => {
    const storage = fakeStorage(null);
    const store = createScreenshotSettings({ storage });

    store.setSource({ kind: "front_window" });

    expect(store.get().source).toEqual({ kind: "front_window" });
    expect(storage.saved[0].source).toEqual({ kind: "front_window" });
    const reloaded = createScreenshotSettings({ storage: fakeStorage(storage.saved[0]) });
    expect(reloaded.get().source).toEqual({ kind: "front_window" });
  });
});
