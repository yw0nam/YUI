import { describe, expect, it } from "vitest";
import type { LivelinessKnobs } from "../../config/validators/avatar/types";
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

const KNOBS: LivelinessKnobs = {
  blink_median_s: 2.7,
  blink_sigma: 0.97,
  blink_min_s: 1.2,
  blink_max_s: 7.0,
  blink_close_ms: 80,
  blink_hold_ms: 40,
  blink_open_ms: 130,
  double_blink_chance: 0.15,
  double_blink_gap_min_ms: 180,
  double_blink_gap_max_ms: 260,
  gaze_shift_blink_cooldown_ms: 1500,
  breath_period_s: 4,
  breath_deg: 2.52,
  breath_spine_share: 0.4,
  sway_min_period_s: 5,
  sway_max_period_s: 14,
  sway_head_yaw_deg: 4.58,
  sway_head_pitch_deg: 2.86,
  sway_head_roll_deg: 2.86,
  sway_spine_pitch_deg: 2.01,
  sway_spine_roll_deg: 1.15,
  look_min_s: 15,
  look_max_s: 40,
  look_hold_min_s: 2,
  look_hold_max_s: 4,
  look_yaw_deg: 12,
  look_pitch_deg: 5,
  look_smooth: 1.8,
  accent_nod_min_deg: 3,
  accent_nod_max_deg: 4,
  accent_tilt_min_deg: 2.5,
  accent_tilt_max_deg: 3.5,
  accent_min_ms: 350,
  accent_max_ms: 450,
  accent_cooldown_ms: 600,
  clip_ramp_ms: 250,
  clip_breath_weight: 0.5,
};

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
      const s = swayOffsets(t);
      for (const v of [s.headYaw, s.headPitch, s.headRoll, s.spinePitch]) {
        expect(Math.abs(v)).toBeLessThanOrEqual(1.0001);
      }
    }
  });

  it("is non-static (changes over time → alive, not frozen)", () => {
    const a = swayOffsets(0);
    const b = swayOffsets(2.5);
    expect(a.headYaw).not.toBeCloseTo(b.headYaw);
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
    const t = nextLookTarget(seq([0, 1])); // extremes
    expect(Math.abs(t.yaw)).toBeLessThanOrEqual(0.3);
    expect(Math.abs(t.pitch)).toBeLessThanOrEqual(0.12);
  });
});
