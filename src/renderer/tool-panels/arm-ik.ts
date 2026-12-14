/** Analytic two-bone tool-hand IK correction returning per-frame bone offset deltas. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { clamp01, easeInOut, smoothstep01 } from "./easing";
import {
  type Hand,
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

/** Distal fingertip extension past indexDistal along intermediate -> distal (metres). */
export const DISTAL_TIP_OFFSET_M = 0.012;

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
const FALLBACK_HAND_LEN_M = 0.11;

export interface ArmBones {
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  hand: THREE.Object3D;
  indexIntermediate?: THREE.Object3D | null;
  indexDistal?: THREE.Object3D | null;
}

export interface ArmChain {
  /** The hand this chain works tool panels with. */
  hand: Hand;
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  handBone: THREE.Object3D;
  indexIntermediate: THREE.Object3D | null;
  indexDistal: THREE.Object3D | null;
  l1: number;
  l2: number;
  handLen: number;
  armLen: number;
  uDirL: THREE.Vector3;
  lDirL: THREE.Vector3;
  restArmDir: THREE.Vector3;
  restShoulderWorld: THREE.Vector3;
  eY: THREE.Vector3;
  eZ: THREE.Vector3;
  anatBasisQ: THREE.Quaternion;
  anatBasisQInv: THREE.Quaternion;
  rodriguesR: number;
  rodriguesAlpha: number;
}

export interface ArmBoneDeltas {
  upper: THREE.Quaternion;
  lower: THREE.Quaternion;
  hand: THREE.Quaternion;
}

const distalPosScratch = new THREE.Vector3();
const proximalPosScratch = new THREE.Vector3();
const boneDirScratch = new THREE.Vector3();
const tempQuat = new THREE.Quaternion();
const restBasisMatrix = new THREE.Matrix4();
const targetBasisMatrix = new THREE.Matrix4();
const anatEuler = new THREE.Euler(0, 0, 0, "ZXY");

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

/** Index fingertip world position from the normalized skeleton (indexDistal + 12 mm extension). */
export function fingertipWorld(chain: ArmChain, out = new THREE.Vector3()): THREE.Vector3 {
  if (chain.indexDistal) {
    const distal = chain.indexDistal.getWorldPosition(distalPosScratch);
    const prev = chain.indexIntermediate
      ? chain.indexIntermediate.getWorldPosition(proximalPosScratch)
      : chain.handBone.getWorldPosition(proximalPosScratch);
    const dir = boneDirScratch.copy(distal).sub(prev);
    if (dir.lengthSq() > 1e-10) dir.normalize();
    else dir.copy(chain.restArmDir);
    return out.copy(distal).addScaledVector(dir, DISTAL_TIP_OFFSET_M);
  }
  const handPos = chain.handBone.getWorldPosition(distalPosScratch);
  const lowerPos = chain.lower.getWorldPosition(proximalPosScratch);
  const dir = boneDirScratch.copy(handPos).sub(lowerPos);
  if (dir.lengthSq() > 1e-10) dir.normalize();
  else dir.copy(chain.restArmDir);
  return out.copy(handPos).addScaledVector(dir, chain.handLen || FALLBACK_HAND_LEN_M);
}

/** Captures one hand's rest lengths and anatomical elbow-hinge basis from bones in rest T-pose. */
export function buildArmChain(bones: ArmBones, side: Hand): ArmChain {
  const { upper, lower, hand: handBone } = bones;
  const indexIntermediate = bones.indexIntermediate ?? null;
  const indexDistal = bones.indexDistal ?? null;

  upper.updateWorldMatrix(true, true);

  const upperPos = upper.getWorldPosition(new THREE.Vector3());
  const lowerPos = lower.getWorldPosition(new THREE.Vector3());
  const handPos = handBone.getWorldPosition(new THREE.Vector3());

  const l1 = upperPos.distanceTo(lowerPos);
  const l2 = lowerPos.distanceTo(handPos);

  const uDirW = lowerPos.clone().sub(upperPos).normalize();
  const lDirW = handPos.clone().sub(lowerPos).normalize();

  const upperWorldQInv = upper.getWorldQuaternion(new THREE.Quaternion()).invert();
  const lowerWorldQInv = lower.getWorldQuaternion(new THREE.Quaternion()).invert();

  const uDirL = uDirW.clone().applyQuaternion(upperWorldQInv).normalize();
  const lDirL = lDirW.clone().applyQuaternion(lowerWorldQInv).normalize();

  // Anatomical lower-arm basis: eY forearm axis, eZ elbow hinge, eX lateral dislocation axis.
  const eY = lDirL.clone().normalize();
  const worldUpLocal = new THREE.Vector3(0, 1, 0).applyQuaternion(lowerWorldQInv).normalize();
  const eZ = worldUpLocal.clone().addScaledVector(eY, -worldUpLocal.dot(eY)).normalize();
  // A rotation axis is a pseudovector: the left arm's hinge points the other way.
  if (side === "left") eZ.negate();
  const eX = new THREE.Vector3().crossVectors(eY, eZ).normalize();
  eZ.crossVectors(eX, eY).normalize();

  const anatBasisQ = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(eX, eY, eZ),
  );
  const anatBasisQInv = anatBasisQ.clone().invert();

  const eZcrossEY = new THREE.Vector3().crossVectors(eZ, eY);
  const rodriguesA = uDirL.dot(eY);
  const rodriguesB = uDirL.dot(eZcrossEY);
  const rodriguesR = Math.hypot(rodriguesA, rodriguesB);
  const rodriguesAlpha = Math.atan2(rodriguesB, rodriguesA);

  const chain: ArmChain = {
    hand: side,
    upper,
    lower,
    handBone,
    indexIntermediate,
    indexDistal,
    l1,
    l2,
    handLen: 0,
    armLen: 0,
    uDirL,
    lDirL,
    restArmDir: uDirW.clone(),
    restShoulderWorld: upperPos.clone(),
    eY,
    eZ,
    anatBasisQ,
    anatBasisQInv,
    rodriguesR,
    rodriguesAlpha,
  };

  const tipRest = fingertipWorld(chain, new THREE.Vector3());
  chain.handLen = handPos.distanceTo(tipRest);
  chain.armLen = chain.l1 + chain.l2 + chain.handLen;
  return chain;
}

