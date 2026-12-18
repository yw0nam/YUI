/**
 * Tests for ./attention — the pure conversation attention reducer.
 *
 * Scripted rng and literal times/angles; no three.js involved.
 */
import { describe, expect, it } from "vitest";
import { avatarFixture } from "../../../config/load-test-helpers";
import type { AttentionKnobs } from "../../../config/validators/avatar/types";
import {
  type AttentionPhase,
  type AttentionState,
  advanceAttention,
  REST_ATTENTION,
} from "./attention";

const KNOBS: AttentionKnobs = avatarFixture().attention;

/** Deterministic rng that cycles through the given draws. */
const seq = (values: readonly number[]): (() => number) => {
  let i = 0;
  return () => values[i++ % values.length]!;
};

function step(
  state: AttentionState,
  held: readonly AttentionPhase[],
  dt: number,
  opts: { rng?: () => number; reducedMotion?: boolean; knobs?: AttentionKnobs } = {},
) {
  return advanceAttention(
    state,
    { held: new Set(held), dt, reducedMotion: opts.reducedMotion ?? false },
    opts.knobs ?? KNOBS,
    opts.rng ?? (() => 0.5),
  );
}

/** The all-zero pose while attention is active. */
const AT_REST = {
  active: true,
  avertYawDeg: 0,
  avertPitchDeg: 0,
  headRollDeg: 0,
  nod: false,
  rolling: false,
};

describe("advanceAttention — phase priority", () => {
  it.each([
    [
      "speaking beats the rest",
      ["speaking", "waiting", "listening", "composing"] as AttentionPhase[],
      { ...AT_REST },
    ],
    [
      "waiting beats listening and composing",
      ["waiting", "listening", "composing"] as AttentionPhase[],
      { ...AT_REST, avertYawDeg: 15, avertPitchDeg: 10 },
    ],
    [
      "listening beats composing",
      ["listening", "composing"] as AttentionPhase[],
      { ...AT_REST, nod: true },
    ],
  ])("resolves the effective phase: %s", (_name, held, pose) => {
    const result = step(REST_ATTENTION, held, 0.1);
    expect(result.pose).toEqual(pose);
  });
});

describe("advanceAttention — speaking linger", () => {
  it("holds attention with zero aversion for speaking_linger_s after speaking", () => {
    const rng = seq([0, 0.5, 0.5, 0.5, 0.5]);
    let state = step(REST_ATTENTION, ["speaking"], 0, { rng }).state;
    const averted = step(state, ["speaking"], 4, { rng });
    state = averted.state;
    expect(averted.pose.avertYawDeg).toBe(12.5);
    expect(averted.pose.avertPitchDeg).toBe(-3);

    const lingerStart = step(state, [], 0.25, { rng });
    state = lingerStart.state;
    const midway = step(state, [], 0.5, { rng });
    state = midway.state;
    const ended = step(state, [], 0.5, { rng });
    expect([lingerStart.pose, midway.pose, ended.pose]).toEqual([
      { ...AT_REST },
      { ...AT_REST },
      { ...AT_REST, active: false },
    ]);
  });

  it("cancels the linger when any phase becomes held", () => {
    const rng = seq([0]);
    let state = step(REST_ATTENTION, ["speaking"], 0, { rng }).state;
    const lingering = step(state, [], 0.1, { rng });
    state = lingering.state;
    expect(lingering.pose.active).toBe(true);

    const listening = step(state, ["listening"], 0, { rng: () => 0.5 });
    state = listening.state;
    expect(listening.pose).toEqual({ ...AT_REST, nod: true });

    const released = step(state, [], 0.1, { rng: () => 0.5 });
    expect(released.pose.active).toBe(false);
  });

  it("does not linger after a phase other than speaking", () => {
    expect(step(REST_ATTENTION, [], 0.1).pose).toEqual({ ...AT_REST, active: false });
    const state = step(REST_ATTENTION, ["composing"], 0.1, { rng: () => 0.5 }).state;
    const ended = step(state, [], 0.1, { rng: () => 0.5 });
    expect(ended.pose).toEqual({
      active: false,
      avertYawDeg: 0,
      avertPitchDeg: 0,
      headRollDeg: 1.2380871209091215,
      nod: false,
      rolling: true,
    });
  });

  it("counts the linger down under reduced motion", () => {
    const rng = seq([0]);
    let state = step(REST_ATTENTION, ["speaking"], 0, { rng }).state;
    const start = step(state, [], 0.25, { rng, reducedMotion: true });
    state = start.state;
    const midway = step(state, [], 0.5, { rng, reducedMotion: true });
    state = midway.state;
    const ended = step(state, [], 0.5, { rng, reducedMotion: true });
    expect([start.pose.active, midway.pose.active, ended.pose.active]).toEqual([true, true, false]);
    expect([start.pose, midway.pose, ended.pose]).toEqual([
      { ...AT_REST },
      { ...AT_REST },
      { ...AT_REST, active: false },
    ]);
  });

  it("ends attention immediately when speaking_linger_s is zero", () => {
    const knobs = { ...KNOBS, speaking_linger_s: 0 };
    const rng = seq([0]);
    const state = step(REST_ATTENTION, ["speaking"], 0, { rng, knobs }).state;
    const ended = step(state, [], 0.1, { rng, knobs });
    expect(ended.pose).toEqual({ ...AT_REST, active: false });
  });

  it("does not linger after waiting is released", () => {
    const state = step(REST_ATTENTION, ["waiting"], 0, { rng: () => 0.5 }).state;
    const ended = step(state, [], 0.1, { rng: () => 0.5 });
    expect(ended.pose).toEqual({ ...AT_REST, active: false });
  });
});

