/**
 * fired-day-store.test.ts — per-id fired-day marks persisted across restarts.
 */

import { describe, expect, it, vi } from "vitest";
import type { PersistedStorage } from "../../../settings/persisted-store";
import { createFiredDayStore, dayKeyOf } from "./fired-day-store";

function storageOf(loaded: unknown) {
  const save = vi.fn();
  const storage = {
    load: () => loaded,
    save,
  } as unknown as PersistedStorage<Record<string, string>>;
  return { storage, save };
}

describe("dayKeyOf", () => {
  it("is the local year-month-date with a 0-based month, rolling over at midnight", () => {
    expect(dayKeyOf(new Date(2026, 5, 15, 23, 59, 59).getTime())).toBe("2026-5-15");
    expect(dayKeyOf(new Date(2026, 5, 16, 0, 0, 0).getTime())).toBe("2026-5-16");
  });
});

describe("fired_day_store — load", () => {
  it.each([null, "text", ["a"]])("starts empty from a non-object %j", (loaded) => {
    const { storage, save } = storageOf(loaded);
    const store = createFiredDayStore("k", storage);

    store.save();

    expect(save).toHaveBeenCalledWith({});
  });

  it("keeps string entries, drops others, and never answers for a prototype key", () => {
    const { storage } = storageOf({ a: "2026-5-15", bad: 123, nul: null });
    const store = createFiredDayStore("k", storage);

    expect(store.isFired("a", "2026-5-15")).toBe(true);
    expect(store.isFired("bad", "123")).toBe(false);
    expect(store.isFired("toString", "toString")).toBe(false);
    expect(store.isFired("__proto__", "x")).toBe(false);
  });
});

describe("fired_day_store — mark and save", () => {
  it("marks per id and day, saves all marks, or only the kept day's", () => {
    const { storage, save } = storageOf({ old: "2026-5-14" });
    const store = createFiredDayStore("k", storage);

    store.mark("a", "2026-5-15");
    expect(store.isFired("a", "2026-5-15")).toBe(true);
    expect(store.isFired("a", "2026-5-16")).toBe(false);

    store.save();
    store.save("2026-5-15");

    expect(save.mock.calls).toEqual([[{ old: "2026-5-14", a: "2026-5-15" }], [{ a: "2026-5-15" }]]);
  });
});
