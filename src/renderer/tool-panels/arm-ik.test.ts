/** Tests for src/renderer/tool-panels/arm-ik.ts — two-bone hand-arm IK bone offsets on plain Object3D bones. */

import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createBoneOffsets } from "../motion/bone-offsets/bone-offsets";
import {
  armIkWeight,
  buildArmChain,
  correctArmToTip,
  fingertipWorld,
  planeProjectionWeight,
} from "./arm-ik";

/** Builds one side's T-pose bone hierarchy from plain THREE.Object3D nodes, the left mirrored along +X. */
function makeArmRig(side: "right" | "left") {
  const sign = side === "left" ? 1 : -1;
  const root = new THREE.Group();
  const upper = new THREE.Object3D();
  upper.position.set(0.12 * sign, 1.4, 0);
  const lower = new THREE.Object3D();
  lower.position.set(0.26 * sign, 0, 0);
  const hand = new THREE.Object3D();
  hand.position.set(0.24 * sign, 0, 0);
  const indexIntermediate = new THREE.Object3D();
  indexIntermediate.position.set(0.07 * sign, 0, 0);
  const indexDistal = new THREE.Object3D();
  indexDistal.position.set(0.03 * sign, 0, 0);

  root.add(upper);
  upper.add(lower);
  lower.add(hand);
  hand.add(indexIntermediate);
  indexIntermediate.add(indexDistal);
  root.updateMatrixWorld(true);

  const chain = buildArmChain({ upper, lower, hand, indexIntermediate, indexDistal }, side);
  return { root, upper, lower, hand, chain };
}

/** Poses the arm forward with the elbow bent down and out, mimicking a pull/tap clip pose. */
function poseArmForward(upper: THREE.Object3D, lower: THREE.Object3D): void {
  upper.quaternion.setFromEuler(new THREE.Euler(0.35, 0.85, 0.45, "XYZ"));
  lower.quaternion.setFromEuler(new THREE.Euler(0, 0.9, 0, "XYZ"));
}

/** A rotation mirrored across the YZ plane, what mirrorClipTracks applies to a left-arm clip. */
function reflected(q: THREE.Quaternion): THREE.Quaternion {
  return new THREE.Quaternion(q.x, -q.y, -q.z, q.w);
}

function expectReflectedQuaternion(actual: THREE.Quaternion, right: THREE.Quaternion): void {
  const expected = reflected(right);
  if (actual.dot(expected) < 0) expected.set(-expected.x, -expected.y, -expected.z, -expected.w);
  expect(Math.abs(actual.x - expected.x)).toBeLessThanOrEqual(1e-6);
  expect(Math.abs(actual.y - expected.y)).toBeLessThanOrEqual(1e-6);
  expect(Math.abs(actual.z - expected.z)).toBeLessThanOrEqual(1e-6);
  expect(Math.abs(actual.w - expected.w)).toBeLessThanOrEqual(1e-6);
}

describe("armIkWeight", () => {
  it("pins the puzzled loop's opening taps and frees her arm through both head tilts", () => {
    expect(armIkWeight("tool_puzzled", 15)).toBe(1);
    expect(armIkWeight("tool_puzzled", 60)).toBe(0);
    expect(armIkWeight("tool_puzzled", 160)).toBe(0);
  });

  it("frees her arm through the solved clip's bulb and hands-on-hips beats and pins it at its taps", () => {
    expect(armIkWeight("tool_solved", 20)).toBe(0);
    expect(armIkWeight("tool_solved", 90)).toBe(1);
    expect(armIkWeight("tool_solved", 150)).toBe(0);
  });
});

describe("planeProjectionWeight", () => {
  it("pins the solved clip's fingertip to the panel at its fast tap and lifts it between contacts", () => {
    expect(planeProjectionWeight("tool_solved", 47)).toBe(1);
    expect(planeProjectionWeight("tool_solved", 80)).toBe(0);
  });
});

describe("correctArmToTip", () => {
  it("puts the fingertip within 1 mm of the target with the elbow on the hint's side", () => {
    const { root, upper, lower, hand, chain } = makeArmRig("right");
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
    const { root, upper, lower, chain } = makeArmRig("right");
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

  it("mirrors the right arm's correction on the left arm", () => {
    const right = makeArmRig("right");
    poseArmForward(right.upper, right.lower);
    right.root.updateMatrixWorld(true);
    const rightTarget = fingertipWorld(right.chain, new THREE.Vector3()).add(
      new THREE.Vector3(0.03, 0.02, 0.04),
    );
    const rightDeltas = correctArmToTip(right.chain, rightTarget, 1);

    const left = makeArmRig("left");
    left.upper.quaternion.copy(reflected(right.upper.quaternion));
    left.lower.quaternion.copy(reflected(right.lower.quaternion));
    left.root.updateMatrixWorld(true);
    const leftTarget = new THREE.Vector3(-rightTarget.x, rightTarget.y, rightTarget.z);
    const leftDeltas = correctArmToTip(left.chain, leftTarget, 1);

    expectReflectedQuaternion(leftDeltas.upper, rightDeltas.upper);
    expectReflectedQuaternion(leftDeltas.lower, rightDeltas.lower);
    expectReflectedQuaternion(leftDeltas.hand, rightDeltas.hand);

    const offsets = createBoneOffsets();
    offsets.add(left.upper, leftDeltas.upper);
    offsets.add(left.lower, leftDeltas.lower);
    offsets.add(left.hand, leftDeltas.hand);
    left.root.updateMatrixWorld(true);
    expect(fingertipWorld(left.chain, new THREE.Vector3()).distanceTo(leftTarget)).toBeLessThan(
      0.001,
    );
  });
});
