/** Analytic two-bone right-arm IK correction returning per-frame bone offset deltas. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import {
  PULL_FRONT_FRAME,
  PULL_SIDE_FRAME,
  PUSH_DRAG_START_FRAME,
  PUSH_FRAMES,
  PUSH_RELEASE_FRAME,
  TAP_CONTACT_FRAMES,
  TAP_FRAMES,
  type ToolClipId,
} from "./presentation";

/** Distal fingertip extension past indexDistal along intermediate -> distal (metres). */
export const DISTAL_TIP_OFFSET_M = 0.012;

export interface ArmBones {
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  hand: THREE.Object3D;
  indexIntermediate?: THREE.Object3D | null;
  indexDistal?: THREE.Object3D | null;
}

export interface ArmChain {
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  hand: THREE.Object3D;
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

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _m1 = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _euler = new THREE.Euler(0, 0, 0, "ZXY");

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smoothstep = (x: number): number => {
  const k = clamp01(x);
  return k * k * (3 - 2 * k);
};
const easeInOut = (k: number): number => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);

function circularDist(a: number, b: number, period: number): number {
  const d = Math.abs(a - b) % period;
  return Math.min(d, period - d);
}

/** Index fingertip world position from the normalized skeleton (indexDistal + 12 mm extension). */
export function fingertipWorld(chain: ArmChain, out = new THREE.Vector3()): THREE.Vector3 {
  if (chain.indexDistal) {
    const distal = chain.indexDistal.getWorldPosition(_v1);
    const prev = chain.indexIntermediate
      ? chain.indexIntermediate.getWorldPosition(_v2)
      : chain.hand.getWorldPosition(_v2);
    const dir = _v3.copy(distal).sub(prev);
    if (dir.lengthSq() > 1e-10) dir.normalize();
    else dir.copy(chain.restArmDir);
    return out.copy(distal).addScaledVector(dir, DISTAL_TIP_OFFSET_M);
  }
  const handPos = chain.hand.getWorldPosition(_v1);
  const lowerPos = chain.lower.getWorldPosition(_v2);
  const dir = _v3.copy(handPos).sub(lowerPos);
  if (dir.lengthSq() > 1e-10) dir.normalize();
  else dir.copy(chain.restArmDir);
  return out.copy(handPos).addScaledVector(dir, chain.handLen || 0.11);
}

