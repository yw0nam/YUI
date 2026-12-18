/** Conversation attention phase reducer: turns held phases into a gaze pose (no three.js). */

import type { AttentionKnobs } from "../../../config/validators/avatar/types";

export const ATTENTION_PHASES = ["speaking", "waiting", "listening", "composing"] as const;
export type AttentionPhase = (typeof ATTENTION_PHASES)[number];

export interface AttentionInput {
  held: ReadonlySet<AttentionPhase>;
  dt: number;
  reducedMotion: boolean;
}

export interface AttentionPose {
  /** Attention owns the gaze this frame. */
  active: boolean;
  /** Yaw offset from the gaze at the user; positive right, degrees. */
  avertYawDeg: number;
  /** Pitch offset from the gaze at the user; positive up, degrees. */
  avertPitchDeg: number;
  /** Damped composing head roll, degrees. */
  headRollDeg: number;
  /** True for exactly one call per nod. */
  nod: boolean;
  /** Head roll is still easing toward its target. */
  rolling: boolean;
}

export interface AttentionState {
  phase: AttentionPhase | null;
  active: boolean;
  lingerS: number;
  timerS: number;
  aversionS: number;
  avertYawDeg: number;
  avertPitchDeg: number;
  nodTimerS: number;
  rollSign: 1 | -1 | 0;
  headRollDeg: number;
  reduced: boolean;
  waitingFront: boolean;
}

export const REST_ATTENTION: AttentionState = {
  phase: null,
  active: false,
  lingerS: 0,
  timerS: 0,
  aversionS: 0,
  avertYawDeg: 0,
  avertPitchDeg: 0,
  nodTimerS: 0,
  rollSign: 0,
  headRollDeg: 0,
  reduced: false,
  waitingFront: false,
};

const REST_POSE: AttentionPose = {
  active: false,
  avertYawDeg: 0,
  avertPitchDeg: 0,
  headRollDeg: 0,
  nod: false,
  rolling: false,
};

export function advanceAttention(
  state: AttentionState,
  input: AttentionInput,
  knobs: AttentionKnobs,
  rng: () => number,
): { state: AttentionState; pose: AttentionPose } {
  void input;
  void knobs;
  void rng;
  return { state, pose: REST_POSE };
}