/** Builds the `hand` arm chain from a loaded VRM's normalized bones; null if any required bone is missing. */
export function buildHandArmChain(vrm: VRM, hand: Hand): ArmChain | null {
  const upper = vrm.humanoid?.getNormalizedBoneNode(`${hand}UpperArm`) ?? null;
  const lower = vrm.humanoid?.getNormalizedBoneNode(`${hand}LowerArm`) ?? null;
  const handBone = vrm.humanoid?.getNormalizedBoneNode(`${hand}Hand`) ?? null;
  if (!upper || !lower || !handBone) return null;
  const indexIntermediate = vrm.humanoid?.getNormalizedBoneNode(`${hand}IndexIntermediate`) ?? null;
  const indexDistal = vrm.humanoid?.getNormalizedBoneNode(`${hand}IndexDistal`) ?? null;
  vrm.scene.updateMatrixWorld(true);
  return buildArmChain({ upper, lower, hand: handBone, indexIntermediate, indexDistal }, hand);
}

function localFromWorldQuaternion(
  node: THREE.Object3D,
  worldQ: THREE.Quaternion,
): THREE.Quaternion {
  const parent = node.parent;
  if (!parent) return worldQ.clone().normalize();
  const parentQ = parent.getWorldQuaternion(tempQuat);
  return parentQ.clone().invert().multiply(worldQ).normalize();
}