/** Captures right-arm rest lengths and anatomical elbow-hinge basis from bones in rest T-pose. */
export function buildArmChain(bones: ArmBones): ArmChain {
  const { upper, lower, hand } = bones;
  const indexIntermediate = bones.indexIntermediate ?? null;
  const indexDistal = bones.indexDistal ?? null;

  upper.updateWorldMatrix(true, true);

  const upperPos = upper.getWorldPosition(new THREE.Vector3());
  const lowerPos = lower.getWorldPosition(new THREE.Vector3());
  const handPos = hand.getWorldPosition(new THREE.Vector3());

  const l1 = upperPos.distanceTo(lowerPos);
  const l2 = lowerPos.distanceTo(handPos);

  const uDirW = lowerPos.clone().sub(upperPos).normalize();
  const lDirW = handPos.clone().sub(lowerPos).normalize();

  const upperWorldQInv = upper.getWorldQuaternion(new THREE.Quaternion()).invert();
  const lowerWorldQInv = lower.getWorldQuaternion(new THREE.Quaternion()).invert();

  const uDirL = uDirW.clone().applyQuaternion(upperWorldQInv).normalize();
  const lDirL = lDirW.clone().applyQuaternion(lowerWorldQInv).normalize();

  // Anatomical lower-arm basis: eY along forearm, eZ elbow hinge, eX lateral dislocation axis.
  const eY = lDirL.clone().normalize();
  const worldUpLocal = new THREE.Vector3(0, 1, 0).applyQuaternion(lowerWorldQInv).normalize();
  const eZ = worldUpLocal.clone().addScaledVector(eY, -worldUpLocal.dot(eY)).normalize();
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
    upper,
    lower,
    hand,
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

/** Builds the right-arm chain from a loaded VRM's normalized bones; null if any required bone is missing. */
export function buildRightArmChain(vrm: VRM): ArmChain | null {
  const upper = vrm.humanoid?.getNormalizedBoneNode("rightUpperArm") ?? null;
  const lower = vrm.humanoid?.getNormalizedBoneNode("rightLowerArm") ?? null;
  const hand = vrm.humanoid?.getNormalizedBoneNode("rightHand") ?? null;
  if (!upper || !lower || !hand) return null;
  const indexIntermediate = vrm.humanoid?.getNormalizedBoneNode("rightIndexIntermediate") ?? null;
  const indexDistal = vrm.humanoid?.getNormalizedBoneNode("rightIndexDistal") ?? null;
  vrm.scene.updateMatrixWorld(true);
  return buildArmChain({ upper, lower, hand, indexIntermediate, indexDistal });
}

function localFromWorldQuaternion(
  node: THREE.Object3D,
  worldQ: THREE.Quaternion,
): THREE.Quaternion {
  const parent = node.parent;
  if (!parent) return worldQ.clone().normalize();
  const parentQ = parent.getWorldQuaternion(_q1);
  return parentQ.clone().invert().multiply(worldQ).normalize();
}

/**
 * Computes per-frame bone offset deltas (to pass to `boneOffsets.add`) that land the right index
 * fingertip on `targetTip` while keeping the elbow on the clip pose's bend side. Leaves bones unmodified.
 */
export function correctArmToTip(
  chain: ArmChain,
  targetTip: THREE.Vector3,
  weight: number,
): ArmBoneDeltas {
  const w = clamp01(weight);
  if (w <= 1e-4) {
    return {
      upper: new THREE.Quaternion(),
      lower: new THREE.Quaternion(),
      hand: new THREE.Quaternion(),
    };
  }

  chain.upper.updateWorldMatrix(true, true);

  const shoulderPos = chain.upper.getWorldPosition(new THREE.Vector3());
  const clipElbowPos = chain.lower.getWorldPosition(new THREE.Vector3());
  const clipWristPos = chain.hand.getWorldPosition(new THREE.Vector3());
  const clipTipPos = fingertipWorld(chain, new THREE.Vector3());

  const clipUpperQ = chain.upper.quaternion.clone();
  const clipLowerQ = chain.lower.quaternion.clone();
  const clipHandQ = chain.hand.quaternion.clone();
  const clipHandWorldQ = chain.hand.getWorldQuaternion(new THREE.Quaternion());

  // Preserve forearm pronation/supination twist from the authored clip.
  const qAnatClip = _q1.copy(chain.anatBasisQInv).multiply(clipLowerQ).multiply(chain.anatBasisQ);
  _euler.setFromQuaternion(qAnatClip, "ZXY");
  const clipTwistRad = _euler.y;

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
  const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));

  // Elbow bend hint from the clip's own elbow direction orthogonal to shoulder -> wrist.
  const pole = clipElbowPos.clone().sub(shoulderPos);
  pole.addScaledVector(dir, -pole.dot(dir));
  if (pole.lengthSq() < 1e-6) {
    pole.set(-0.25, -0.88, -0.18);
    pole.addScaledVector(dir, -pole.dot(dir));
  }
  pole.normalize();

  const elbowSolved = shoulderPos.clone().addScaledVector(dir, a).addScaledVector(pole, h);
  const uStar = elbowSolved.clone().sub(shoulderPos).normalize();
  const vStar = wristTarget.clone().sub(elbowSolved).normalize();

  const cStar = THREE.MathUtils.clamp(uStar.dot(vStar), -chain.rodriguesR, chain.rodriguesR);
  const delta = Math.acos(THREE.MathUtils.clamp(cStar / Math.max(1e-6, chain.rodriguesR), -1, 1));
  const thetaFlex = chain.rodriguesAlpha + delta;

  const qFlex = new THREE.Quaternion().setFromAxisAngle(chain.eZ, thetaFlex);
  const qTwist = new THREE.Quaternion().setFromAxisAngle(chain.eY, clipTwistRad);
  const solvedLowerQ = qFlex.clone().multiply(qTwist).normalize();

  const b1 = chain.uDirL;
  const b2Prime = chain.lDirL.clone().applyQuaternion(qFlex).normalize();
  const f1 = b1.clone();
  const f3 = new THREE.Vector3().crossVectors(b1, b2Prime);
  if (f3.lengthSq() < 1e-8) f3.copy(chain.eZ);
  f3.normalize();
  const f2 = new THREE.Vector3().crossVectors(f3, f1).normalize();
  _m1.makeBasis(f1, f2, f3);

  const t1 = uStar.clone();
  const t3 = new THREE.Vector3().crossVectors(uStar, vStar);
  if (t3.lengthSq() < 1e-8) t3.crossVectors(uStar, pole);
  t3.normalize();
  const t2 = new THREE.Vector3().crossVectors(t3, t1).normalize();
  _m2.makeBasis(t1, t2, t3);

  _m1.transpose();
  _m2.multiply(_m1);
  const solvedUpperWorldQ = new THREE.Quaternion().setFromRotationMatrix(_m2).normalize();
  const solvedUpperQ = localFromWorldQuaternion(chain.upper, solvedUpperWorldQ);

  // Derive solved local hand rotation against the solved parent pose, then restore the clip pose.
  chain.upper.quaternion.copy(solvedUpperQ);
  chain.lower.quaternion.copy(solvedLowerQ);
  chain.upper.updateWorldMatrix(false, true);
  const solvedHandQ = localFromWorldQuaternion(chain.hand, clipHandWorldQ);
  chain.upper.quaternion.copy(clipUpperQ);
  chain.lower.quaternion.copy(clipLowerQ);
  chain.upper.updateWorldMatrix(false, true);

  const blendedUpperQ =
    w < 0.999 ? clipUpperQ.clone().slerp(solvedUpperQ, w).normalize() : solvedUpperQ;
  const blendedLowerQ =
    w < 0.999 ? clipLowerQ.clone().slerp(solvedLowerQ, w).normalize() : solvedLowerQ;
  const blendedHandQ =
    w < 0.999 ? clipHandQ.clone().slerp(solvedHandQ, w).normalize() : solvedHandQ;

  return {
    upper: clipUpperQ.clone().invert().multiply(blendedUpperQ).normalize(),
    lower: clipLowerQ.clone().invert().multiply(blendedLowerQ).normalize(),
    hand: clipHandQ.clone().invert().multiply(blendedHandQ).normalize(),
  };
}

