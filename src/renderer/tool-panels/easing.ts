/** Shared easing, angle wrapping, and looping playhead helpers for tool panels. */

import * as THREE from "three";

const SURFACE_BEZIER_X1 = 0.22;
const SURFACE_BEZIER_Y1 = 1.0;
const SURFACE_BEZIER_X2 = 0.36;
const SURFACE_BEZIER_Y2 = 1.0;

/** Clamps a number to [0, 1]. */
export const clamp01 = (value: number): number => THREE.MathUtils.clamp(value, 0, 1);

/** Cubic Hermite smoothstep on [0, 1]. */
export const smoothstep01 = (value: number): number => THREE.MathUtils.smoothstep(value, 0, 1);

/** Cubic ease-out curve on [0, 1]. */
export const easeOut = (progress: number): number => 1 - (1 - progress) ** 3;

/** Cubic ease-in-out curve on [0, 1]. */
export const easeInOut = (progress: number): number =>
  progress < 0.5 ? 4 * progress * progress * progress : 1 - (-2 * progress + 2) ** 3 / 2;

/** Wraps an angle in radians into (-pi, pi]. */
export const wrapAngle = (angleRad: number): number =>
  Math.atan2(Math.sin(angleRad), Math.cos(angleRad));

/** Evaluates CSS cubic-bezier(0.22, 1, 0.36, 1) at progress in [0, 1]. */
export function surfaceEase(progress: number): number {
  const x = clamp01(progress);
  if (x === 0 || x === 1) return x;
  let parameter = x;
  for (let i = 0; i < 6; i++) {
    const inv = 1 - parameter;
    const bezierX =
      3 * inv * inv * parameter * SURFACE_BEZIER_X1 +
      3 * inv * parameter * parameter * SURFACE_BEZIER_X2 +
      parameter * parameter * parameter;
    const slopeX =
      3 * inv * inv * SURFACE_BEZIER_X1 +
      6 * inv * parameter * (SURFACE_BEZIER_X2 - SURFACE_BEZIER_X1) +
      3 * parameter * parameter * (1 - SURFACE_BEZIER_X2);
    if (Math.abs(slopeX) < 1e-6) break;
    parameter = clamp01(parameter - (bezierX - x) / slopeX);
  }
  const inv = 1 - parameter;
  return (
    3 * inv * inv * parameter * SURFACE_BEZIER_Y1 +
    3 * inv * parameter * parameter * SURFACE_BEZIER_Y2 +
    parameter * parameter * parameter
  );
}

/** Inverse of `surfaceEase`: returns progress in [0, 1] whose `surfaceEase(progress)` equals `alpha`. */
export function inverseSurfaceEase(alpha: number): number {
  const y = clamp01(alpha);
  if (y === 0 || y === 1) return y;
  // With Y1 = Y2 = 1, cubic Bezier Y simplifies to 1 - (1 - t)^3.
  const parameter = 1 - Math.cbrt(1 - y);
  const inv = 1 - parameter;
  return clamp01(
    3 * inv * inv * parameter * SURFACE_BEZIER_X1 +
      3 * inv * parameter * parameter * SURFACE_BEZIER_X2 +
      parameter * parameter * parameter,
  );
}

/** True when a looping playhead advancing previous -> current crossed target within period. */
export function crossedFrame(
  previous: number,
  current: number,
  target: number,
  period: number,
): boolean {
  if (previous < 0) return false;
  if (current >= previous) return previous < target && current >= target;
  if (previous - current > period * 0.5) return previous < target || current >= target;
  return false;
}
