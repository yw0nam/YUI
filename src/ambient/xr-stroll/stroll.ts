/** The XR stroll planner: a pure state machine that dwells, walks, sits and attends over the detected space. */

import type { Seat, Space } from "./space";

export interface StrollPose {
  x: number;
  z: number;
  yaw: number;
}

export type StrollPhase =
  | { kind: "dwell"; leftMs: number }
  | {
      kind: "walk";
      to: { x: number; z: number };
      target: "point" | "seat" | "user";
      seat: Seat | null;
    }
  | { kind: "sit"; seat: Seat; leftMs: number }
  | { kind: "attend"; leftMs: number };

export interface StrollState {
  pose: StrollPose;
  phase: StrollPhase;
}

export interface StrollInput {
  space: Space | null;
  user: { x: number; z: number } | null;
  approach: boolean;
  held: boolean;
}

/** Starts her in a pause before the first stroll. */
export function initialStroll(pose: StrollPose): StrollState {
  return { pose, phase: { kind: "dwell", leftMs: 0 } };
}

export function stepXrStroll(
  state: StrollState,
  _dtMs: number,
  _input: StrollInput,
  _rng: () => number,
): StrollState {
  return state;
}
