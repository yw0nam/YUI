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

/** Below this |Δ| (degrees) the head roll snaps to its target. */
const SETTLE_EPS_DEG = 0.05;
/** Timers within this many seconds of zero count as run out (tolerates float rounding). */
const TIMER_EPS_S = 1e-9;

function randRange(min: number, max: number, rng: () => number): number {
  return min + (max - min) * rng();
}

/** Exponential damping toward a target, the same form as the ambient cues' damp. */
function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function drawSign(rng: () => number): 1 | -1 {
  return rng() < 0.5 ? -1 : 1;
}

/** Speaking and listening aversion: a random side and a pitch from level down to the configured depth. */
function drawAversion(
  knobs: AttentionKnobs,
  rng: () => number,
): { yawDeg: number; pitchDeg: number } {
  const sign = drawSign(rng);
  const yawDeg = sign * randRange(knobs.avert_yaw_min_deg, knobs.avert_yaw_max_deg, rng);
  const pitchDeg = randRange(-knobs.avert_pitch_down_deg, 0, rng);
  return { yawDeg, pitchDeg };
}

/** Waiting aversion: a random side and an upward pitch in the configured range. */
function drawWaitingAversion(
  knobs: AttentionKnobs,
  rng: () => number,
): { yawDeg: number; pitchDeg: number } {
  const sign = drawSign(rng);
  const yawDeg =
    sign * randRange(knobs.waiting_avert_yaw_min_deg, knobs.waiting_avert_yaw_max_deg, rng);
  const pitchDeg = randRange(
    knobs.waiting_avert_pitch_min_deg,
    knobs.waiting_avert_pitch_max_deg,
    rng,
  );
  return { yawDeg, pitchDeg };
}