/** IK weight envelope: ramps in over the pull's first 10 frames and out over the push's last 12. */
export function armIkWeight(clip: ToolClipId | null, frame: number): number {
  if (clip === "tool_pull") return frame < 10 ? easeInOut(clamp01(frame / 10)) : 1;
  if (clip === "tool_tap") return 1;
  if (clip === "tool_push") {
    const startDown = PUSH_FRAMES - 12;
    return frame <= startDown ? 1 : 1 - easeInOut(clamp01((frame - startDown) / 12));
  }
  return 0;
}

/** Envelope projecting the fingertip onto the held panel plane during contact windows. */
export function planeProjectionWeight(clip: ToolClipId | null, frame: number): number {
  if (clip === "tool_pull") {
    if (frame < PULL_SIDE_FRAME - 3) return 0;
    if (frame < PULL_SIDE_FRAME) return smoothstep((frame - (PULL_SIDE_FRAME - 3)) / 3);
    if (frame <= PULL_FRONT_FRAME) return 1;
    if (frame < PULL_FRONT_FRAME + 3) return 1 - smoothstep((frame - PULL_FRONT_FRAME) / 3);
    return 0;
  }
  if (clip === "tool_tap") {
    let best = 0;
    for (const cf of TAP_CONTACT_FRAMES) {
      const d = circularDist(frame, cf, TAP_FRAMES);
      if (d <= 1.5) return 1;
      if (d < 4.5) best = Math.max(best, 1 - smoothstep((d - 1.5) / 3));
    }
    return best;
  }
  if (clip === "tool_push") {
    if (frame < PUSH_DRAG_START_FRAME - 3) return 0;
    if (frame < PUSH_DRAG_START_FRAME) {
      return smoothstep((frame - (PUSH_DRAG_START_FRAME - 3)) / 3);
    }
    if (frame <= PUSH_RELEASE_FRAME) return 1;
    if (frame < PUSH_RELEASE_FRAME + 3) return 1 - smoothstep((frame - PUSH_RELEASE_FRAME) / 3);
    return 0;
  }
  return 0;
}
