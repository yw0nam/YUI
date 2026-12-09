/** state-api.test.ts — yui.state reports times as ISO 8601 with the local offset, who is open, the screen-recording permission, the Mood in force and the day count. */

const previousTz = process.env.TZ;
process.env.TZ = "Asia/Seoul";

import { afterAll, describe, expect, it } from "vitest";
import type { ActiveMood } from "../../../../settings/mood/mood-store";
import type { TogetherReading } from "../../../../settings/together/together-store";
import { createStateApi } from "./state-api";

afterAll(() => {
  process.env.TZ = previousTz;
});

const NOW = Date.UTC(2026, 10, 26, 0, 0, 0);

const deps = {
  startedAt: async () => Date.UTC(2026, 10, 26, 0, 0, 0),
  lastTogether: () => Date.UTC(2026, 10, 25, 15, 30, 0) as number | null,
  presets: () => [
    { id: "default", name: "Yui" },
    { id: "mika", name: "Mika" },
    { id: "rei", name: "Rei" },
  ],
  openIds: () => ["default", "mika"],
  selfId: () => "mika",
  screenRecording: async () => "granted",
  mood: (): ActiveMood | null => null,
  together: (): TogetherReading | null => null,
  now: () => NOW,
};

describe("createStateApi", () => {
  it("reports ISO times with the local offset, every character with who is open and who asks", async () => {
    expect(await createStateApi(deps)()).toEqual({
      running_since: "2026-11-26T09:00:00+09:00",
      last_together: "2026-11-26T00:30:00+09:00",
      characters: [
        { name: "Yui", open: true, me: false },
        { name: "Mika", open: true, me: true },
        { name: "Rei", open: false, me: false },
      ],
      permissions: { screen_recording: "granted" },
      mood: null,
      together: null,
    });
  });

  it("reports no last presence as null and a permission it does not know as unknown", async () => {
    const state = await createStateApi({
      ...deps,
      lastTogether: () => null,
      screenRecording: async () => "restricted",
    })();

    expect(state.last_together).toBeNull();
    expect(state.permissions).toEqual({ screen_recording: "unknown" });
  });

  it("reports the Mood in force with its decayed band and whole minutes since the write", async () => {
    const state = await createStateApi({
      ...deps,
      mood: () => ({
        emotion_id: "happy",
        band: "medium",
        reason: "the walk",
        updated_at: NOW - 12 * 60_000,
        floor_at: NOW + 60 * 60_000,
      }),
    })();

    expect(state.mood).toEqual({
      emotion_id: "happy",
      intensity: "medium",
      reason: "the walk",
      for_min: 12,
    });
  });

  it("reports the first meeting and the day count", async () => {
    const state = await createStateApi({
      ...deps,
      together: () => ({ first_met_on: "2026-12-01", day: 9 }),
    })();

    expect(state.together).toEqual({ first_met_on: "2026-12-01", day: 9 });
  });
});
