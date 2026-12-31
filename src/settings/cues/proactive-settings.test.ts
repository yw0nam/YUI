/**
 * proactive-settings.test.ts — createProactiveSettings reactive store (idle-gap cue list).
 *
 * Verify:
 *  - defaults: enabled=true, 3 seed entries
 *  - get() returns deep clone
 *  - addCue/updateCue(valid+invalid idle_min/label)/removeCue
 *  - setEnabled: on change persist + notify, skip if same
 *  - hydration priority + malformed fallback
 *  - reloadFromStorage, subscribe/unsubscribe, dispose
 */

import { describe, expect, it, vi } from "vitest";
import {
  createProactiveSettings,
  defaultSettings,
  type ProactiveSettings,
  type ProactiveStorage,
} from "./proactive-settings";

function fakeStorage(initial?: unknown): ProactiveStorage & { saved: ProactiveSettings[] } {
  const saved: ProactiveSettings[] = [];
  return {
    saved,
    load() {
      return (initial ?? null) as ProactiveSettings | null;
    },
    save(s) {
      saved.push(s);
    },
  };
}

describe("createProactiveSettings — defaults", () => {
  it("defaults to enabled=true with 3 seed entries", () => {
    const store = createProactiveSettings();
    const s = store.get();
    expect(s.enabled).toBe(true);
    expect(s.entries).toHaveLength(3);
    expect(s.entries.map((e) => e.id)).toEqual(["short_break", "mid_check", "long_focus"]);
    expect(s.entries.every((e) => e.enabled)).toBe(true);
    expect(s.entries.map((e) => e.idle_min)).toEqual([5, 10, 30]);
  });
});

describe("createProactiveSettings — get() returns a deep clone", () => {
  it("mutating the returned object/entries does not affect store state", () => {
    const store = createProactiveSettings();
    const s = store.get();
    s.enabled = false;
    s.entries[0].label = "hacked";
    s.entries.push({ id: "x", label: "x", context: "x", idle_min: 1, enabled: true });

    const again = store.get();
    expect(again.enabled).toBe(true);
    expect(again.entries[0].label).toBe("잠깐 환기");
    expect(again.entries).toHaveLength(3);
  });
});

describe("createProactiveSettings — addCue", () => {
  it("appends a blank cue with idle_min=10, persists, notifies, returns it", () => {
    const storage = fakeStorage(null);
    const store = createProactiveSettings({ storage });
    const cb = vi.fn();
    store.subscribe(cb);

    const cue = store.addCue();
    expect(cue.idle_min).toBe(10);
    expect(cue.label).toBe("");
    expect(cue.context).toBe("");
    expect(cue.enabled).toBe(true);
    expect(typeof cue.id).toBe("string");

    expect(store.get().entries).toHaveLength(4);
    expect(storage.saved).toHaveLength(1);
    expect(cb).toHaveBeenCalledTimes(1);
  });
});

describe("createProactiveSettings — updateCue", () => {
  it("applies a valid patch, persists, notifies once", () => {
    const storage = fakeStorage(null);
    const store = createProactiveSettings({ storage });
    const cb = vi.fn();
    store.subscribe(cb);

    store.updateCue("mid_check", { label: "체크", idle_min: 15, enabled: false });
    const c = store.get().entries.find((e) => e.id === "mid_check")!;
    expect(c.label).toBe("체크");
    expect(c.idle_min).toBe(15);
    expect(c.enabled).toBe(false);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(storage.saved).toHaveLength(1);
  });

  it("invalid idle_min (0) keeps prior value", () => {
    const store = createProactiveSettings();
    store.updateCue("short_break", { idle_min: 0 });
    expect(store.get().entries.find((e) => e.id === "short_break")!.idle_min).toBe(5);
  });

  it("invalid idle_min (non-finite) keeps prior value", () => {
    const store = createProactiveSettings();
    store.updateCue("short_break", { idle_min: Number.POSITIVE_INFINITY });
    expect(store.get().entries.find((e) => e.id === "short_break")!.idle_min).toBe(5);
  });

  it("empty label (after trim) keeps prior value", () => {
    const store = createProactiveSettings();
    store.updateCue("short_break", { label: "  " });
    expect(store.get().entries.find((e) => e.id === "short_break")!.label).toBe("잠깐 환기");
  });

  it("unknown id is a no-op", () => {
    const store = createProactiveSettings();
    const cb = vi.fn();
    store.subscribe(cb);
    store.updateCue("nope", { label: "x" });
    expect(cb).not.toHaveBeenCalled();
  });
});

describe("createProactiveSettings — removeCue", () => {
  it("removes by id, persists, notifies", () => {
    const storage = fakeStorage(null);
    const store = createProactiveSettings({ storage });
    const cb = vi.fn();
    store.subscribe(cb);

    store.removeCue("mid_check");
    expect(store.get().entries.map((e) => e.id)).toEqual(["short_break", "long_focus"]);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(storage.saved).toHaveLength(1);
  });

  it("unknown id is a no-op", () => {
    const store = createProactiveSettings();
    const cb = vi.fn();
    store.subscribe(cb);
    store.removeCue("nope");
    expect(store.get().entries).toHaveLength(3);
    expect(cb).not.toHaveBeenCalled();
  });
});

