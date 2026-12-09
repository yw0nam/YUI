import { describe, expect, it, vi } from "vitest";
import { createActiveMood } from "./active-mood";
import { createMoodStore } from "./mood-store";

/** A Mood switch a test flips by hand. */
function switchOf(initial: boolean) {
  let enabled = initial;
  const listeners = new Set<() => void>();
  return {
    enabled: () => enabled,
    subscribe: (cb: () => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    set(next: boolean) {
      enabled = next;
      for (const cb of listeners) cb();
    },
  };
}

const t0 = new Date(2026, 11, 9, 9, 0).getTime();

describe("createActiveMood", () => {
  it("reads nothing while the switch is off and the Mood once it is on", () => {
    const store = createMoodStore();
    const moodSwitch = switchOf(false);
    const active = createActiveMood({
      store,
      enabled: moodSwitch.enabled,
      subscribeEnabled: moodSwitch.subscribe,
    });
    store.set({ emotion_id: "happy", intensity: "high", reason: "the walk" }, t0);

    expect(active.read(t0)).toBeNull();

    moodSwitch.set(true);

    expect(active.read(t0)?.emotion_id).toBe("happy");
  });

  it("notifies on a switch change", () => {
    const moodSwitch = switchOf(false);
    const active = createActiveMood({
      store: createMoodStore(),
      enabled: moodSwitch.enabled,
      subscribeEnabled: moodSwitch.subscribe,
    });
    const seen = vi.fn();
    active.subscribe(seen);

    moodSwitch.set(true);

    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("notifies on a store change until its unsubscribe ends both sources", () => {
    const store = createMoodStore();
    const moodSwitch = switchOf(false);
    const active = createActiveMood({
      store,
      enabled: moodSwitch.enabled,
      subscribeEnabled: moodSwitch.subscribe,
    });
    const seen = vi.fn();
    const off = active.subscribe(seen);

    store.set({ emotion_id: "happy", intensity: "high", reason: "the walk" }, t0);
    expect(seen).toHaveBeenCalledTimes(1);

    off();
    store.set({ emotion_id: "sad", intensity: "low", reason: "the rain" }, t0);
    moodSwitch.set(true);

    expect(seen).toHaveBeenCalledTimes(1);
  });
});