describe("advanceAttention — phase transitions", () => {
  it("restarts timers on an effective phase change: gaps start at the user, waiting averted", () => {
    let state = step(REST_ATTENTION, ["listening"], 0, { rng: () => 0.5 }).state;
    const listening = step(state, ["listening"], 6.9, { rng: () => 0.5 });
    state = listening.state;
    expect(listening.pose.avertYawDeg).toBe(0);

    const speaking = step(state, ["speaking"], 0.1, { rng: () => 0.5 });
    state = speaking.state;
    expect(speaking.pose.avertYawDeg).toBe(0);
    expect(speaking.pose.avertPitchDeg).toBe(0);

    const waiting = step(state, ["waiting"], 0.1, { rng: () => 0.5 });
    state = waiting.state;
    expect(waiting.pose.avertYawDeg).toBe(15);
    expect(waiting.pose.avertPitchDeg).toBe(10);

    const backToListening = step(state, ["listening"], 0.1, { rng: () => 0.5 });
    state = backToListening.state;
    expect(backToListening.pose.avertYawDeg).toBe(0);
    const gap = step(state, ["listening"], 6.9, { rng: () => 0.5 });
    state = gap.state;
    expect(gap.pose.avertYawDeg).toBe(0);
    const aversion = step(state, ["listening"], 0.1, { rng: () => 0.5 });
    expect(aversion.pose.avertYawDeg).toBe(12.5);
    expect(aversion.pose.avertPitchDeg).toBe(-3);
  });

  it("keeps timers running when the effective phase stays the same", () => {
    let state = step(REST_ATTENTION, ["speaking", "listening"], 0, { rng: () => 0.5 }).state;
    const nearGapEnd = step(state, ["speaking", "listening"], 4.9, { rng: () => 0.5 });
    state = nearGapEnd.state;
    expect(nearGapEnd.pose.avertYawDeg).toBe(0);
    const averted = step(state, ["speaking"], 0.1, { rng: () => 0.5 });
    expect(averted.pose.avertYawDeg).toBe(12.5);
    expect(averted.pose.avertPitchDeg).toBe(-3);
  });
});

