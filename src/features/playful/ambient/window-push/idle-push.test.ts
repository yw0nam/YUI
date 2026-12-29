import { expect, it } from "vitest";
import type { WindowPushAction } from "../../../../contract";
import type { MoodEmotion } from "../../../../settings/mood/mood-store";
import { createIdlePush } from "./idle-push";

const MIN = 60_000;

function setup(
  opts: {
    mood?: MoodEmotion | null;
    canStartMotion?: boolean;
    isFree?: boolean;
    etiquetteAllows?: boolean;
  } = {},
) {
  const state = {
    now: 0,
    idleMs: 10_000,
    mood: (opts.mood ?? null) as MoodEmotion | null,
    canStartMotion: opts.canStartMotion ?? true,
    isFree: opts.isFree ?? true,
    etiquetteAllows: opts.etiquetteAllows ?? true,
    started: true,
    pushes: [] as WindowPushAction[],
  };
  const idlePush = createIdlePush({
    pushNearby: async (clip) => {
      state.pushes.push(clip);
      return state.started;
    },
    idleMs: () => state.idleMs,
    canStartMotion: () => state.canStartMotion,
    isFree: () => state.isFree,
    etiquetteAllows: () => state.etiquetteAllows,
    mood: () => state.mood,
    random: () => 0,
    getConfig: () => ({
      window_push_wait_min: [20, 40],
      window_push_idle_ms: 10_000,
    }),
    now: () => state.now,
  });
  return { state, idlePush };
}

it("pushes only once the user has been idle for 10 s", async () => {
  const { state, idlePush } = setup();
  state.now = 20 * MIN;
  state.idleMs = 9_999;

  await idlePush.onTick();
  expect(state.pushes).toEqual([]);

  state.idleMs = 10_000;
  await idlePush.onTick();
  expect(state.pushes).toEqual(["push"]);
});

it.each<[MoodEmotion | "neutral", WindowPushAction | "nothing"]>([
  ["neutral", "push"],
  ["happy", "push"],
  ["relaxed", "push"],
  ["angry", "kick"],
  ["sad", "nothing"],
  ["sleepy", "nothing"],
  ["embarrassed", "nothing"],
])("with a %s Mood, the idle push picks %s", async (mood, expected) => {
  const { state, idlePush } = setup({ mood: mood === "neutral" ? null : mood });
  state.now = 20 * MIN;

  await idlePush.onTick();

  expect(state.pushes).toEqual(expected === "nothing" ? [] : [expected]);
});

it.each([
  ["canStartMotion", { canStartMotion: false }],
  ["isFree", { isFree: false }],
  ["etiquetteAllows", { etiquetteAllows: false }],
] as const)("holds the push back when %s says no, and tries again on the next tick", async (gate, block) => {
  const { state, idlePush } = setup(block);
  state.now = 20 * MIN;

  await idlePush.onTick();
  expect(state.pushes).toEqual([]);

  state[gate] = true;
  state.now += 5_000;
  await idlePush.onTick();
  expect(state.pushes).toEqual(["push"]);
});

it("draws a new wait after a push that started, and retries one that found no window after 60 s", async () => {
  const { state, idlePush } = setup();

  state.now = 20 * MIN - 1;
  await idlePush.onTick();
  expect(state.pushes).toEqual([]);
  state.now = 20 * MIN;
  await idlePush.onTick();
  expect(state.pushes).toEqual(["push"]);

  // A fresh 20-minute wait from the push at 20 min: due again at 40 min.
  state.now = 40 * MIN - 1;
  await idlePush.onTick();
  expect(state.pushes).toEqual(["push"]);
  state.now = 40 * MIN;
  await idlePush.onTick();
  expect(state.pushes).toEqual(["push", "push"]);

  // A push that found no window is retried after 60 s, not on the next 5 s tick.
  state.started = false;
  state.now = 60 * MIN;
  await idlePush.onTick();
  state.now = 60 * MIN + 59_999;
  await idlePush.onTick();
  expect(state.pushes).toEqual(["push", "push", "push"]);
  state.now = 60 * MIN + 60_000;
  await idlePush.onTick();
  expect(state.pushes).toEqual(["push", "push", "push", "push"]);
});
