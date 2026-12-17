/** saccade — pure eye-saccade math (no three.js side effects, node-testable). */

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

/** One step of the saccade state. */
export function advanceSaccade(
  prev: SaccadeState,
  _dt: number,
  _knobs: GazeKnobs,
  _amplitude: { yawDeg: number; pitchDeg: number },
  _rng: () => number,
): SaccadeState {
  return prev;
}