describe("advanceAttention — listening", () => {
  it("nods on onset and on its drawn delay, with averted pauses every gap", () => {
    const onset = step(REST_ATTENTION, ["listening"], 0, { rng: () => 0.5 });
    let state = onset.state;
    expect(onset.pose).toEqual({ ...AT_REST, nod: true });

    const schedule: Array<[number, Record<string, unknown>]> = [
      [3.9, { ...AT_REST }],
      [0.1, { ...AT_REST, nod: true }],
      [3, { ...AT_REST, avertYawDeg: 12.5, avertPitchDeg: -3 }],
      [1, { ...AT_REST, avertYawDeg: 12.5, avertPitchDeg: -3, nod: true }],
      [0.1, { ...AT_REST }],
      [6.9, { ...AT_REST, nod: true }],
      [0.1, { ...AT_REST, avertYawDeg: 12.5, avertPitchDeg: -3 }],
    ];
    const tail: unknown[] = [];
    for (const [dt] of schedule) {
      const next = step(state, ["listening"], dt, { rng: () => 0.5 });
      state = next.state;
      tail.push(next.pose);
    }
    expect(tail).toEqual(schedule.map(([, pose]) => pose));
  });

  it.each([
    ["negative sign, shortest yaw, deepest pitch", [0, 0, 0, 0], -10, -6],
    ["positive sign, longest yaw, level pitch", [0, 0.999, 1, 1], 15, 0],
    ["mid values", [0, 0.25, 0.5, 0.5], -12.5, -3],
  ])("draws the listening aversion angles (%s)", (_name, draws, yaw, pitch) => {
    const knobs = { ...KNOBS, listening_nod_min_s: 600, listening_nod_max_s: 600 };
    const rng = seq(draws);
    const state = step(REST_ATTENTION, ["listening"], 0, { rng, knobs }).state;
    const aversion = step(state, ["listening"], 7, { rng, knobs });
    expect(aversion.pose.avertYawDeg).toBe(yaw);
    expect(aversion.pose.avertPitchDeg).toBe(pitch);
  });
});

describe("advanceAttention — speaking", () => {
  it("avoids for a drawn duration after a drawn gap", () => {
    let state = step(REST_ATTENTION, ["speaking"], 0, { rng: () => 0.5 }).state;
    const poses: unknown[] = [];
    for (const dt of [4.9, 0.1, 1.8, 0.05, 5]) {
      const next = step(state, ["speaking"], dt, { rng: () => 0.5 });
      state = next.state;
      poses.push(next.pose);
    }
    expect(poses).toEqual([
      { ...AT_REST },
      { ...AT_REST, avertYawDeg: 12.5, avertPitchDeg: -3 },
      { ...AT_REST, avertYawDeg: 12.5, avertPitchDeg: -3 },
      { ...AT_REST },
      { ...AT_REST, avertYawDeg: 12.5, avertPitchDeg: -3 },
    ]);
  });

  it.each([
    ["shortest gap and duration", 0, 4, 1.5, -10, -6],
    ["longest gap and duration", 1, 6, 2.2, 15, 0],
  ])("draws the speaking gap and duration within bounds (%s)", (_name, draw, gap, duration, yaw, pitch) => {
    const rng = () => draw;
    let state = step(REST_ATTENTION, ["speaking"], 0, { rng }).state;
    const stillLooking = step(state, ["speaking"], gap - 0.1, { rng });
    state = stillLooking.state;
    expect(stillLooking.pose.avertYawDeg).toBe(0);

    const aversion = step(state, ["speaking"], 0.1, { rng });
    state = aversion.state;
    expect(aversion.pose.avertYawDeg).toBe(yaw);
    expect(aversion.pose.avertPitchDeg).toBe(pitch);

    const stillAverted = step(state, ["speaking"], duration - 0.1, { rng });
    state = stillAverted.state;
    expect(stillAverted.pose.avertYawDeg).toBe(yaw);
    const ended = step(state, ["speaking"], 0.1, { rng });
    expect(ended.pose.avertYawDeg).toBe(0);
    expect(ended.pose.avertPitchDeg).toBe(0);
  });

  it("draws the gap after a speaking aversion from the rng", () => {
    const runGap = (gapDraw: number) => {
      const rng = seq([0.5, 0.5, 0.5, 0.5, 0.5, gapDraw, 0.5, 0.5, 0.5, 0.5]);
      let state = step(REST_ATTENTION, ["speaking"], 0, { rng }).state;
      state = step(state, ["speaking"], 5, { rng }).state;
      state = step(state, ["speaking"], 1.85, { rng }).state;
      const before = step(state, ["speaking"], 3.9, { rng });
      const after = step(before.state, ["speaking"], 0.1, { rng });
      return { before: before.pose, after: after.pose };
    };
    expect(runGap(0)).toEqual({
      before: { ...AT_REST },
      after: { ...AT_REST, avertYawDeg: 12.5, avertPitchDeg: -3 },
    });
    expect(runGap(1)).toEqual({ before: { ...AT_REST }, after: { ...AT_REST } });
  });
});

