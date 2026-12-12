/** Tests for src/renderer/tool-panels/arm-ik.ts — two-bone hand-arm IK bone offsets on plain Object3D bones. */

import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createBoneOffsets } from "../motion/bone-offsets/bone-offsets";
import { buildArmChain, correctArmToTip, fingertipWorld } from "./arm-ik";

/** Builds a right-arm T-pose bone hierarchy pointing along -X from plain THREE.Object3D nodes. */
function makeRightArmRig() {
  const root = new THREE.Group();
  const upper = new THREE.Object3D();
  upper.position.set(-0.12, 1.4, 0);
  const lower = new THREE.Object3D();
  lower.position.set(-0.26, 0, 0);
  const hand = new THREE.Object3D();
  hand.position.set(-0.24, 0, 0);
  const indexIntermediate = new THREE.Object3D();
  indexIntermediate.position.set(-0.07, 0, 0);
  const indexDistal = new THREE.Object3D();
  indexDistal.position.set(-0.03, 0, 0);

  root.add(upper);
  upper.add(lower);
  lower.add(hand);
  hand.add(indexIntermediate);
  indexIntermediate.add(indexDistal);
  root.updateMatrixWorld(true);

  const chain = buildArmChain({ upper, lower, hand, indexIntermediate, indexDistal }, "right");
  return { root, upper, lower, hand, chain };
}

/** Poses the arm forward with the elbow bent down and out, mimicking a pull/tap clip pose. */
function poseArmForward(upper: THREE.Object3D, lower: THREE.Object3D): void {
  upper.quaternion.setFromEuler(new THREE.Euler(0.35, 0.85, 0.45, "XYZ"));
  lower.quaternion.setFromEuler(new THREE.Euler(0, 0.9, 0, "XYZ"));
}

describe("correctArmToTip", () => {
  it("puts the fingertip within 1 mm of the target with the elbow on the hint's side", () => {
    const { root, upper, lower, hand, chain } = makeRightArmRig();
    poseArmForward(upper, lower);
    root.updateMatrixWorld(true);

    const shoulder = upper.getWorldPosition(new THREE.Vector3());
    const clipElbow = lower.getWorldPosition(new THREE.Vector3());
    const clipWrist = hand.getWorldPosition(new THREE.Vector3());
    const clipTip = fingertipWorld(chain, new THREE.Vector3());
    const target = clipTip.clone().add(new THREE.Vector3(0.03, 0.02, 0.04));

    // Hint pole direction orthogonal to the shoulder->wrist axis before IK.
    const hintAxis = clipWrist.clone().sub(shoulder).normalize();
    const hintPole = clipElbow
      .clone()
      .sub(shoulder)
      .addScaledVector(hintAxis, -clipElbow.clone().sub(shoulder).dot(hintAxis))
      .normalize();

    const deltas = correctArmToTip(chain, target, 1);
    const offsets = createBoneOffsets();
    offsets.add(upper, deltas.upper);
    offsets.add(lower, deltas.lower);
    offsets.add(hand, deltas.hand);
    root.updateMatrixWorld(true);

    const solvedTip = fingertipWorld(chain, new THREE.Vector3());
    const solvedElbow = lower.getWorldPosition(new THREE.Vector3());
    const solvedWrist = hand.getWorldPosition(new THREE.Vector3());
    const solvedAxis = solvedWrist.clone().sub(shoulder).normalize();
    const solvedPole = solvedElbow
      .clone()
      .sub(shoulder)
      .addScaledVector(solvedAxis, -solvedElbow.clone().sub(shoulder).dot(solvedAxis))
      .normalize();

    expect(solvedTip.distanceTo(target)).toBeLessThan(0.001);
    expect(solvedPole.dot(hintPole)).toBeGreaterThan(0.9);
  });

  it("returns identity offsets when weight is 0", () => {
    const { root, upper, lower, chain } = makeRightArmRig();
    poseArmForward(upper, lower);
    root.updateMatrixWorld(true);

    const target = new THREE.Vector3(-0.35, 1.38, 0.35);
    const deltas = correctArmToTip(chain, target, 0);
    const identity = new THREE.Quaternion();

    expect([
      deltas.upper.angleTo(identity),
      deltas.lower.angleTo(identity),
      deltas.hand.angleTo(identity),
    ]).toEqual([0, 0, 0]);
  });
});
