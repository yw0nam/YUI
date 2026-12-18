import { describe, expect, it } from "vitest";
import { avatarFixture } from "../../config/load-test-helpers";
import {
  blinkEnvelope,
  bobEnvelope,
  breathOffset,
  damp,
  IDLE_RETURNED_MS,
  nextBlinkDelay,
  nextLookDelay,
  nextLookTarget,
  type Rng,
  swayOffsets,
} from "./cues";

/** Deterministic rng sequence (for tests). */
const seq = (values: number[]): Rng => {
  let i = 0;
  return () => values[i++ % values.length];
};

const KNOBS = avatarFixture().liveliness;

describe("ambient/cues — blink", () => {
  it("nextBlinkDelay gives the median for a z of 0 and clamps a low draw to blink_min_s", () => {
    expect(nextBlinkDelay(KNOBS, seq([0.5, 0.25]))).toBeCloseTo(2700);
    expect(nextBlinkDelay(KNOBS, () => 0.5)).toBe(1200);
  });

  it("nextBlinkDelay redraws a draw above blink_max_s", () => {
    expect(nextBlinkDelay(KNOBS, seq([0.5, 0, 0.5, 0.25]))).toBeCloseTo(2700);
  });

  it("nextBlinkDelay clamps to blink_max_s after 8 out-of-range draws", () => {
    expect(nextBlinkDelay(KNOBS, seq([0.5, 0]))).toBe(7000);
  });

  it("blinkEnvelope closes, holds and opens, and is 0 outside the window", () => {
    expect(blinkEnvelope(-5, KNOBS)).toBe(0);
    expect(blinkEnvelope(0, KNOBS)).toBe(0);
    expect(blinkEnvelope(80, KNOBS)).toBeCloseTo(1);
    expect(blinkEnvelope(100, KNOBS)).toBeCloseTo(1);
    expect(blinkEnvelope(120, KNOBS)).toBeCloseTo(1);
    expect(blinkEnvelope(250, KNOBS)).toBe(0);
    expect(blinkEnvelope(300, KNOBS)).toBe(0);
  });

  it("blinkEnvelope halves the close and open ramps", () => {
    expect(blinkEnvelope(40, KNOBS)).toBeCloseTo(0.5);
    expect(blinkEnvelope(185, KNOBS)).toBeCloseTo(0.5);
  });
});

describe("ambient/cues — breath", () => {
  it("is a sine: 0 at t=0, peak at quarter period, back to 0 at half/full period", () => {
    expect(breathOffset(0, KNOBS)).toBeCloseTo(0);
    expect(breathOffset(1, KNOBS)).toBeCloseTo(1);
    expect(breathOffset(3, KNOBS)).toBeCloseTo(-1);
    expect(breathOffset(4, KNOBS)).toBeCloseTo(0);
  });

  it("is periodic with breath_period_s", () => {
    expect(breathOffset(1, KNOBS)).toBeCloseTo(1);
    expect(breathOffset(1.234, KNOBS)).toBeCloseTo(breathOffset(5.234, KNOBS));
  });
});

describe("ambient/cues — sway", () => {
  it("stays within a bounded normalized range (|·| ≤ 1) across a long span", () => {
    for (let t = 0; t < 600; t += 0.37) {
      const s = swayOffsets(t, KNOBS);
      for (const v of [s.headYaw, s.headPitch, s.headRoll, s.spinePitch, s.spineRoll]) {
        expect(Math.abs(v)).toBeLessThanOrEqual(1.0001);
      }
    }
  });

  it("is non-static (changes over time → alive, not frozen)", () => {
    const a = swayOffsets(0, KNOBS);
    const b = swayOffsets(2.5, KNOBS);
    expect(a.headYaw).not.toBeCloseTo(b.headYaw);
  });

  it("swayOffsets cycles with the sway period bounds", () => {
    const k = { ...KNOBS, sway_min_period_s: 10, sway_max_period_s: 10 };
    for (const t of [0.7, 2.3, 4.1]) {
      const a = swayOffsets(t, k);
      const b = swayOffsets(t + 10, k);
      for (const key of ["headYaw", "headPitch", "headRoll", "spinePitch", "spineRoll"] as const) {
        expect(a[key]).toBeCloseTo(b[key]);
      }
    }
  });
});

describe("ambient/cues — one-shot bob", () => {
  it("is a single 0→1→0 hump, 0 outside the window", () => {
    expect(bobEnvelope(-1, IDLE_RETURNED_MS)).toBe(0);
    expect(bobEnvelope(0, IDLE_RETURNED_MS)).toBe(0);
    expect(bobEnvelope(IDLE_RETURNED_MS / 2, IDLE_RETURNED_MS)).toBeCloseTo(1);
    expect(bobEnvelope(IDLE_RETURNED_MS, IDLE_RETURNED_MS)).toBe(0);
    expect(bobEnvelope(IDLE_RETURNED_MS + 1, IDLE_RETURNED_MS)).toBe(0);
  });
});

describe("ambient/cues — damp", () => {
  it("moves toward the target and converges (frame-rate independent)", () => {
    let x = 0;
    for (let i = 0; i < 200; i++) x = damp(x, 1, 5, 1 / 60);
    expect(x).toBeCloseTo(1, 2);
  });

  it("is monotonic toward the target and never overshoots", () => {
    let x = 0;
    let prev = -Infinity;
    for (let i = 0; i < 100; i++) {
      x = damp(x, 1, 5, 1 / 60);
      expect(x).toBeGreaterThan(prev);
      expect(x).toBeLessThanOrEqual(1);
      prev = x;
    }
  });
});

describe("ambient/cues — look-around", () => {
  it("nextLookDelay within [look_min_s, look_max_s)", () => {
    expect(nextLookDelay(KNOBS, () => 0)).toBe(15000);
    expect(nextLookDelay(KNOBS, () => 0.999)).toBeLessThan(40000);
  });

  it("nextLookTarget yields small, bounded yaw/pitch", () => {
    const t = nextLookTarget(KNOBS, seq([0, 1])); // extremes
    expect(t.yaw).toBeCloseTo(-0.2094, 4);
    expect(t.pitch).toBeCloseTo(0.0873, 4);
  });
});