describe("advanceAttention — waiting", () => {
  it("holds the aversion, passes the front, then holds another aversion", () => {
    let state = step(REST_ATTENTION, ["waiting"], 0, { rng: () => 0.5 }).state;
    const poses: unknown[] = [];
    for (const dt of [0, 3.4, 0.1, 0.4, 0.1]) {
      const next = step(state, ["waiting"], dt, { rng: () => 0.5 });
      state = next.state;
      poses.push(next.pose);
    }
    expect(poses).toEqual([
      { ...AT_REST, avertYawDeg: 15, avertPitchDeg: 10 },
      { ...AT_REST, avertYawDeg: 15, avertPitchDeg: 10 },
      { ...AT_REST },
      { ...AT_REST },
      { ...AT_REST, avertYawDeg: 15, avertPitchDeg: 10 },
    ]);
  });

  it.each([
    ["negative sign, shortest hold", [0, 0, 0, 0], 2.5, -12, 8],
    ["positive sign, longest hold", [1, 0.5, 1, 1], 4.5, 18, 12],
  ])("draws the waiting hold and angles within bounds (%s)", (_name, draws, hold, yaw, pitch) => {
    const rng = seq(draws);
    let state = step(REST_ATTENTION, ["waiting"], 0, { rng }).state;
    const held = step(state, ["waiting"], hold - 0.1, { rng });
    state = held.state;
    expect(held.pose.avertYawDeg).toBe(yaw);
    expect(held.pose.avertPitchDeg).toBe(pitch);
    const front = step(state, ["waiting"], 0.1, { rng });
    expect(front.pose.avertYawDeg).toBe(0);
    expect(front.pose.avertPitchDeg).toBe(0);
  });
});

describe("advanceAttention — composing head roll", () => {
  it.each([
    ["positive sign", 0.5, 5, 2.255941819529868],
    ["negative sign", 0, -5, -2.255941819529868],
  ])("damps the head roll toward the drawn sign (%s)", (_name, draw, settled, firstStep) => {
    let state = step(REST_ATTENTION, ["composing"], 0, { rng: () => draw }).state;
    const first = step(state, ["composing"], 0.1, { rng: () => draw });
    expect(first.pose.headRollDeg).toBe(firstStep);
    expect(first.pose.rolling).toBe(true);
    state = first.state;
    let last = first;
    for (let i = 0; i < 30; i++) {
      last = step(state, ["composing"], 0.1, { rng: () => draw });
      state = last.state;
    }
    expect(last.pose.headRollDeg).toBe(settled);
    expect(last.pose.rolling).toBe(false);
  });

  it("keeps the sign across composing and redraws it on a fresh entry", () => {
    let state = step(REST_ATTENTION, ["composing"], 0.1, { rng: () => 0 }).state;
    for (let i = 0; i < 30; i++) state = step(state, ["composing"], 0.1, { rng: () => 0 }).state;
    const settled = step(state, ["composing"], 0, { rng: () => 0 });
    expect(settled.pose.headRollDeg).toBe(-5);

    const toListening = step(state, ["listening"], 0.1, { rng: () => 0.5 });
    state = toListening.state;
    expect(toListening.pose.headRollDeg).toBe(-2.744058180470132);
    expect(toListening.pose.rolling).toBe(true);
    for (let i = 0; i < 30; i++) state = step(state, ["listening"], 0.1, { rng: () => 0.5 }).state;
    const eased = step(state, ["listening"], 0, { rng: () => 0.5 });
    expect(eased.pose.headRollDeg).toBe(0);
    expect(eased.pose.rolling).toBe(false);

    const reenter = step(state, ["composing"], 0.1, { rng: () => 0.5 });
    state = reenter.state;
    expect(reenter.pose.headRollDeg).toBe(2.255941819529868);
    expect(reenter.pose.rolling).toBe(true);
    for (let i = 0; i < 30; i++) state = step(state, ["composing"], 0.1, { rng: () => 0.5 }).state;
    const resettled = step(state, ["composing"], 0, { rng: () => 0.5 });
    expect(resettled.pose.headRollDeg).toBe(5);
    expect(resettled.pose.rolling).toBe(false);
  });

  it("snaps within 0.05° and stops rolling", () => {
    const state = step(REST_ATTENTION, ["composing"], 0.1, { rng: () => 0.5 }).state;
    const snap = step(state, ["composing"], 1, { rng: () => 0.5 });
    expect(snap.pose.headRollDeg).toBe(5);
    expect(snap.pose.rolling).toBe(false);
  });
});

