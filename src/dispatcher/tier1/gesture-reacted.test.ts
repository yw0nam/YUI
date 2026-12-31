/** gesture-reacted.test.ts — pairs a local gesture's realized reaction with its cue envelope. */

import { expect, it } from "vitest";
import type { BusEnvelope } from "../core/event-bus";
import { createGestureReactedPairer } from "./gesture-reacted";

function env(event_name: string, ts = 1_000): BusEnvelope {
  return { source: "os_event_watcher", event_name, ts, payload: {} };
}

it.each([
  ["user.tap_region", "proactive.touch_chest"],
  ["user.pat_start", "proactive.head_pat"],
  ["user.pat_end", "proactive.head_pat"],
  ["user.window_sit_drop", "proactive.window_sit"],
  ["user.peek_drop", "proactive.peek"],
  ["user.drag_start", "proactive.drag_held"],
])("stamps the realized reaction on the cue for %s, once", (gesture, cue) => {
  const pairer = createGestureReactedPairer();
  pairer.record(env(gesture), { face: "relaxed", motion: "head_pat" });

  expect(pairer.attach(env(cue)).payload).toEqual({
    reacted: { face: "relaxed", motion: "head_pat" },
  });
  expect(pairer.attach(env(cue)).payload).toEqual({});
});

it("does not attach a reaction from another time, another cue, a cleared pair or an empty record", () => {
  const pairer = createGestureReactedPairer();
  pairer.record(env("user.tap_region", 1_000), { face: "relaxed" });
  expect(pairer.attach(env("proactive.touch_chest", 2_000)).payload).toEqual({});
  expect(pairer.attach(env("proactive.head_pat", 1_000)).payload).toEqual({});
  pairer.clear();
  expect(pairer.attach(env("proactive.touch_chest", 1_000)).payload).toEqual({});

  const empty = createGestureReactedPairer();
  empty.record(env("user.tap_region"), {});
  expect(empty.attach(env("proactive.touch_chest")).payload).toEqual({});
});
