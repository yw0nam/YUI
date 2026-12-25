/** character-availability.test.ts — the readiness meanings every staging reads: the six signal-driven ones one signal at a time, isStanding and isStandingFree across her posture, perch and peek, and canStartMotion. */

import { expect, it } from "vitest";
import type { Posture } from "../../contract";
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
    posture: () => "standing",
    perched: () => false,
    peeking: () => false,
    currentMotion: () => ({ kind: "ambient", transient: false }),
  });

const meanings = (a: CharacterAvailability): boolean[] => [
  a.isFree(),
  a.isConversationFree(),
  a.isInTurnBodyFree(),
  a.isInTurnReactionFree(),
  a.canClaimBody(),
  a.isStandingFree(),
];

it.each([
  ["no signal", null, [true, true, true, true, true, true]],
  ["away", "away", [false, true, false, false, false, false]],
  ["executor busy", "executorBusy", [false, true, false, false, false, false]],
  ["locomotion held", "locomotionHeld", [false, true, false, false, true, false]],
  ["turn in flight", "pipelineBusy", [false, false, true, true, true, true]],
  ["speech owed", "outstandingSpeech", [false, false, true, false, true, true]],
] as const)("%s: the six readiness meanings", (_name, on, expected) => {
  expect(meanings(withSignalOn(on))).toEqual(expected);
});

/** Her standing signals: posture, perch and peek; the other signals stay off. */
const withStanding = (
  posture: Posture["state"],
  perched: boolean,
  peeking: boolean,
): CharacterAvailability =>
  createCharacterAvailability({
    away: () => false,
    executorBusy: () => false,
    locomotionHeld: () => false,
    pipelineBusy: () => false,
    outstandingSpeech: () => false,
    posture: () => posture,
    perched: () => perched,
    peeking: () => peeking,
    currentMotion: () => ({ kind: "ambient", transient: false }),
  });

it.each([
  ["standing", "standing", false, false, true],
  ["sitting", "sitting", false, false, false],
  ["perched", "standing", true, false, false],
  ["peeking", "standing", false, true, false],
  ["peeking posture", "peeking", false, false, false],
  ["walking", "walking", false, false, false],
  ["climbing", "climbing", false, false, false],
  ["falling", "falling", false, false, false],
  ["dragging", "dragging", false, false, false],
] as const)("isStanding and isStandingFree when she is %s", (_name, posture, perched, peeking, expected) => {
  const availability = withStanding(posture, perched, peeking);
  expect([availability.isStanding(), availability.isStandingFree()]).toEqual([expected, expected]);
});

type StartSignals = {
  away: boolean;
  executorBusy: boolean;
  posture: Posture["state"];
  perched: boolean;
  peeking: boolean;
  motion: ReturnType<AvailabilitySignals["currentMotion"]>;
};

const withStart = (over: Partial<StartSignals> = {}): CharacterAvailability => {
  const s: StartSignals = {
    away: false,
    executorBusy: false,
    posture: "standing",
    perched: false,
    peeking: false,
    motion: { kind: "ambient", transient: false },
    ...over,
  };
  return createCharacterAvailability({
    away: () => s.away,
    executorBusy: () => s.executorBusy,
    locomotionHeld: () => false,
    pipelineBusy: () => false,
    outstandingSpeech: () => false,
    posture: () => s.posture,
    perched: () => s.perched,
    peeking: () => s.peeking,
    currentMotion: () => s.motion,
  });
};

it.each<[string, Partial<StartSignals>, boolean]>([
  ["all free", {}, true],
  ["sitting", { posture: "sitting" }, false],
  ["another motion playing", { motion: { kind: "oneshot", transient: false } }, false],
  ["a settings preview of an idle clip", { motion: { kind: "ambient", transient: true } }, false],
])("canStartMotion when she is %s", (_name, over, expected) => {
  expect(withStart(over).canStartMotion()).toBe(expected);
});