describe("advanceAttention — reduced motion", () => {
  it("stays active with no nod or aversion while listening, and switches off fresh with no onset nod", () => {
    let state = step(REST_ATTENTION, ["listening"], 0, {
      rng: () => 0.5,
      reducedMotion: true,
    }).state;
    const reducedPoses: unknown[] = [];
    for (const dt of [10, 10]) {
      const next = step(state, ["listening"], dt, { rng: () => 0.5, reducedMotion: true });
      state = next.state;
      reducedPoses.push(next.pose);
    }
    expect(reducedPoses).toEqual([{ ...AT_REST }, { ...AT_REST }]);

    const resumed = step(state, ["listening"], 10, { rng: () => 0.5 });
    state = resumed.state;
    expect(resumed.pose).toEqual({ ...AT_REST });

    const nearNod = step(state, ["listening"], 3.9, { rng: () => 0.5 });
    state = nearNod.state;
    expect(nearNod.pose).toEqual({ ...AT_REST });
    const nod = step(state, ["listening"], 0.1, { rng: () => 0.5 });
    state = nod.state;
    expect(nod.pose).toEqual({ ...AT_REST, nod: true });
    const noAversionYet = step(state, ["listening"], 2.9, { rng: () => 0.5 });
    state = noAversionYet.state;
    expect(noAversionYet.pose.avertYawDeg).toBe(0);
    const aversion = step(state, ["listening"], 0.1, { rng: () => 0.5 });
    expect(aversion.pose.avertYawDeg).toBe(12.5);
    expect(aversion.pose.avertPitchDeg).toBe(-3);
  });

  it("resets the listening aversion and nod timers when reduced motion turns on", () => {
    const rng = () => 0.5;
    let state = step(REST_ATTENTION, ["listening"], 0, { rng }).state;
    state = step(state, ["listening"], 6, { rng }).state;
    state = step(state, ["listening"], 10, { rng, reducedMotion: true }).state;
    const resumed = step(state, ["listening"], 10, { rng });
    state = resumed.state;
    const gap = step(state, ["listening"], 6.9, { rng });
    state = gap.state;
    expect(gap.pose.avertYawDeg).toBe(0);
    const aversion = step(state, ["listening"], 0.1, { rng });
    expect(aversion.pose.avertYawDeg).toBe(12.5);
    expect(aversion.pose.avertPitchDeg).toBe(-3);
  });

  it("zeroes the composing roll at once and keeps the sign for the return", () => {
    let state = step(REST_ATTENTION, ["composing"], 0.1, { rng: () => 0.5 }).state;
    for (let i = 0; i < 30; i++) state = step(state, ["composing"], 0.1, { rng: () => 0.5 }).state;
    const reduced = step(state, ["composing"], 0.1, { rng: () => 0.5, reducedMotion: true });
    state = reduced.state;
    expect(reduced.pose.headRollDeg).toBe(0);
    expect(reduced.pose.rolling).toBe(false);
    const stillReduced = step(state, ["composing"], 1, { rng: () => 0.5, reducedMotion: true });
    state = stillReduced.state;
    expect(stillReduced.pose.headRollDeg).toBe(0);
    expect(stillReduced.pose.rolling).toBe(false);

    const back = step(state, ["composing"], 0.1, { rng: () => 0.5 });
    expect(back.pose.headRollDeg).toBe(2.255941819529868);
    expect(back.pose.rolling).toBe(true);
  });

  it("zeroes the waiting aversion while reduced motion is on and brings it back when off", () => {
    let state = step(REST_ATTENTION, ["waiting"], 0, {
      rng: () => 0.5,
      reducedMotion: true,
    }).state;
    const reduced = step(state, ["waiting"], 1, { rng: () => 0.5, reducedMotion: true });
    state = reduced.state;
    expect(reduced.pose).toEqual({ ...AT_REST });

    const back = step(state, ["waiting"], 0.1, { rng: () => 0.5 });
    expect(back.pose).toEqual({ ...AT_REST, avertYawDeg: 15, avertPitchDeg: 10 });
  });
});

