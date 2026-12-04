/** The XR stroll planner: a pure state machine that dwells, walks, sits and attends over the detected space. */

import { isWalkable, type Seat, type Space } from "./space";

export interface StrollPose {
  x: number;
  z: number;
  /** Rotation about +Y; yaw 0 faces +Z. */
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
  /** The headset position on the floor. */
  user: { x: number; z: number } | null;
  /** A fed directive or motion arrived; it stays set until a step runs with both space and user. */
  approach: boolean;
  /** A fed motion is still playing. */
  held: boolean;
}

/** A calm indoor pace; foot sliding is accepted in the spike. */
const WALK_SPEED_MPS = 0.5;
/** She counts as arrived this close to her target. */
const ARRIVE_M = 0.05;
/** Conversational distance without entering the user's body. */
const USER_GAP_M = 0.8;
/** She mostly roams and sometimes sits. */
const SIT_CHANCE = 0.3;
/** The pause between strolls. */
const DWELL_MIN_MS = 4000;
const DWELL_MAX_MS = 10000;
/** A sit long enough to rest. */
const SIT_MIN_MS = 20000;
const SIT_MAX_MS = 40000;
/** She stands up before roaming again. */
const STAND_UP_MS = 2000;
/** How long she holds the user's attention. */
const ATTEND_MS = 20000;
/** The pause after attending. */
const ATTEND_TO_DWELL_MS = 3000;
/** The pause before she first roams. */
const START_DWELL_MS = 3000;
/** A roam point must be this far from where she stands. */
const ROAM_MIN_M = 1;
/** Stops sampling a floor that offers no far enough point. */
const ROAM_TRIES = 10;

function randomBetween(min: number, max: number, rng: () => number): number {
  return min + rng() * (max - min);
}

const dwellFor = (pose: StrollPose, leftMs: number): StrollState => ({
  pose,
  phase: { kind: "dwell", leftMs },
});

export function initialStroll(pose: StrollPose): StrollState {
  return dwellFor(pose, START_DWELL_MS);
}

function approach(state: StrollState, space: Space, user: { x: number; z: number }): StrollState {
  const dx = state.pose.x - user.x;
  const dz = state.pose.z - user.z;
  const distance = Math.hypot(dx, dz);
  if (distance === 0) {
    return { pose: state.pose, phase: { kind: "attend", leftMs: ATTEND_MS } };
  }
  const to = {
    x: user.x + (dx / distance) * USER_GAP_M,
    z: user.z + (dz / distance) * USER_GAP_M,
  };
  if (!isWalkable(space, to.x, to.z)) {
    const yaw = Math.atan2(user.x - state.pose.x, user.z - state.pose.z);
    return { pose: { ...state.pose, yaw }, phase: { kind: "attend", leftMs: ATTEND_MS } };
  }
  return { pose: state.pose, phase: { kind: "walk", to, target: "user", seat: null } };
}

function walkStep(
  state: StrollState,
  phase: Extract<StrollPhase, { kind: "walk" }>,
  dtMs: number,
  user: { x: number; z: number } | null,
  rng: () => number,
): StrollState {
  const dx = phase.to.x - state.pose.x;
  const dz = phase.to.z - state.pose.z;
  const distance = Math.hypot(dx, dz);
  const moved = Math.min((WALK_SPEED_MPS * dtMs) / 1000, distance);
  const pose = {
    x: distance === 0 ? state.pose.x : state.pose.x + (dx / distance) * moved,
    z: distance === 0 ? state.pose.z : state.pose.z + (dz / distance) * moved,
    yaw: distance === 0 ? state.pose.yaw : Math.atan2(dx, dz),
  };
  if (distance - moved > ARRIVE_M) return { pose, phase };

  if (phase.target === "seat" && phase.seat) {
    const leftMs = randomBetween(SIT_MIN_MS, SIT_MAX_MS, rng);
    return { pose, phase: { kind: "sit", seat: phase.seat, leftMs } };
  }
  if (phase.target === "user") {
    const yaw = user ? Math.atan2(user.x - pose.x, user.z - pose.z) : pose.yaw;
    return { pose: { ...pose, yaw }, phase: { kind: "attend", leftMs: ATTEND_MS } };
  }
  return dwellFor(pose, randomBetween(DWELL_MIN_MS, DWELL_MAX_MS, rng));
}

function dwellStep(
  state: StrollState,
  phase: Extract<StrollPhase, { kind: "dwell" }>,
  dtMs: number,
  space: Space,
  rng: () => number,
): StrollState {
  const leftMs = phase.leftMs - dtMs;
  if (leftMs > 0) return dwellFor(state.pose, leftMs);

  if (space.seats.length > 0 && rng() < SIT_CHANCE) {
    const index = Math.min(Math.floor(rng() * space.seats.length), space.seats.length - 1);
    const seat = space.seats[index];
    return {
      pose: state.pose,
      phase: { kind: "walk", to: { x: seat.x, z: seat.z }, target: "seat", seat },
    };
  }

  for (let tries = 0; tries < ROAM_TRIES; tries++) {
    const x = space.bounds.minX + rng() * (space.bounds.maxX - space.bounds.minX);
    const z = space.bounds.minZ + rng() * (space.bounds.maxZ - space.bounds.minZ);
    if (isWalkable(space, x, z) && Math.hypot(x - state.pose.x, z - state.pose.z) >= ROAM_MIN_M) {
      return {
        pose: state.pose,
        phase: { kind: "walk", to: { x, z }, target: "point", seat: null },
      };
    }
  }
  return dwellFor(state.pose, randomBetween(DWELL_MIN_MS, DWELL_MAX_MS, rng));
}

export function stepXrStroll(
  state: StrollState,
  dtMs: number,
  input: StrollInput,
  rng: () => number,
): StrollState {
  if (input.approach && input.space && input.user) return approach(state, input.space, input.user);

  if (!input.space) {
    if (state.phase.kind !== "dwell") return state;
    return dwellFor(state.pose, Math.max(0, state.phase.leftMs - dtMs));
  }

  switch (state.phase.kind) {
    case "dwell":
      return dwellStep(state, state.phase, dtMs, input.space, rng);
    case "walk":
      return walkStep(state, state.phase, dtMs, input.user, rng);
    case "sit": {
      const leftMs = state.phase.leftMs - dtMs;
      return leftMs > 0
        ? { pose: state.pose, phase: { kind: "sit", seat: state.phase.seat, leftMs } }
        : dwellFor(state.pose, STAND_UP_MS);
    }
    case "attend": {
      if (input.held) return state;
      const leftMs = state.phase.leftMs - dtMs;
      return leftMs > 0
        ? { pose: state.pose, phase: { kind: "attend", leftMs } }
        : dwellFor(state.pose, ATTEND_TO_DWELL_MS);
    }
  }
}

export function spawnPose(space: Space, user: { x: number; z: number } | null): StrollPose {
  const count = space.floor.length;
  const average = space.floor.reduce(
    (sum, point) => ({ x: sum.x + point.x / count, z: sum.z + point.z / count }),
    { x: 0, z: 0 },
  );
  let x = average.x;
  let z = average.z;
  if (!isWalkable(space, x, z)) {
    if (user) {
      x = user.x;
      z = user.z;
    } else if (space.floor[0]) {
      x = space.floor[0].x;
      z = space.floor[0].z;
    }
  }
  const yaw = user ? Math.atan2(user.x - x, user.z - z) : 0;
  return { x, z, yaw };
}
