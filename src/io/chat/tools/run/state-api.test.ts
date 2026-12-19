/** state-api.test.ts — yui.state.read() returns the shared StateSnapshot reader's snapshot. */

import { describe, expect, it, vi } from "vitest";
import type { StateSnapshot } from "../../../../contract";
import { createStateApi } from "./state-api";

const SNAPSHOT: StateSnapshot = {
  time: "2026-12-19T12:00:00+09:00",
  timezone: "Asia/Seoul",
  body: {
    posture: { state: "sitting", perched_on: { app: "Notes", edge: "top" } },
    since: 1_797_000_000_000,
    for_min: 5,
    place: "settings_stage",
    holding: "quit_pill",
    away: null,
    position: { x: 520, y: 740, monitor: 0 },
    moving: false,
    vrm_id: "carlotta",
    vrm_label: "Carlotta",
  },
  output: { voice: "on", bubble: "always" },
  frontmost: { app: "Notes", window_title: "Groceries", since: 1_797_000_000_000 },
  do_not_disturb: { kind: "focus", since: 1_797_000_000_000, ends_local: "12:25" },
  mood: {
    emotion_id: "happy",
    intensity: "medium",
    reason: "the walk",
    updated_at: 1_797_000_000_000,
    for_min: 12,
  },
  relations: [
    { target: "user", attitude: "warm", delta: 1, why: "stayed up", at: 1_797_000_000_000 },
  ],
  together: { first_met_on: "2026-11-02", day: 48 },
  last_together: "2026-12-19T09:00:00+09:00",
  characters: [
    { name: "Yui", open: true, me: false },
    { name: "Mika", open: true, me: true },
  ],
  running_since: "2026-12-19T09:00:00+09:00",
  permissions: { screen_recording: "granted" },
};

describe("createStateApi", () => {
  it("returns the reader's snapshot unchanged", async () => {
    const read = vi.fn(async () => SNAPSHOT);
    const deps = {
      startedAt: async () => 0,
      lastTogether: () => null,
      presets: () => [],
      openIds: () => [],
      selfId: () => "",
      screenRecording: async () => "granted",
      mood: () => null,
      together: () => null,
      read,
    };

    const state = await createStateApi(deps)();

    expect(state).toEqual(SNAPSHOT);
    expect(read).toHaveBeenCalledOnce();
  });

  it("reads afresh on each call", async () => {
    const first = { ...SNAPSHOT, last_together: "2026-12-19T09:00:00+09:00" };
    const second = { ...SNAPSHOT, last_together: "2026-12-19T11:30:00+09:00" };
    const read = vi.fn<() => Promise<StateSnapshot>>();
    read.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const deps = {
      startedAt: async () => 0,
      lastTogether: () => null,
      presets: () => [],
      openIds: () => [],
      selfId: () => "",
      screenRecording: async () => "granted",
      mood: () => null,
      together: () => null,
      read,
    };
    const state = createStateApi(deps);

    expect(await state()).toEqual(first);
    expect(await state()).toEqual(second);
  });
});