describe("advanceAttention — dt bounds", () => {
  it("treats a non-finite, zero or negative dt as zero", () => {
    let state = step(REST_ATTENTION, ["listening"], 0, { rng: () => 0.5 }).state;
    const poses: unknown[] = [];
    for (const dt of [Number.NaN, Number.POSITIVE_INFINITY, -1, 0]) {
      const next = step(state, ["listening"], dt, { rng: () => 0.5 });
      state = next.state;
      poses.push(next.pose);
    }
    expect(poses).toEqual([{ ...AT_REST }, { ...AT_REST }, { ...AT_REST }, { ...AT_REST }]);

    const near = step(state, ["listening"], 3.9, { rng: () => 0.5 });
    state = near.state;
    expect(near.pose).toEqual({ ...AT_REST });
    const nod = step(state, ["listening"], 0.1, { rng: () => 0.5 });
    expect(nod.pose).toEqual({ ...AT_REST, nod: true });
  });

  it.each([
    [
      "waiting transition",
      () => {
        let state = step(REST_ATTENTION, ["waiting"], 0, { rng: () => 0.5 }).state;
        const front = step(state, ["waiting"], 1000, { rng: () => 0.5 });
        state = front.state;
        const hold = step(state, ["waiting"], 1000, { rng: () => 0.5 });
        return [front.pose, hold.pose];
      },
      [{ ...AT_REST }, { ...AT_REST, avertYawDeg: 15, avertPitchDeg: 10 }],
    ],
    [
      "speaking aversion transition",
      () => {
        let state = step(REST_ATTENTION, ["speaking"], 0, { rng: () => 0.5 }).state;
        const averted = step(state, ["speaking"], 1000, { rng: () => 0.5 });
        state = averted.state;
        const still = step(state, ["speaking"], 0, { rng: () => 0.5 });
        return [averted.pose, still.pose];
      },
      [
        { ...AT_REST, avertYawDeg: 12.5, avertPitchDeg: -3 },
        { ...AT_REST, avertYawDeg: 12.5, avertPitchDeg: -3 },
      ],
    ],
    [
      "listening nod",
      () => {
        const knobs = { ...KNOBS, listening_avert_gap_s: 10000 };
        let state = step(REST_ATTENTION, ["listening"], 0, { rng: () => 0.5, knobs }).state;
        const nod = step(state, ["listening"], 1000, { rng: () => 0.5, knobs });
        state = nod.state;
        const quiet = step(state, ["listening"], 0, { rng: () => 0.5, knobs });
        return [nod.pose, quiet.pose];
      },
      [{ ...AT_REST, nod: true }, { ...AT_REST }],
    ],
  ])("allows at most one %s per call however large dt is", (_name, run, expected) => {
    expect(run()).toEqual(expected);
  });
});