export function advanceAttention(
  state: AttentionState,
  input: AttentionInput,
  knobs: AttentionKnobs,
  rng: () => number,
): { state: AttentionState; pose: AttentionPose } {
  const dt = Number.isFinite(input.dt) && input.dt > 0 ? input.dt : 0;
  const phase = ATTENTION_PHASES.find((p) => input.held.has(p)) ?? null;
  const reduced = input.reducedMotion;

  let lingerS = state.lingerS;
  let timerS = state.timerS;
  let aversionS = state.aversionS;
  let yaw = state.avertYawDeg;
  let pitch = state.avertPitchDeg;
  let nodTimerS = state.nodTimerS;
  let rollSign = state.rollSign;
  let waitingFront = state.waitingFront;
  let nod = false;

  const phaseChanged = phase !== state.phase;
  const reducedEntering = reduced && !state.reduced;
  const reducedLeaving = !reduced && state.reduced;

  // Effective phase and the speaking linger.
  let active = false;
  if (phase !== null) {
    active = true;
    lingerS = 0;
  } else if (state.phase === "speaking") {
    active = knobs.speaking_linger_s > 0;
    lingerS = active ? knobs.speaking_linger_s : 0;
    yaw = 0;
    pitch = 0;
    aversionS = 0;
  } else if (lingerS > 0) {
    lingerS -= dt;
    active = lingerS > TIMER_EPS_S;
    if (!active) lingerS = 0;
    yaw = 0;
    pitch = 0;
    aversionS = 0;
  } else {
    yaw = 0;
    pitch = 0;
    aversionS = 0;
  }

  if (phaseChanged) {
    timerS = 0;
    aversionS = 0;
    waitingFront = false;
    yaw = 0;
    pitch = 0;
    nodTimerS = 0;
    if (phase === "composing") {
      rollSign = drawSign(rng);
    } else if (phase === "listening") {
      timerS = knobs.listening_avert_gap_s;
      nodTimerS = randRange(knobs.listening_nod_min_s, knobs.listening_nod_max_s, rng);
      if (!reduced) nod = true;
    } else if (phase === "speaking") {
      timerS = randRange(knobs.speaking_avert_gap_min_s, knobs.speaking_avert_gap_max_s, rng);
    } else if (phase === "waiting") {
      timerS = randRange(knobs.waiting_hold_min_s, knobs.waiting_hold_max_s, rng);
      const target = drawWaitingAversion(knobs, rng);
      yaw = target.yawDeg;
      pitch = target.pitchDeg;
    }
  } else if (reducedEntering) {
    // Reset the aversion and nod timers fresh, without firing an onset nod.
    timerS = 0;
    aversionS = 0;
    waitingFront = false;
    yaw = 0;
    pitch = 0;
    nodTimerS = 0;
    if (phase === "listening") {
      timerS = knobs.listening_avert_gap_s;
      nodTimerS = randRange(knobs.listening_nod_min_s, knobs.listening_nod_max_s, rng);
    } else if (phase === "speaking") {
      timerS = randRange(knobs.speaking_avert_gap_min_s, knobs.speaking_avert_gap_max_s, rng);
    } else if (phase === "waiting") {
      timerS = randRange(knobs.waiting_hold_min_s, knobs.waiting_hold_max_s, rng);
      const target = drawWaitingAversion(knobs, rng);
      yaw = target.yawDeg;
      pitch = target.pitchDeg;
    }
  }

  if (!reduced && !phaseChanged && !reducedLeaving) {
    if (phase === "listening") {
      nodTimerS -= dt;
      if (nodTimerS <= TIMER_EPS_S) {
        nod = true;
        nodTimerS = randRange(knobs.listening_nod_min_s, knobs.listening_nod_max_s, rng);
      }
      if (aversionS > 0) {
        aversionS -= dt;
        if (aversionS <= TIMER_EPS_S) {
          aversionS = 0;
          yaw = 0;
          pitch = 0;
          timerS = knobs.listening_avert_gap_s;
        }
      } else {
        timerS -= dt;
        if (timerS <= TIMER_EPS_S) {
          const aversion = drawAversion(knobs, rng);
          yaw = aversion.yawDeg;
          pitch = aversion.pitchDeg;
          aversionS = knobs.listening_avert_s;
        }
      }
    } else if (phase === "speaking") {
      if (aversionS > 0) {
        aversionS -= dt;
        if (aversionS <= TIMER_EPS_S) {
          aversionS = 0;
          yaw = 0;
          pitch = 0;
          timerS = randRange(knobs.speaking_avert_gap_min_s, knobs.speaking_avert_gap_max_s, rng);
        }
      } else {
        timerS -= dt;
        if (timerS <= TIMER_EPS_S) {
          aversionS = randRange(knobs.speaking_avert_min_s, knobs.speaking_avert_max_s, rng);
          const aversion = drawAversion(knobs, rng);
          yaw = aversion.yawDeg;
          pitch = aversion.pitchDeg;
        }
      }
    } else if (phase === "waiting") {
      timerS -= dt;
      if (timerS <= TIMER_EPS_S) {
        if (waitingFront) {
          waitingFront = false;
          timerS = randRange(knobs.waiting_hold_min_s, knobs.waiting_hold_max_s, rng);
          const target = drawWaitingAversion(knobs, rng);
          yaw = target.yawDeg;
          pitch = target.pitchDeg;
        } else {
          waitingFront = true;
          timerS = knobs.waiting_front_s;
          yaw = 0;
          pitch = 0;
        }
      }
    }
  }

  const rollTarget = reduced
    ? 0
    : phase === "composing" && rollSign !== 0
      ? rollSign * knobs.composing_roll_deg
      : 0;
  let headRollDeg: number;
  let rolling: boolean;
  if (reduced) {
    headRollDeg = 0;
    rolling = false;
  } else {
    const next = damp(state.headRollDeg, rollTarget, knobs.roll_smooth, dt);
    if (Math.abs(next - rollTarget) < SETTLE_EPS_DEG) {
      headRollDeg = rollTarget;
      rolling = false;
    } else {
      headRollDeg = next;
      rolling = true;
    }
  }

  const visibleYaw = phase === null ? 0 : yaw;
  const visiblePitch = phase === null ? 0 : pitch;
  const pose: AttentionPose = {
    active,
    avertYawDeg: reduced ? 0 : visibleYaw,
    avertPitchDeg: reduced ? 0 : visiblePitch,
    headRollDeg,
    nod: reduced ? false : nod,
    rolling,
  };
  return {
    state: {
      phase,
      active,
      lingerS,
      timerS,
      aversionS,
      avertYawDeg: visibleYaw,
      avertPitchDeg: visiblePitch,
      nodTimerS,
      rollSign,
      headRollDeg,
      reduced,
      waitingFront,
    },
    pose,
  };
}