/** Computes side-effect-free bone offset deltas that land the fingertip on `targetTip` along the clip elbow hint. */
export function correctArmToTip(
  chain: ArmChain,
  targetTip: THREE.Vector3,
  weight: number,
): ArmBoneDeltas {
  const blend = clamp01(weight);
  if (blend <= 1e-4) {
    return {
      upper: new THREE.Quaternion(),
      lower: new THREE.Quaternion(),
      hand: new THREE.Quaternion(),
    };
  }

  chain.upper.updateWorldMatrix(true, true);

  const shoulderPos = chain.upper.getWorldPosition(new THREE.Vector3());
  const clipElbowPos = chain.lower.getWorldPosition(new THREE.Vector3());
  const clipWristPos = chain.handBone.getWorldPosition(new THREE.Vector3());
  const clipTipPos = fingertipWorld(chain, new THREE.Vector3());

  const clipUpperQ = chain.upper.quaternion.clone();
  const clipLowerQ = chain.lower.quaternion.clone();
  const clipHandQ = chain.handBone.quaternion.clone();
  const clipHandWorldQ = chain.handBone.getWorldQuaternion(new THREE.Quaternion());

  // Preserve forearm pronation/supination twist from the authored clip.
  const qAnatClip = tempQuat
    .copy(chain.anatBasisQInv)
    .multiply(clipLowerQ)
    .multiply(chain.anatBasisQ);
  anatEuler.setFromQuaternion(qAnatClip, "ZXY");
  const clipTwistRad = anatEuler.y;

  const handToTipWorld = clipTipPos.clone().sub(clipWristPos);
  let wristTarget = targetTip.clone().sub(handToTipWorld);

  const { l1, l2 } = chain;
  const maxCos = Math.min(0.996, chain.rodriguesR * 0.999);
  const minCos = Math.max(-0.92, -chain.rodriguesR * 0.999);
  const maxWristDist = Math.sqrt(Math.max(1e-6, l1 * l1 + l2 * l2 + 2 * l1 * l2 * maxCos));
  const minWristDist = Math.sqrt(Math.max(1e-6, l1 * l1 + l2 * l2 + 2 * l1 * l2 * minCos));

  const toWrist = wristTarget.clone().sub(shoulderPos);
  const rawWristDist = toWrist.length();
  if (rawWristDist > maxWristDist) {
    wristTarget = shoulderPos.clone().addScaledVector(toWrist.normalize(), maxWristDist);
  } else if (rawWristDist < minWristDist) {
    const dirFallback = rawWristDist > 1e-6 ? toWrist.normalize() : new THREE.Vector3(0, -1, 0);
    wristTarget = shoulderPos.clone().addScaledVector(dirFallback, minWristDist);
  }

  const dist = shoulderPos.distanceTo(wristTarget);
  const dir = wristTarget.clone().sub(shoulderPos).normalize();
  const alongShoulderToWrist = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const elbowLift = Math.sqrt(Math.max(0, l1 * l1 - alongShoulderToWrist * alongShoulderToWrist));

  // Elbow bend hint from the clip pose orthogonal to shoulder -> wrist.
  const pole = clipElbowPos.clone().sub(shoulderPos);
  pole.addScaledVector(dir, -pole.dot(dir));
  if (pole.lengthSq() < 1e-6) {
    pole.set(chain.hand === "left" ? 0.25 : -0.25, -0.88, -0.18);
    pole.addScaledVector(dir, -pole.dot(dir));
  }
  pole.normalize();

  const elbowSolved = shoulderPos
    .clone()
    .addScaledVector(dir, alongShoulderToWrist)
    .addScaledVector(pole, elbowLift);
  const upperSolvedDir = elbowSolved.clone().sub(shoulderPos).normalize();
  const lowerSolvedDir = wristTarget.clone().sub(elbowSolved).normalize();

  const cosAngle = THREE.MathUtils.clamp(
    upperSolvedDir.dot(lowerSolvedDir),
    -chain.rodriguesR,
    chain.rodriguesR,
  );
  const deltaAngle = Math.acos(
    THREE.MathUtils.clamp(cosAngle / Math.max(1e-6, chain.rodriguesR), -1, 1),
  );
  const thetaFlex = chain.rodriguesAlpha + deltaAngle;

  const qFlex = new THREE.Quaternion().setFromAxisAngle(chain.eZ, thetaFlex);
  const qTwist = new THREE.Quaternion().setFromAxisAngle(chain.eY, clipTwistRad);
  const solvedLowerQ = qFlex.clone().multiply(qTwist).normalize();

  const restUpperAxis = chain.uDirL;
  const flexedLowerAxis = chain.lDirL.clone().applyQuaternion(qFlex).normalize();
  const restNormal = new THREE.Vector3().crossVectors(restUpperAxis, flexedLowerAxis);
  if (restNormal.lengthSq() < 1e-8) restNormal.copy(chain.eZ);
  restNormal.normalize();
  const restBinormal = new THREE.Vector3().crossVectors(restNormal, restUpperAxis).normalize();
  restBasisMatrix.makeBasis(restUpperAxis, restBinormal, restNormal);

  const targetNormal = new THREE.Vector3().crossVectors(upperSolvedDir, lowerSolvedDir);
  if (targetNormal.lengthSq() < 1e-8) targetNormal.crossVectors(upperSolvedDir, pole);
  targetNormal.normalize();
  const targetBinormal = new THREE.Vector3().crossVectors(targetNormal, upperSolvedDir).normalize();
  targetBasisMatrix.makeBasis(upperSolvedDir, targetBinormal, targetNormal);

  restBasisMatrix.transpose();
  targetBasisMatrix.multiply(restBasisMatrix);
  const solvedUpperWorldQ = new THREE.Quaternion()
    .setFromRotationMatrix(targetBasisMatrix)
    .normalize();
  const solvedUpperQ = localFromWorldQuaternion(chain.upper, solvedUpperWorldQ);

  // Derive solved local hand rotation against the solved parent pose, then restore the clip pose.
  chain.upper.quaternion.copy(solvedUpperQ);
  chain.lower.quaternion.copy(solvedLowerQ);
  chain.upper.updateWorldMatrix(false, true);
  const solvedHandQ = localFromWorldQuaternion(chain.handBone, clipHandWorldQ);
  chain.upper.quaternion.copy(clipUpperQ);
  chain.lower.quaternion.copy(clipLowerQ);
  chain.upper.updateWorldMatrix(false, true);

  const blendedUpperQ =
    blend < 0.999 ? clipUpperQ.clone().slerp(solvedUpperQ, blend).normalize() : solvedUpperQ;
  const blendedLowerQ =
    blend < 0.999 ? clipLowerQ.clone().slerp(solvedLowerQ, blend).normalize() : solvedLowerQ;
  const blendedHandQ =
    blend < 0.999 ? clipHandQ.clone().slerp(solvedHandQ, blend).normalize() : solvedHandQ;

  return {
    upper: clipUpperQ.clone().invert().multiply(blendedUpperQ).normalize(),
    lower: clipLowerQ.clone().invert().multiply(blendedLowerQ).normalize(),
    hand: clipHandQ.clone().invert().multiply(blendedHandQ).normalize(),
  };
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
