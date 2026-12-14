/** character-availability.test.ts — the five readiness meanings every staging reads, one signal on at a time. */

import { expect, it } from "vitest";
import {
  type AvailabilitySignals,
  type CharacterAvailability,
  createCharacterAvailability,
} from "./character-availability";

type Signal = keyof AvailabilitySignals;

const withSignalOn = (on: Signal | null): CharacterAvailability =>
  createCharacterAvailability({
    away: () => on === "away",
    executorBusy: () => on === "executorBusy",
    locomotionHeld: () => on === "locomotionHeld",
    pipelineBusy: () => on === "pipelineBusy",
    outstandingSpeech: () => on === "outstandingSpeech",
  });

const meanings = (a: CharacterAvailability): boolean[] => [
  a.isFree(),
  a.isConversationFree(),
  a.isInTurnBodyFree(),
  a.isInTurnReactionFree(),
  a.canClaimBody(),
];

it.each([
  ["no signal", null, [true, true, true, true, true]],
  ["away", "away", [false, true, false, false, false]],
  ["executor busy", "executorBusy", [false, true, false, false, false]],
  ["locomotion held", "locomotionHeld", [false, true, false, false, true]],
  ["turn in flight", "pipelineBusy", [false, false, true, true, true]],
  ["speech owed", "outstandingSpeech", [false, false, true, false, true]],
] as const)("%s: the five readiness meanings", (_name, on, expected) => {
  expect(meanings(withSignalOn(on))).toEqual(expected);
});
