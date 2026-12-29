import { expect, it } from "vitest";
import { createIdlePush, type WindowPushClip } from "./idle-push";

const MIN = 60_000;

function setup() {
  const state = {
    now: 0,
    idleMs: 10_000,
    pushes: [] as WindowPushClip[],
  };
  const idlePush = createIdlePush({
    pushNearby: async (clip) => {
      state.pushes.push(clip);
      return true;
    },
    idleMs: () => state.idleMs,
    canStartMotion: () => true,
    isFree: () => true,
    etiquetteAllows: () => true,
    mood: () => null,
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
