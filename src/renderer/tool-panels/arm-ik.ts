/** Tool-panel clip weight envelopes; the two-bone arm IK solver itself lives in `../motion/ik/arm-ik`. */

import { clamp01, easeInOut, smoothstep01 } from "./easing";
import {
  PULL_FRONT_FRAME,
  PULL_SIDE_FRAME,
  PUSH_DRAG_START_FRAME,
  PUSH_FRAMES,
  PUSH_RELEASE_FRAME,
  PUZZLED_FRAMES,
  PUZZLED_POKE_CONTACT_FRAMES,
  PUZZLED_TAP_CONTACT_FRAMES,
  SOLVED_FAST_CONTACT_FRAMES,
  SOLVED_SLOW_CONTACT_FRAMES,
  TAP_CONTACT_FRAMES,
  TAP_FRAMES,
  type ToolClipId,
} from "./presentation";

export {
  type ArmBoneDeltas,
  type ArmBones,
  type ArmChain,
  buildArmChain,
  buildHandArmChain,
  correctArmToTip,
  DISTAL_TIP_OFFSET_M,
  fingertipWorld,
} from "../motion/ik/arm-ik";

const PULL_IK_RAMP_IN_FRAMES = 10;
const PUSH_IK_RAMP_OUT_FRAMES = 12;
const PLANE_PROJ_RAMP_FRAMES = 3;
const TAP_CONTACT_HOLD_FRAMES = 1.5;
const TAP_CONTACT_RAMP_FRAMES = 4.5;
const POKE_CONTACT_HOLD_FRAMES = 1;
const POKE_CONTACT_RAMP_FRAMES = 3;
const SOLVED_FAST_CONTACT_HOLD_FRAMES = 1;
const SOLVED_FAST_CONTACT_RAMP_FRAMES = 2.5;
const SOLVED_SLOW_CONTACT_HOLD_FRAMES = 2;
const SOLVED_SLOW_CONTACT_RAMP_FRAMES = 4;
// The firm press at solved f126 holds from f124 to f128.5, eased over two frames each side.
const SOLVED_DWELL_FROM_FRAME = 124;
const SOLVED_DWELL_TO_FRAME = 128.5;
const SOLVED_DWELL_RAMP_FRAMES = 2;

function circularDist(frameA: number, frameB: number, period: number): number {
  const diff = Math.abs(frameA - frameB) % period;
  return Math.min(diff, period - diff);
}

/** Weight of one fingertip contact: 1 within `hold` frames of it, eased to 0 at `ramp` frames. */
function contactWeight(distance: number, hold: number, ramp: number): number {
  if (distance <= hold) return 1;
  if (distance >= ramp) return 0;
  return 1 - smoothstep01((distance - hold) / (ramp - hold));
}

/** IK weight per clip: 1 keeps her fingertip on the panel, 0 leaves the authored clip free. */
export function armIkWeight(clip: ToolClipId | null, frame: number): number {
  if (clip === "tool_pull") {
    return frame < PULL_IK_RAMP_IN_FRAMES ? easeInOut(clamp01(frame / PULL_IK_RAMP_IN_FRAMES)) : 1;
  }
  if (clip === "tool_tap") return 1;
  if (clip === "tool_push") {
    const rampStart = PUSH_FRAMES - PUSH_IK_RAMP_OUT_FRAMES;
    return frame <= rampStart
      ? 1
      : 1 - easeInOut(clamp01((frame - rampStart) / PUSH_IK_RAMP_OUT_FRAMES));
  }
  if (clip === "tool_puzzled") {
    // Pinned at the opening taps and the middle pats, free through both head tilts (f46–f95, f143–f200).
    if (frame < 37) return 1;
    if (frame < 46) return 1 - easeInOut(clamp01((frame - 37) / 9));
    if (frame < 95) return 0;
    if (frame < 103) return easeInOut(clamp01((frame - 95) / 8));
    if (frame < 134) return 1;
    if (frame < 143) return 1 - easeInOut(clamp01((frame - 134) / 9));
    if (frame < 200) return 0;
    if (frame < 214) return easeInOut(clamp01((frame - 200) / 14));
    return 1;
  }
  if (clip === "tool_solved") {
    // Free through the bulb (f8–f38) and the hands-on-hips beat (f132–f166), pinned across the taps.
    if (frame < 41) return 0;
    if (frame < 45) return easeInOut(clamp01((frame - 41) / 4));
    if (frame <= 129) return 1;
    if (frame < 132) return 1 - easeInOut(clamp01((frame - 129) / 3));
    if (frame < 176) return 0;
    return easeInOut(clamp01((frame - 176) / 10));
  }
  return 0;
}

