/** Entrance-peek bottom-edge grip: holds both middle fingers on the bottom edge of the visible frame. */

import type { PerspectiveCamera } from "three";
import * as THREE from "three";
import type { VrmParticipant } from "../../vrm-participant";
import type { BoneOffsets } from "../bone-offsets/bone-offsets";
import {
  type ArmChain,
  type ArmSide,
  buildHandArmChain,
  correctArmToPoint,
  midFingerWorld,
} from "./arm-ik";

/** The entrance motion whose hands grip the bottom edge of the frame. */
export const BOTTOM_EDGE_ENTRANCE_ID = "entrance_peek";

const GRIP_RISE_FROM_S = 0.45;
const GRIP_RISE_TO_S = 0.7;
const RIGHT_RELEASE_FROM_S = 3.3;
const RIGHT_RELEASE_TO_S = 3.6;
const LEFT_RELEASE_FROM_S = 4.7;
const LEFT_RELEASE_TO_S = 4.95;
const WEIGHT_EPSILON = 1e-4;

const projectionScratch = new THREE.Matrix4();

/** Per-hand grip weight across the entrance clip: both rise together, the right hand leaves first for "shh". */
export function bottomEdgeGripWeights(timeS: number): { left: number; right: number } {
  if (!Number.isFinite(timeS) || timeS <= GRIP_RISE_FROM_S || timeS >= LEFT_RELEASE_TO_S) {
    return { left: 0, right: 0 };
  }
  const rise = THREE.MathUtils.smoothstep(timeS, GRIP_RISE_FROM_S, GRIP_RISE_TO_S);
  const left =
    rise * (1 - THREE.MathUtils.smoothstep(timeS, LEFT_RELEASE_FROM_S, LEFT_RELEASE_TO_S));
  const right =
    rise * (1 - THREE.MathUtils.smoothstep(timeS, RIGHT_RELEASE_FROM_S, RIGHT_RELEASE_TO_S));
  return { left, right };
}

/**
 * World Y at the canvas bottom for the column `(worldX, worldZ)`, read straight from the
 * camera's projection *view matrix so an active view offset is honoured.
 */
export function worldYAtCanvasBottom(
  camera: PerspectiveCamera,
  worldX: number,
  worldZ: number,
): number | null {
  if (!Number.isFinite(worldX) || !Number.isFinite(worldZ)) return null;
  camera.updateMatrixWorld();
  const m = projectionScratch.multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse,
  ).elements;

  // clipY / clipW = -1  <=>  (row1 + row3) . (x, y, z, 1) = 0
  const denom = m[5] + m[7];
  if (!Number.isFinite(denom) || Math.abs(denom) < 1e-8) return null;
  const y = -((m[1] + m[3]) * worldX + (m[9] + m[11]) * worldZ + (m[13] + m[15])) / denom;
  const clipW = m[3] * worldX + m[7] * y + m[11] * worldZ + m[15];
  if (!Number.isFinite(y) || !Number.isFinite(clipW) || clipW <= 1e-6) return null;
  return y;
}

export interface BottomEdgeIkParticipant extends VrmParticipant {
  setEnabled(enabled: boolean): void;
}

/** Builds the participant that pins each middle finger to the canvas bottom while the entrance clip grips. */
export function createBottomEdgeIk(deps: {
  camera: PerspectiveCamera;
  addRotation: BoneOffsets["add"];
  getMotionId: () => string | null;
  getMotionTime: () => number | null;
}): BottomEdgeIkParticipant {
  let enabled = false;
  const chains: Record<ArmSide, ArmChain | null> = { left: null, right: null };
  const anchorScratch = new THREE.Vector3();
  const targetScratch = new THREE.Vector3();

  return {
    onVrmLoaded(vrm) {
      chains.left = buildHandArmChain(vrm, "left");
      chains.right = buildHandArmChain(vrm, "right");
    },

    onVrmDisposed() {
      chains.left = null;
      chains.right = null;
      enabled = false;
    },

    setEnabled(next) {
      enabled = next;
    },

    step({ vrm }) {
      if (!enabled || deps.getMotionId() !== BOTTOM_EDGE_ENTRANCE_ID) return;
      const timeS = deps.getMotionTime();
      if (timeS === null || !Number.isFinite(timeS)) return;
      const weights = bottomEdgeGripWeights(timeS);
      if (weights.left <= WEIGHT_EPSILON && weights.right <= WEIGHT_EPSILON) return;

      vrm.scene.updateMatrixWorld(true);
      deps.camera.updateMatrixWorld();

      for (const side of ["left", "right"] as const) {
        const weight = weights[side];
        const chain = chains[side];
        if (!chain || weight <= WEIGHT_EPSILON) continue;

        const anchor = midFingerWorld(chain, anchorScratch);
        const edgeY = worldYAtCanvasBottom(deps.camera, anchor.x, anchor.z);
        if (edgeY === null) continue;

        targetScratch.set(anchor.x, edgeY, anchor.z);
        const deltas = correctArmToPoint(chain, anchor, targetScratch, weight);
        deps.addRotation(chain.upper, deltas.upper);
        deps.addRotation(chain.lower, deltas.lower);
        deps.addRotation(chain.handBone, deltas.hand);
      }
    },
  };
}