describe("createProactiveSettings — setEnabled", () => {
  it("setEnabled(false) persists and notifies", () => {
    const storage = fakeStorage(null);
    const store = createProactiveSettings({ storage });
    const cb = vi.fn();
    store.subscribe(cb);
    store.setEnabled(false);
    expect(store.get().enabled).toBe(false);
    expect(storage.saved).toHaveLength(1);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("same value is a no-op", () => {
    const storage = fakeStorage(null);
    const store = createProactiveSettings({ storage });
    const cb = vi.fn();
    store.subscribe(cb);
    store.setEnabled(true);
    expect(storage.saved).toHaveLength(0);
    expect(cb).not.toHaveBeenCalled();
  });
});

describe("createProactiveSettings — malformed storage", () => {
  it("entries with invalid idle_min (0) → falls back to defaults", () => {
    const malformed = {
      enabled: true,
      entries: [{ id: "a", label: "A", context: "c", idle_min: 0, enabled: true }],
    };
    const store = createProactiveSettings({ storage: fakeStorage(malformed) });
    expect(store.get().entries).toHaveLength(3);
  });

  it("entries with non-finite idle_min → falls back to defaults", () => {
    const malformed = {
      enabled: true,
      entries: [{ id: "a", label: "A", context: "c", idle_min: Infinity, enabled: true }],
    };
    const store = createProactiveSettings({ storage: fakeStorage(malformed) });
    expect(store.get().entries).toHaveLength(3);
  });
});

describe("createProactiveSettings — locale", () => {
  it("switches untouched seeded entries to the new locale", () => {
    const store = createProactiveSettings({ storage: fakeStorage(null), locale: "ko" });
    store.syncLocale("en");
    expect(store.get().entries[0].label).toBe("Quick break");
    expect(store.get().entries[0].context).toBe("");
  });

  it("seeds every entry with a label and an empty context", () => {
    const store = createProactiveSettings({ storage: fakeStorage(null), locale: "en" });
    expect(store.get().entries.map((e) => ({ label: e.label, context: e.context }))).toEqual([
      { label: "Quick break", context: "" },
      { label: "Check-in", context: "" },
      { label: "Long focus", context: "" },
    ]);
  });

  it("reseeds entries loaded from storage", () => {
    const store = createProactiveSettings({
      storage: fakeStorage(JSON.parse(JSON.stringify(defaultSettings("ko")))),
      locale: "ko",
    });
    store.syncLocale("en");
    expect(store.get().entries[0].label).toBe("Quick break");
  });

  it("reseeds stored entries seeded in another locale to the current one", () => {
    const store = createProactiveSettings({
      storage: fakeStorage(JSON.parse(JSON.stringify(defaultSettings("ko")))),
      locale: "en",
    });
    store.syncLocale("en");
    expect(store.get().entries).toEqual(defaultSettings("en").entries);
  });

  it("keeps edited entries when the locale changes", () => {
    const store = createProactiveSettings({ storage: fakeStorage(null), locale: "ko" });
    store.updateCue("short_break", { label: "My break" });
    store.syncLocale("en");
    expect(store.get().entries[0].label).toBe("My break");
  });

  it("switches a disabled built-in cue's text and keeps it disabled", () => {
    const store = createProactiveSettings({ storage: fakeStorage(null), locale: "ko" });
    const second = store.get().entries[1]!;
    store.updateCue(second.id, { enabled: false });
    store.syncLocale("en");
    const english = defaultSettings("en").entries[1]!;

    expect(store.get().entries[1]).toMatchObject({
      id: second.id,
      label: english.label,
      context: english.context,
      enabled: false,
    });
  });
  it("fresh storage + locale: en → English seed entries", () => {
    const store = createProactiveSettings({ storage: fakeStorage(null), locale: "en" });
    const s = store.get();
    const shortBreak = s.entries.find((e) => e.id === "short_break")!;
    expect(shortBreak.label).toBe("Quick break");
    expect(shortBreak.context).toBe("");
  });

  it("fresh storage + locale: ja → Japanese seed entries", () => {
    const store = createProactiveSettings({ storage: fakeStorage(null), locale: "ja" });
    const s = store.get();
    const midCheck = s.entries.find((e) => e.id === "mid_check")!;
    expect(midCheck.label).toBe("そろそろチェック");
    expect(midCheck.context).toBe("");
  });

  it("persisted settings + locale: en → persisted data wins, nothing overwritten", () => {
    const persisted: ProactiveSettings = {
      enabled: true,
      entries: [
        {
          id: "short_break",
          label: "user edited",
          context: "user edited context",
          idle_min: 7,
          enabled: true,
        },
      ],
    };
    const store = createProactiveSettings({ storage: fakeStorage(persisted), locale: "en" });
    const s = store.get();
    expect(s.entries).toEqual(persisted.entries);
  });
});