/** Envelope projecting the fingertip onto the held panel plane during contact windows. */
export function planeProjectionWeight(clip: ToolClipId | null, frame: number): number {
  if (clip === "tool_pull") {
    const start = PULL_SIDE_FRAME - PLANE_PROJ_RAMP_FRAMES;
    if (frame < start) return 0;
    if (frame < PULL_SIDE_FRAME) return smoothstep01((frame - start) / PLANE_PROJ_RAMP_FRAMES);
    if (frame <= PULL_FRONT_FRAME) return 1;
    if (frame < PULL_FRONT_FRAME + PLANE_PROJ_RAMP_FRAMES) {
      return 1 - smoothstep01((frame - PULL_FRONT_FRAME) / PLANE_PROJ_RAMP_FRAMES);
    }
    return 0;
  }
  if (clip === "tool_tap") {
    let best = 0;
    for (const contactFrame of TAP_CONTACT_FRAMES) {
      best = Math.max(
        best,
        contactWeight(
          circularDist(frame, contactFrame, TAP_FRAMES),
          TAP_CONTACT_HOLD_FRAMES,
          TAP_CONTACT_RAMP_FRAMES,
        ),
      );
    }
    return best;
  }
  if (clip === "tool_puzzled") {
    let best = 0;
    for (const contactFrame of PUZZLED_TAP_CONTACT_FRAMES) {
      best = Math.max(
        best,
        contactWeight(
          circularDist(frame, contactFrame, PUZZLED_FRAMES),
          TAP_CONTACT_HOLD_FRAMES,
          TAP_CONTACT_RAMP_FRAMES,
        ),
      );
    }
    for (const contactFrame of PUZZLED_POKE_CONTACT_FRAMES) {
      best = Math.max(
        best,
        contactWeight(
          circularDist(frame, contactFrame, PUZZLED_FRAMES),
          POKE_CONTACT_HOLD_FRAMES,
          POKE_CONTACT_RAMP_FRAMES,
        ),
      );
    }
    return best;
  }
  if (clip === "tool_solved") {
    let best = 0;
    for (const contactFrame of SOLVED_FAST_CONTACT_FRAMES) {
      best = Math.max(
        best,
        contactWeight(
          Math.abs(frame - contactFrame),
          SOLVED_FAST_CONTACT_HOLD_FRAMES,
          SOLVED_FAST_CONTACT_RAMP_FRAMES,
        ),
      );
    }
    for (const contactFrame of SOLVED_SLOW_CONTACT_FRAMES) {
      best = Math.max(
        best,
        contactWeight(
          Math.abs(frame - contactFrame),
          SOLVED_SLOW_CONTACT_HOLD_FRAMES,
          SOLVED_SLOW_CONTACT_RAMP_FRAMES,
        ),
      );
    }
    if (frame >= SOLVED_DWELL_FROM_FRAME && frame <= SOLVED_DWELL_TO_FRAME) return 1;
    if (
      frame >= SOLVED_DWELL_FROM_FRAME - SOLVED_DWELL_RAMP_FRAMES &&
      frame < SOLVED_DWELL_FROM_FRAME
    ) {
      best = Math.max(
        best,
        smoothstep01(
          (frame - (SOLVED_DWELL_FROM_FRAME - SOLVED_DWELL_RAMP_FRAMES)) / SOLVED_DWELL_RAMP_FRAMES,
        ),
      );
    } else if (
      frame > SOLVED_DWELL_TO_FRAME &&
      frame <= SOLVED_DWELL_TO_FRAME + SOLVED_DWELL_RAMP_FRAMES
    ) {
      best = Math.max(
        best,
        1 - smoothstep01((frame - SOLVED_DWELL_TO_FRAME) / SOLVED_DWELL_RAMP_FRAMES),
      );
    }
    return best;
  }
  if (clip === "tool_push") {
    const start = PUSH_DRAG_START_FRAME - PLANE_PROJ_RAMP_FRAMES;
    if (frame < start) return 0;
    if (frame < PUSH_DRAG_START_FRAME) {
      return smoothstep01((frame - start) / PLANE_PROJ_RAMP_FRAMES);
    }
    if (frame <= PUSH_RELEASE_FRAME) return 1;
    if (frame < PUSH_RELEASE_FRAME + PLANE_PROJ_RAMP_FRAMES) {
      return 1 - smoothstep01((frame - PUSH_RELEASE_FRAME) / PLANE_PROJ_RAMP_FRAMES);
    }
    return 0;
  }
  return 0;
}
