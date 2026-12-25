/** gesture-gate.test.ts — the chance of a gesture at a spoken sentence, and when it never plays. */

import { expect, it } from "vitest";
import { createGestureGate } from "./gesture-gate";

it.each([
  ["a roll under half", true, false, 0.49, true],
  ["a roll at half", true, false, 0.5, false],
  ["no motion may start", false, false, 0.49, false],
  ["reduced motion", true, true, 0.49, false],
] as const)("the gesture gate opens for %s", (_name, canStartMotion, reducedMotion, random, expected) => {
  const gate = createGestureGate({
    canStartMotion: () => canStartMotion,
    reducedMotion: () => reducedMotion,
    random: () => random,
  });

  expect(gate()).toBe(expected);
});
