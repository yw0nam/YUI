/** Tests for createStageMood: reusing the window store for the same preset, or reading and reloading another preset's key. */

import { describe, expect, it, vi } from "vitest";
import { createFlagSettings } from "../persisted-store";
import { createMoodStore, type MoodStorage, type StoredMood } from "./mood-store";
import { createStageMood } from "./stage-mood";

const T0 = 1_000_000;

function fakeStorageBag() {
  const held = new Map<string, StoredMood | null>();
  const createdKeys: string[] = [];
  const storageFor = (presetId: string): MoodStorage => {
    createdKeys.push(presetId);
    return {
      load: () => held.get(presetId) ?? null,
      save: (value) => {
        held.set(presetId, value);
      },
    };
  };
  return { held, createdKeys, storageFor };
}

describe("createStageMood", () => {
  it("reuses the window store without creating storage when the foot and window name the same preset", () => {
    const { createdKeys, storageFor } = fakeStorageBag();
    const windowStore = createMoodStore({ storage: { load: () => null, save() {} } });
    const moodSwitch = createFlagSettings(true);
    const expected = windowStore.set(
      { emotion_id: "happy", intensity: "medium", reason: "Quiet afternoon" },
      T0,
    );

    const stage = createStageMood({
      footPresetId: "default",
      windowPresetId: "default",
      windowStore,
      moodSwitch,
      storageFor,
    });

    expect(stage.reader.read(T0)).toEqual(expected);
    expect(createdKeys).toEqual([]);

    const onWindowChange = vi.fn();
    windowStore.subscribe(onWindowChange);
    stage.reload();
    stage.dispose();
    const updated = windowStore.set(
      { emotion_id: "relaxed", intensity: "low", reason: "Rain outside" },
      T0,
    );
    expect(onWindowChange).toHaveBeenCalledOnce();
    expect(windowStore.read(T0)).toEqual(updated);
  });

  it("reads the foot preset's own key, reloads external writes to it, and ignores the window's own key", () => {
    const { held, createdKeys, storageFor } = fakeStorageBag();
    held.set("default", {
      emotion_id: "sad",
      intensity: "high",
      reason: "Window preset mood",
      updated_at: T0,
    });
    held.set("mio", {
      emotion_id: "happy",
      intensity: "medium",
      reason: "Foot preset mood",
      updated_at: T0,
    });
    const windowStore = createMoodStore({
      storage: {
        load: () => held.get("default") ?? null,
        save: (v) => void held.set("default", v),
      },
    });
    const moodSwitch = createFlagSettings(true);

    const stage = createStageMood({
      footPresetId: "mio",
      windowPresetId: "default",
      windowStore,
      moodSwitch,
      storageFor,
    });

    expect(stage.reader.read(T0)?.emotion_id).toBe("happy");
    expect(stage.reader.read(T0)?.reason).toBe("Foot preset mood");
    expect(createdKeys).toEqual(["mio"]);

    const onChange = vi.fn();
    stage.reader.subscribe(onChange);
    held.set("mio", {
      emotion_id: "sleepy",
      intensity: "low",
      reason: "Stayed up past midnight",
      updated_at: T0,
    });
    stage.reload();

    expect(onChange).toHaveBeenCalledOnce();
    expect(stage.reader.read(T0)?.emotion_id).toBe("sleepy");
    expect(stage.reader.read(T0)?.reason).toBe("Stayed up past midnight");

    // Writing to the window's own store does not affect the foot's reader.
    windowStore.set({ emotion_id: "angry", intensity: "high", reason: "Other character" }, T0);
    expect(stage.reader.read(T0)?.emotion_id).toBe("sleepy");
    expect(stage.reader.read(T0)?.reason).toBe("Stayed up past midnight");

    onChange.mockClear();
    stage.dispose();
    held.set("mio", {
      emotion_id: "relaxed",
      intensity: "medium",
      reason: "After dispose",
      updated_at: T0,
    });
    stage.reload();
    expect(onChange).not.toHaveBeenCalled();
  });
});
