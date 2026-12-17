/** saccade — pure eye-saccade math (no three.js side effects, node-testable). */

import * as THREE from "three";
import type { GazeKnobs } from "../../../config/validators/avatar/types";

/** Persistent eye-saccade offset (degrees) and its held target. */
export interface SaccadeState {
  yaw: number;
  pitch: number;
  targetYaw: number;
  targetPitch: number;
  waitS: number;
}

/** All-zero saccade (eyes at the gaze value). */
export const REST_SACCADE: SaccadeState = {
  yaw: 0,
  pitch: 0,
  targetYaw: 0,
  targetPitch: 0,
  waitS: 0,
};

/** Below this |Δ| (degrees) an offset snaps to its target. */
const SETTLE_EPS_DEG = 0.05;

/**
 * Advance the eye-saccade offset one step. A target is drawn at most once per wait interval and
 * clamped to the current amplitude; the offset eases toward it exponentially.
 */
export function advanceSaccade(
  prev: SaccadeState,
  dt: number,
  knobs: Pick<GazeKnobs, "saccadeMinS" | "saccadeMaxS" | "saccadeSmooth">,
  amplitude: { yawDeg: number; pitchDeg: number },
  rng: () => number,
): SaccadeState {
  let targetYaw = 0;
  let targetPitch = 0;
  let waitS = 0;
  if (amplitude.yawDeg !== 0 || amplitude.pitchDeg !== 0) {
    targetYaw = prev.targetYaw;
    targetPitch = prev.targetPitch;
    waitS = prev.waitS - dt;
    if (waitS <= 0) {
      targetYaw = (rng() * 2 - 1) * amplitude.yawDeg;
      targetPitch = (rng() * 2 - 1) * amplitude.pitchDeg;
      waitS = knobs.saccadeMinS + (knobs.saccadeMaxS - knobs.saccadeMinS) * rng();
    }
    targetYaw = THREE.MathUtils.clamp(targetYaw, -amplitude.yawDeg, amplitude.yawDeg);
    targetPitch = THREE.MathUtils.clamp(targetPitch, -amplitude.pitchDeg, amplitude.pitchDeg);
  }
  const step = (p: number, t: number): number => {
    const n = THREE.MathUtils.damp(p, t, knobs.saccadeSmooth, dt);
    return Math.abs(n - t) < SETTLE_EPS_DEG ? t : n;
  };
  return {
    yaw: step(prev.yaw, targetYaw),
    pitch: step(prev.pitch, targetPitch),
    targetYaw,
    targetPitch,
    waitS,
  };
}
