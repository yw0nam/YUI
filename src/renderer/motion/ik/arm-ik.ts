/** Analytic two-bone arm IK: rest-chain capture and per-frame bone offset deltas, free of any tool-panel wiring. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";

/** Distal fingertip extension past indexDistal along intermediate -> distal (metres). */
export const DISTAL_TIP_OFFSET_M = 0.012;

const FALLBACK_HAND_LEN_M = 0.11;

export type ArmSide = "left" | "right";

export interface ArmBones {
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  hand: THREE.Object3D;
  indexIntermediate?: THREE.Object3D | null;
  indexDistal?: THREE.Object3D | null;
  middleProximal?: THREE.Object3D | null;
  middleIntermediate?: THREE.Object3D | null;
}

export interface ArmChain {
  /** The hand this chain works with. */
  hand: ArmSide;
  upper: THREE.Object3D;
  lower: THREE.Object3D;
  handBone: THREE.Object3D;
  indexIntermediate: THREE.Object3D | null;
  indexDistal: THREE.Object3D | null;
  middleProximal: THREE.Object3D | null;
  middleIntermediate: THREE.Object3D | null;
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
const tipPosScratch = new THREE.Vector3();
const midPosScratch = new THREE.Vector3();
const midTipScratch = new THREE.Vector3();
const tempQuat = new THREE.Quaternion();
const restBasisMatrix = new THREE.Matrix4();
const targetBasisMatrix = new THREE.Matrix4();
const anatEuler = new THREE.Euler(0, 0, 0, "ZXY");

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

/** Middle-finger world position: its intermediate bone, else its proximal, else the wrist-tip midpoint. */
export function midFingerWorld(chain: ArmChain, out = new THREE.Vector3()): THREE.Vector3 {
  if (chain.middleIntermediate) return chain.middleIntermediate.getWorldPosition(out);
  if (chain.middleProximal) return chain.middleProximal.getWorldPosition(out);
  const handPos = chain.handBone.getWorldPosition(midPosScratch);
  return out.copy(handPos).add(fingertipWorld(chain, midTipScratch)).multiplyScalar(0.5);
}

/** Captures one hand's rest lengths and anatomical elbow-hinge basis from bones in rest T-pose. */
export function buildArmChain(bones: ArmBones, side: ArmSide): ArmChain {
  const { upper, lower, hand: handBone } = bones;
  const indexIntermediate = bones.indexIntermediate ?? null;
  const indexDistal = bones.indexDistal ?? null;
  const middleProximal = bones.middleProximal ?? null;
  const middleIntermediate = bones.middleIntermediate ?? null;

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
    middleProximal,
    middleIntermediate,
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

/** Builds one side's arm chain from a loaded VRM's normalized bones; null if any required bone is missing. */
export function buildHandArmChain(vrm: VRM, side: ArmSide): ArmChain | null {
  const upper = vrm.humanoid?.getNormalizedBoneNode(`${side}UpperArm`) ?? null;
  const lower = vrm.humanoid?.getNormalizedBoneNode(`${side}LowerArm`) ?? null;
  const handBone = vrm.humanoid?.getNormalizedBoneNode(`${side}Hand`) ?? null;
  if (!upper || !lower || !handBone) return null;
  const indexIntermediate = vrm.humanoid?.getNormalizedBoneNode(`${side}IndexIntermediate`) ?? null;
  const indexDistal = vrm.humanoid?.getNormalizedBoneNode(`${side}IndexDistal`) ?? null;
  const middleProximal = vrm.humanoid?.getNormalizedBoneNode(`${side}MiddleProximal`) ?? null;
  const middleIntermediate =
    vrm.humanoid?.getNormalizedBoneNode(`${side}MiddleIntermediate`) ?? null;
  vrm.scene.updateMatrixWorld(true);
  return buildArmChain(
    {
      upper,
      lower,
      hand: handBone,
      indexIntermediate,
      indexDistal,
      middleProximal,
      middleIntermediate,
    },
    side,
  );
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

/** Computes side-effect-free bone offset deltas that land `clipAnchorWorld` on `targetWorld` along the clip elbow hint. */
export function correctArmToPoint(
  chain: ArmChain,
  clipAnchorWorld: THREE.Vector3,
  targetWorld: THREE.Vector3,
  weight: number,
): ArmBoneDeltas {
  const blend = THREE.MathUtils.clamp(weight, 0, 1);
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

  const handToAnchorWorld = clipAnchorWorld.clone().sub(clipWristPos);
  let wristTarget = targetWorld.clone().sub(handToAnchorWorld);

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

/** Computes side-effect-free bone offset deltas that land the fingertip on `targetTip` along the clip elbow hint. */
export function correctArmToTip(
  chain: ArmChain,
  targetTip: THREE.Vector3,
  weight: number,
): ArmBoneDeltas {
  return correctArmToPoint(chain, fingertipWorld(chain, tipPosScratch), targetTip, weight);
}
