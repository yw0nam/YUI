/**
 * Tier 1 ambient — pure cue math.
 *
 * Every function here is a **side-effect-free pure function** — no dependency on VRM/DOM/clock.
 * Given time (ms/s) and rng, they return normalized 0..1 / -1..1 values. Actual bone/expression
 * writes and timers are handled by tier1.ts (the engine). → unit-test target (cues.test.ts).
 *
 * Amplitude (radians) is multiplied in by the engine. Here we only produce the "shape".
 */

import type { LivelinessKnobs } from "../../config/validators/avatar/types";

export const IDLE_RETURNED_MS = 900; // idle_returned slight upward gaze

/** rng is injectable for determinism/testing (defaults to Math.random). */
export type Rng = () => number;

/** Uniform random in [min, max). */
export function randRange(min: number, max: number, rng: Rng = Math.random): number {
  return min + (max - min) * rng();
}

/** Delay (ms) until the next blink. */
export function nextBlinkDelay(knobs: LivelinessKnobs, rng: Rng = Math.random): number {
  return randRange(knobs.blink_min_s * 1000, knobs.blink_max_s * 1000, rng);
}

/** Delay (ms) until the next look_around. */
export function nextLookDelay(knobs: LivelinessKnobs, rng: Rng = Math.random): number {
  return randRange(knobs.look_min_s * 1000, knobs.look_max_s * 1000, rng);
}

/** Total length (ms) of the blink envelope. */
export function blinkDurationMs(knobs: LivelinessKnobs): number {
  return knobs.blink_close_ms + knobs.blink_hold_ms + knobs.blink_open_ms;
}

/**
 * blink weight — given tMs elapsed since blink start, returns 0..1 (eye-closed amount).
 * Triangular pulse: 0 → (midpoint)1 → 0. 0 outside the window.
 */
export function blinkEnvelope(tMs: number, knobs: LivelinessKnobs): number {
  const total = blinkDurationMs(knobs);
  if (tMs <= 0 || tMs >= total) return 0;
  const half = total / 2;
  return tMs < half ? tMs / half : 1 - (tMs - half) / half;
}

/** breath sine — given elapsed seconds, returns -1..1. */
export function breathOffset(elapsedS: number, knobs: LivelinessKnobs): number {
  return Math.sin((elapsedS / knobs.breath_period_s) * Math.PI * 2);
}

/** Normalized idle_sway components (roughly -1..1). Irrational-ratio multi-frequency mix for non-repeating naturalness. */
interface SwayOffsets {
  headYaw: number;
  headPitch: number;
  headRoll: number;
  spinePitch: number;
}
export function swayOffsets(elapsedS: number): SwayOffsets {
  const t = elapsedS;
  return {
    headYaw: Math.sin(t * 0.37) * 0.6 + Math.sin(t * 0.13 + 1.1) * 0.4,
    headPitch: Math.sin(t * 0.27 + 1.3) * 0.6 + Math.sin(t * 0.11) * 0.4,
    headRoll: Math.sin(t * 0.21 + 0.5) * 0.5,
    spinePitch: Math.sin(t * 0.19 + 0.2) * 0.6,
  };
}

/**
 * One-shot bob (nod) peak — a single 0 → 1 → 0 hump. 0 outside the window.
 * Used by idle_returned (direction and amplitude decided by the engine).
 */
export function bobEnvelope(tMs: number, durationMs: number): number {
  if (tMs <= 0 || tMs >= durationMs) return 0;
  return Math.sin((tMs / durationMs) * Math.PI);
}

/**
 * Frame-rate-independent exponential damping — smoothly moves current toward target.
 * Larger lambda is faster. dt=seconds. (Same 1-exp(-k·dt) approach as the three-vrm lookat-advanced example.)
 */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/** look_around target — small yaw/pitch (radians). Kept modest around front-facing. */
interface LookTarget {
  yaw: number;
  pitch: number;
}
export function nextLookTarget(rng: Rng = Math.random): LookTarget {
  return {
    yaw: randRange(-0.3, 0.3, rng),
    pitch: randRange(-0.12, 0.12, rng),
  };
}
