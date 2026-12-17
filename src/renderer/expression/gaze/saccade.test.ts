/**
 * saccade.test.ts — pure eye-saccade math (node env).
 *
 * Expected values are hand-computed literals: with saccadeSmooth 16 and dt 0.0625 the
 * damping factor is 1 − e⁻¹, so after n steps the offset is target · (1 − e⁻ⁿ).
 */

import { describe, expect, it } from "vitest";
import type { GazeKnobs } from "../../../config/validators/avatar/types";
import { advanceSaccade } from "./saccade";

const KNOBS: GazeKnobs = {
  deadDeg: 2,
  headEngageDeg: 6,
  disengageDeg: 45,
  sensitivity: 30,
  maxHeadYaw: 50,
  maxHeadPitch: 30,
  eyeMaxDeg: 25,
  headNeckSplit: 0.6,
  smooth: 10,
  saccadeMinS: 0.5,
  saccadeMaxS: 1.5,
  saccadeYawDeg: 4,
  saccadePitchDeg: 2.5,
  saccadeTrackedDeg: 1.2,
  saccadeSmooth: 16,
  shiftDeg: 30,
};

const DT = 0.0625;

function scripted(...values: number[]): { rng: () => number; calls: () => number } {
  let i = 0;
  return {
    rng: () => values[i++] ?? 0,
    calls: () => i,
  };
}

describe("advanceSaccade", () => {
  it("holds the target until the countdown ends, then draws the target and wait", () => {
    const { rng, calls } = scripted(0.75, 0.25, 0.5);
    const start = { yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0, waitS: 0.125 };

    const waiting = advanceSaccade(start, DT, KNOBS, { yawDeg: 4, pitchDeg: 2.5 }, rng);
    expect([waiting.targetYaw, waiting.targetPitch, waiting.waitS]).toEqual([0, 0, 0.0625]);
    expect(calls()).toBe(0);

    const drawn = advanceSaccade(waiting, DT, KNOBS, { yawDeg: 4, pitchDeg: 2.5 }, rng);
    expect([drawn.targetYaw, drawn.targetPitch, drawn.waitS]).toEqual([2, -1.25, 1]);
    expect(calls()).toBe(3);
  });

  it("draws nothing and sets the target and wait to zero while the amplitude is zero", () => {
    const { rng, calls } = scripted(0.5);
    const prev = { yaw: 2, pitch: -1, targetYaw: 2, targetPitch: -1, waitS: 0 };
    const out = advanceSaccade(prev, DT, KNOBS, { yawDeg: 0, pitchDeg: 0 }, rng);
    expect([out.targetYaw, out.targetPitch, out.waitS]).toEqual([0, 0, 0]);
    expect(calls()).toBe(0);
  });

  it("damps the offset toward a held target over N steps of a fixed dt", () => {
    let s = { yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0, waitS: 0 };
    for (let i = 0; i < 3; i++) {
      s = advanceSaccade(s, DT, KNOBS, { yawDeg: 4, pitchDeg: 0 }, () => 1);
    }
    expect(s.yaw).toBeCloseTo(3.8008517, 5);
    expect(s.pitch).toBe(0);
    expect([s.targetYaw, s.waitS]).toEqual([4, 1.375]);
  });

  it("clamps the held target when the amplitude drops", () => {
    const prev = { yaw: 0, pitch: 0, targetYaw: 4, targetPitch: -2.5, waitS: 1 };
    const out = advanceSaccade(prev, DT, KNOBS, { yawDeg: 1.2, pitchDeg: 1.2 }, () => 0);
    expect([out.targetYaw, out.targetPitch, out.waitS]).toEqual([1.2, -1.2, 0.9375]);
  });

  it("reaches exactly zero and stays there when the amplitude is zero", () => {
    const { rng, calls } = scripted(0.5);
    let s = { yaw: 4, pitch: -2.5, targetYaw: 4, targetPitch: -2.5, waitS: 0.3 };
    for (let i = 0; i < 8; i++) {
      s = advanceSaccade(s, DT, KNOBS, { yawDeg: 0, pitchDeg: 0 }, rng);
    }
    expect(s.yaw).toBe(0);
    expect(s.pitch).toBe(0);
    expect([s.targetYaw, s.targetPitch, s.waitS]).toEqual([0, 0, 0]);

    const after = advanceSaccade(s, DT, KNOBS, { yawDeg: 0, pitchDeg: 0 }, rng);
    expect(after.yaw).toBe(0);
    expect(after.pitch).toBe(0);
    expect(calls()).toBe(0);
  });
});
