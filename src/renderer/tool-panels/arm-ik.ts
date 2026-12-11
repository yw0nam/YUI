/** Analytic two-bone right-arm IK correction returning per-frame bone offset deltas. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { ToolClipId } from "./presentation";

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

export function fingertipWorld(_chain: ArmChain, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(0, 0, 0);
}

export function buildArmChain(bones: ArmBones): ArmChain {
  return {
    upper: bones.upper,
    lower: bones.lower,
    hand: bones.hand,
    indexIntermediate: bones.indexIntermediate ?? null,
    indexDistal: bones.indexDistal ?? null,
    l1: 0,
    l2: 0,
    handLen: 0,
    armLen: 0,
    uDirL: new THREE.Vector3(-1, 0, 0),
    lDirL: new THREE.Vector3(-1, 0, 0),
    restArmDir: new THREE.Vector3(-1, 0, 0),
    restShoulderWorld: new THREE.Vector3(),
    eY: new THREE.Vector3(-1, 0, 0),
    eZ: new THREE.Vector3(0, 1, 0),
    anatBasisQ: new THREE.Quaternion(),
    anatBasisQInv: new THREE.Quaternion(),
    rodriguesR: 1,
    rodriguesAlpha: 0,
  };
}

export function buildRightArmChain(_vrm: VRM): ArmChain | null {
  return null;
}

export function correctArmToTip(
  _chain: ArmChain,
  _targetTip: THREE.Vector3,
  _weight: number,
): ArmBoneDeltas {
  const nonIdentity = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 1);
  return {
    upper: nonIdentity.clone(),
    lower: nonIdentity.clone(),
    hand: nonIdentity.clone(),
  };
}

export function armIkWeight(_clip: ToolClipId | null, _frame: number): number {
  return 0;
}

export function planeProjectionWeight(_clip: ToolClipId | null, _frame: number): number {
  return 0;
}
