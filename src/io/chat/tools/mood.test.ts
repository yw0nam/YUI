import { describe, expect, it, vi } from "vitest";
import { createMoodStore, type MoodRecord } from "../../../settings/mood/mood-store";
import { TURN_STOPPED } from "./client-tools";
import { createSetMoodTool } from "./mood";

const NOW = new Date(2026, 11, 9, 9, 0).getTime();

/** In-memory storage that counts its writes. */
function memory() {
  let value: unknown = null;
  return {
    load: () => value as MoodRecord | null,
    save: vi.fn((state: unknown) => {
      value = state;
    }),
  };
}

function setup() {
  const storage = memory();
  const store = createMoodStore({ storage });
  const mood = { on: true };
  const tool = createSetMoodTool({ store, enabled: () => mood.on, now: () => NOW });
  return { tool, store, storage, mood };
}

describe("createSetMoodTool", () => {
  it("sets a happy medium Mood and the store reads it back", async () => {
    const { tool, store } = setup();

    expect(
      await tool.execute({ emotion_id: "happy", intensity: "medium", reason: "the walk" }),
    ).toBe("happy (medium)");
    expect(store.read(NOW)).toEqual({
      emotion_id: "happy",
      band: "medium",
      reason: "the walk",
      updated_at: NOW,
      floor_at: NOW + 5_253_954,
    });
  });

  it("clears the Mood and answers neutral", async () => {
    const { tool, store } = setup();
    await tool.execute({ emotion_id: "sad", intensity: "high", reason: "the rain" }, undefined, {
      turnId: "t1",
    });

    expect(await tool.execute({ emotion_id: null }, undefined, { turnId: "t2" })).toBe("neutral");
    expect(store.read(NOW)).toBeNull();
  });

  it.each([
    {
      args: { emotion_id: null, reason: "x" },
      result: "error: emotion_id null takes no other field",
    },
    {
      args: { emotion_id: "surprised", intensity: "low", reason: "x" },
      result: "error: surprised is a beat, not a lasting mood",
    },
    {
      args: { emotion_id: "thinking", intensity: "low", reason: "x" },
      result: "error: thinking is a beat, not a lasting mood",
    },
    {
      args: { emotion_id: "curious", intensity: "low", reason: "x" },
      result: "error: curious is a beat, not a lasting mood",
    },
    {
      args: { emotion_id: "neutral", intensity: "low", reason: "x" },
      result: "error: use emotion_id null to clear",
    },
    {
      args: { emotion_id: "content", intensity: "low", reason: "x" },
      result: "error: invalid field emotion_id",
    },
    { args: { intensity: "low", reason: "x" }, result: "error: invalid field emotion_id" },
    {
      args: { emotion_id: "happy", intensity: "very", reason: "x" },
      result: "error: invalid field intensity",
    },
    { args: { emotion_id: "happy", reason: "x" }, result: "error: invalid field intensity" },
    { args: { emotion_id: "happy", intensity: "low" }, result: "error: invalid field reason" },
    {
      args: { emotion_id: "happy", intensity: "low", reason: 5 },
      result: "error: invalid field reason",
    },
    {
      args: { emotion_id: "happy", intensity: "low", reason: "   " },
      result: "error: invalid field reason",
    },
    {
      args: { emotion_id: "happy", intensity: "low", reason: "x", mood: "high" },
      result: "error: unknown field mood",
    },
  ])("answers $result and writes nothing", async ({ args, result }) => {
    const { tool, store, storage } = setup();

    expect(await tool.execute(args)).toBe(result);
    expect(store.read(NOW)).toBeNull();
    expect(storage.save).not.toHaveBeenCalled();
  });

  it("keeps the first Mood for a turn and ignores a call with other arguments", async () => {
    const { tool, store } = setup();

    await tool.execute(
      { emotion_id: "happy", intensity: "medium", reason: "the walk" },
      undefined,
      { turnId: "t1" },
    );
    expect(
      await tool.execute({ emotion_id: "sad", intensity: "low", reason: "the rain" }, undefined, {
        turnId: "t1",
      }),
    ).toBe("ignored: mood already set this turn");
    expect(store.read(NOW)?.emotion_id).toBe("happy");
  });

  it("answers the same call twice with one result and writes once", async () => {
    const { tool, storage } = setup();
    const args = { emotion_id: "happy", intensity: "high", reason: "the walk" };

    expect(await tool.execute(args, undefined, { turnId: "t1" })).toBe("happy (high)");
    expect(await tool.execute(args, undefined, { turnId: "t1" })).toBe("happy (high)");
    expect(storage.save).toHaveBeenCalledTimes(1);
  });

  it("commits a valid call after an invalid one in the same turn", async () => {
    const { tool, store } = setup();

    expect(
      await tool.execute({ emotion_id: "neutral", intensity: "low", reason: "x" }, undefined, {
        turnId: "t1",
      }),
    ).toBe("error: use emotion_id null to clear");
    expect(
      await tool.execute({ emotion_id: "happy", intensity: "low", reason: "x" }, undefined, {
        turnId: "t1",
      }),
    ).toBe("happy (low)");
    expect(store.read(NOW)?.emotion_id).toBe("happy");
  });

  it("commits again on a new turn", async () => {
    const { tool, store } = setup();

    await tool.execute({ emotion_id: "happy", intensity: "low", reason: "a" }, undefined, {
      turnId: "t1",
    });
    expect(
      await tool.execute({ emotion_id: "sad", intensity: "high", reason: "b" }, undefined, {
        turnId: "t2",
      }),
    ).toBe("sad (high)");
    expect(store.read(NOW)?.emotion_id).toBe("sad");
  });

  it("answers error: mood is off and writes nothing while the switch is off", async () => {
    const { tool, storage, mood } = setup();
    mood.on = false;

    expect(await tool.execute({ emotion_id: "happy", intensity: "low", reason: "x" })).toBe(
      "error: mood is off",
    );
    expect(storage.save).not.toHaveBeenCalled();
  });

  it("declares the Mood switch, read when a call runs", () => {
    const { tool, mood } = setup();

    expect(tool.switch?.id).toBe("mood");
    expect(tool.switch?.on()).toBe(true);
    mood.on = false;
    expect(tool.switch?.on()).toBe(false);
  });

  it("refuses a stopped turn and writes nothing", async () => {
    const { tool, storage } = setup();

    expect(
      await tool.execute(
        { emotion_id: "happy", intensity: "low", reason: "x" },
        AbortSignal.abort(),
      ),
    ).toBe(TURN_STOPPED);
    expect(storage.save).not.toHaveBeenCalled();
  });

  it("stores an 81-character reason with a line break as 80 characters on one line", async () => {
    const { tool, store } = setup();
    const reason = `${"x".repeat(78)}\n${"y".repeat(2)}`;

    await tool.execute({ emotion_id: "happy", intensity: "low", reason });
    const stored = store.read(NOW);
    expect(stored).not.toBeNull();
    expect(stored?.reason).toBe(`${"x".repeat(78)} y`);
    expect(stored?.reason).toHaveLength(80);
    expect(stored?.reason).not.toContain("\n");
  });
});
