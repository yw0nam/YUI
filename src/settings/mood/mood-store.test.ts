import { describe, expect, it, vi } from "vitest";
import { createMoodStore, type MoodRecord } from "./mood-store";

/** In-memory storage that counts its writes and takes another window's. */
function memory(stored: unknown = null) {
  let value = stored;
  return {
    load: () => value as MoodRecord | null,
    save: vi.fn((record: MoodRecord | null) => {
      value = record;
    }),
    remote: (record: MoodRecord | null) => {
      value = record;
    },
  };
}

const MINUTE = 60_000;
const t0 = new Date(2026, 11, 9, 9, 0).getTime();

describe("createMoodStore", () => {
  it("reads a happy medium Mood as medium, then low, then none as it decays", () => {
    const store = createMoodStore({ storage: memory() });
    store.set({ emotion_id: "happy", intensity: "medium", reason: "the walk" }, t0);

    expect(store.read(t0)).toEqual({
      emotion_id: "happy",
      band: "medium",
      reason: "the walk",
      updated_at: t0,
      floor_at: t0 + 5_253_954,
    });
    expect(store.read(t0 + 30 * MINUTE)?.band).toBe("low");
    expect(store.read(t0 + 88 * MINUTE)).toBeNull();
  });

  it("names the first whole millisecond at which the Mood reads as none", () => {
    const store = createMoodStore({ storage: memory() });
    store.set({ emotion_id: "happy", intensity: "medium", reason: "the walk" }, t0);
    const floor = t0 + 5_253_954;

    expect(store.read(floor)).toBeNull();
    expect(store.read(floor - 1)?.emotion_id).toBe("happy");
  });

  it("reads a sad high Mood as high at ten minutes and medium at thirty", () => {
    const store = createMoodStore({ storage: memory() });
    store.set({ emotion_id: "sad", intensity: "high", reason: "the rain" }, t0);

    expect(store.read(t0 + 10 * MINUTE)?.band).toBe("high");
    expect(store.read(t0 + 30 * MINUTE)?.band).toBe("medium");
  });

  it("reads a time before the record was written as no time passed", () => {
    const store = createMoodStore({ storage: memory() });
    store.set({ emotion_id: "happy", intensity: "medium", reason: "the walk" }, t0);

    expect(store.read(t0 - 5 * MINUTE)).toEqual({
      emotion_id: "happy",
      band: "medium",
      reason: "the walk",
      updated_at: t0,
      floor_at: t0 + 5_253_954,
    });
  });

  it("reads without touching storage", () => {
    const storage = memory();
    const store = createMoodStore({ storage });
    store.set({ emotion_id: "relaxed", intensity: "low", reason: "quiet" }, t0);

    expect(storage.save).toHaveBeenCalledTimes(1);
    store.read(t0 + MINUTE);
    expect(storage.save).toHaveBeenCalledTimes(1);
  });

  it("reads nothing after clear", () => {
    const store = createMoodStore({ storage: memory() });
    store.set({ emotion_id: "happy", intensity: "high", reason: "the walk" }, t0);

    store.clear();

    expect(store.read(t0)).toBeNull();
  });

  it("reads nothing from a stored record with an unknown emotion", () => {
    const store = createMoodStore({
      storage: memory({
        emotion_id: "surprised",
        intensity: "high",
        reason: "the gift",
        updated_at: t0,
      }),
    });

    expect(store.read(t0)).toBeNull();
  });

  it("notifies on a set and on a reload from storage", () => {
    const storage = memory();
    const store = createMoodStore({ storage });
    const seen = vi.fn();
    store.subscribe(seen);

    store.set({ emotion_id: "relaxed", intensity: "low", reason: "quiet" }, t0);
    storage.remote({ emotion_id: "sad", intensity: "high", reason: "the rain", updated_at: t0 });
    store.reloadFromStorage();

    expect(seen).toHaveBeenCalledTimes(2);
  });
});
