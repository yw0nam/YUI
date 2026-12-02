/**
 * Tests for src/renderer/cursor-gaze.ts — the cursor screen-offset → residual mapping and
 * the stateful apply layer (createCursorGaze).
 *
 * Environment: node (vitest default). three.js math runs headless.
 */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { GazeKnobs } from "../../../config/validators/avatar/types";
import { createCursorGaze, cursorToResidual } from "./cursor-gaze";

const RAD2DEG = 180 / Math.PI;
const noopLog = { error: () => {} };
const HEAD_CSS = { x: 400, y: 300 };
const MOUNT_WIDTH = 800;

describe("cursorToResidual", () => {
  it("cursor on the head ⇒ zero residual and eccentricity", () => {
    const r = cursorToResidual(HEAD_CSS, HEAD_CSS, MOUNT_WIDTH, 30);
    expect(r.residualYawDeg).toBeCloseTo(0, 10);
    expect(r.residualPitchDeg).toBeCloseTo(0, 10);
    expect(r.eccentricityDeg).toBeCloseTo(0, 10);
  });

  it("cursor right of the head ⇒ positive yaw scaled by offset/width × sensitivity", () => {
    const r = cursorToResidual({ x: 480, y: 300 }, HEAD_CSS, MOUNT_WIDTH, 30);
    // dx = 80 ⇒ 80/800 = 0.1 ⇒ 0.1 × 30 = 3.
    expect(r.residualYawDeg).toBeCloseTo(3, 5);
    expect(r.residualPitchDeg).toBeCloseTo(0, 5);
  });

  it("cursor left of the head ⇒ negative yaw", () => {
    const r = cursorToResidual({ x: 320, y: 300 }, HEAD_CSS, MOUNT_WIDTH, 30);
    expect(r.residualYawDeg).toBeCloseTo(-3, 5);
  });

  it("cursor above the head (smaller CSS y) ⇒ positive pitch", () => {
    const r = cursorToResidual({ x: 400, y: 220 }, HEAD_CSS, MOUNT_WIDTH, 30);
    expect(r.residualPitchDeg).toBeCloseTo(3, 5);
    expect(r.residualYawDeg).toBeCloseTo(0, 5);
  });

  it("cursor below the head ⇒ negative pitch", () => {
    const r = cursorToResidual({ x: 400, y: 380 }, HEAD_CSS, MOUNT_WIDTH, 30);
    expect(r.residualPitchDeg).toBeCloseTo(-3, 5);
  });

  it("scales linearly with sensitivity", () => {
    const low = cursorToResidual({ x: 480, y: 300 }, HEAD_CSS, MOUNT_WIDTH, 10);
    const high = cursorToResidual({ x: 480, y: 300 }, HEAD_CSS, MOUNT_WIDTH, 60);
    expect(low.residualYawDeg).toBeCloseTo(1, 5);
    expect(high.residualYawDeg).toBeCloseTo(6, 5);
  });

  it("eccentricity below the clamp equals the raw vector magnitude", () => {
    const r = cursorToResidual({ x: 480, y: 300 }, HEAD_CSS, MOUNT_WIDTH, 30);
    expect(r.eccentricityDeg).toBeCloseTo(3, 5);
  });

  it("clamps the (yaw, pitch) vector to 40°, scaling both components together", () => {
    // dx = dy = 400 ⇒ nx = ny = 0.5 ⇒ pre-clamp yaw = 30, pitch = -30 (magnitude ≈ 42.4 > 40).
    const r = cursorToResidual({ x: 800, y: 700 }, HEAD_CSS, MOUNT_WIDTH, 60);
    const mag = Math.hypot(r.residualYawDeg, r.residualPitchDeg);
    expect(mag).toBeCloseTo(40, 5);
    expect(r.eccentricityDeg).toBeCloseTo(40, 5);
    // Direction preserved: yaw and pitch keep their pre-clamp ratio (equal magnitude, opposite sign).
    expect(r.residualYawDeg).toBeCloseTo(-r.residualPitchDeg, 5);
  });
});

// ─── createCursorGaze — step() apply layer ────────────────────────────────────

interface Fixture {
  vrm: VRM;
  head: THREE.Object3D;
  neck: THREE.Object3D;
  camera: THREE.PerspectiveCamera;
}

/** Head/neck bones on a scene (turned by π for VRM 0.x, as rotateVRM0 does) + a camera looking straight at the head. */
function makeFixture({
  metaVersion = "1",
  headPos = new THREE.Vector3(0, 1.5, 0),
}: {
  metaVersion?: "0" | "1";
  headPos?: THREE.Vector3;
} = {}): Fixture {
  const scene = new THREE.Group();
  if (metaVersion === "0") scene.rotation.y = Math.PI;
  const head = new THREE.Object3D();
  head.position.copy(headPos);
  const neck = new THREE.Object3D();
  scene.add(neck);
  scene.add(head);

  const lookAt = { autoUpdate: true, yaw: 0, pitch: 0 };
  const vrm = {
    scene,
    humanoid: {
      getNormalizedBoneNode: (name: string) =>
        name === "head" ? head : name === "neck" ? neck : null,
    },
    lookAt,
    meta: { metaVersion },
  } as unknown as VRM;

  const camera = new THREE.PerspectiveCamera(90, 800 / 600, 0.1, 100);
  camera.position.set(0, 1.5, -1.2);
  camera.lookAt(headPos);
  camera.updateMatrixWorld(true);

  return { vrm, head, neck, camera };
}

function quaternionAngleDeg(q: THREE.Quaternion): number {
  return q.angleTo(new THREE.Quaternion()) * RAD2DEG;
}

/** The tracking thresholds configs/avatar.json hands the layer. */
const GAZE: GazeKnobs = {
  deadDeg: 2,
  headEngageDeg: 6,
  disengageDeg: 45,
  sensitivity: 30,
  maxHeadYaw: 50,
  maxHeadPitch: 30,
  eyeMaxDeg: 25,
  headNeckSplit: 0.6,
  smooth: 10,
};

describe("createCursorGaze — step()", () => {
  it("a cursor at the window corner drives a large settled head+neck rotation and lookAt yaw/pitch", () => {
    const { vrm, head, neck, camera } = makeFixture();
    const gaze = createCursorGaze({
      camera,
      getVrm: () => vrm,
      gaze: GAZE,
      log: noopLog,
      mountWidth: () => 800,
      mountHeight: () => 600,
    });
    gaze.onVrmLoaded(vrm);
    gaze.setCursorCss({ x: 2000, y: -900 }); // beyond the top-right corner

    for (let i = 0; i < 120; i++) {
      head.quaternion.identity();
      neck.quaternion.identity();
      gaze.step(0.05);
    }

    const total = quaternionAngleDeg(head.quaternion) + quaternionAngleDeg(neck.quaternion);
    expect(total).toBeGreaterThan(10);
    expect(vrm.lookAt!.yaw !== 0 || vrm.lookAt!.pitch !== 0).toBe(true);
  });

  it("cursor straight above the head makes her look up, not down", () => {
    const { vrm, head, camera } = makeFixture();
    const gaze = createCursorGaze({
      camera,
      getVrm: () => vrm,
      gaze: GAZE,
      log: noopLog,
      mountWidth: () => 800,
      mountHeight: () => 600,
    });
    gaze.onVrmLoaded(vrm);
    // Straight above the head (same x as its screen projection) -> zero yaw, isolating pitch.
    gaze.setCursorCss({ x: HEAD_CSS.x, y: -900 });

    for (let i = 0; i < 120; i++) {
      head.quaternion.identity();
      gaze.step(0.05);
    }

    // three-vrm's own convention (VRMLookAt): positive pitch looks down, negative looks up.
    expect(vrm.lookAt!.pitch).toBeLessThan(0);

    // The head bone must tilt the same way: its local forward (0,0,1) should gain a
    // positive Y component (tips up), not a negative one (tips down).
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(head.quaternion);
    expect(forward.y).toBeGreaterThan(0);
  });

  it("cursor straight above the head makes a VRM 0.x model look up too", () => {
    const { vrm, head, camera } = makeFixture({ metaVersion: "0" });
    const gaze = createCursorGaze({
      camera,
      getVrm: () => vrm,
      gaze: GAZE,
      log: noopLog,
      mountWidth: () => 800,
      mountHeight: () => 600,
    });
    gaze.onVrmLoaded(vrm);
    gaze.setCursorCss({ x: HEAD_CSS.x, y: -900 });

    for (let i = 0; i < 120; i++) {
      head.quaternion.identity();
      gaze.step(0.05);
    }

    expect(vrm.lookAt!.pitch).toBeLessThan(0);

    // A VRM 0.x model faces -Z natively, so its forward is (0,0,-1).
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(head.quaternion);
    expect(forward.y).toBeGreaterThan(0);
  });

  it("cursor null eases the damped state back toward neutral instead of snapping", () => {
    const { vrm, head, camera } = makeFixture();
    const gaze = createCursorGaze({
      camera,
      getVrm: () => vrm,
      gaze: GAZE,
      log: noopLog,
      mountWidth: () => 800,
      mountHeight: () => 600,
    });
    gaze.onVrmLoaded(vrm);
    gaze.setCursorCss({ x: 2000, y: -900 });
    for (let i = 0; i < 120; i++) {
      head.quaternion.identity();
      gaze.step(0.05);
    }
    const engagedAngle = quaternionAngleDeg(head.quaternion);
    expect(engagedAngle).toBeGreaterThan(5);

    gaze.setCursorCss(null);
    head.quaternion.identity();
    gaze.step(0.05);
    const easingAngle = quaternionAngleDeg(head.quaternion);

    expect(easingAngle).toBeGreaterThan(0);
    expect(easingAngle).toBeLessThan(engagedAngle);
    expect(gaze.isConverging()).toBe(true);
  });

  it("disabled tracking eases back toward neutral like a null cursor", () => {
    const { vrm, head, camera } = makeFixture();
    const gaze = createCursorGaze({
      camera,
      getVrm: () => vrm,
      gaze: GAZE,
      log: noopLog,
      mountWidth: () => 800,
      mountHeight: () => 600,
    });
    gaze.onVrmLoaded(vrm);
    gaze.setCursorCss({ x: 2000, y: -900 });
    for (let i = 0; i < 120; i++) {
      head.quaternion.identity();
      gaze.step(0.05);
    }
    const engagedAngle = quaternionAngleDeg(head.quaternion);

    gaze.setEnabled(false);
    head.quaternion.identity();
    gaze.step(0.05);
    const easingAngle = quaternionAngleDeg(head.quaternion);

    expect(easingAngle).toBeLessThan(engagedAngle);
  });

  // A head turn capped at 10°, split 6° head / 4° neck: the cursor far right, level with the head.
  const CAPPED_GAZE: GazeKnobs = { ...GAZE, maxHeadYaw: 10 };
  const FAR_RIGHT = { x: 2000, y: HEAD_CSS.y };

  it("a held pose nobody rewrites keeps one frame's head/neck turn instead of adding it up", () => {
    const { vrm, head, neck, camera } = makeFixture();
    const gaze = createCursorGaze({
      camera,
      getVrm: () => vrm,
      gaze: CAPPED_GAZE,
      log: noopLog,
      mountWidth: () => 800,
      mountHeight: () => 600,
    });
    gaze.onVrmLoaded(vrm);
    gaze.setCursorCss(FAR_RIGHT);

    const turns: number[][] = [];
    for (let frame = 1; frame <= 60; frame++) {
      gaze.step(0.05);
      if (frame % 30 === 0) {
        turns.push([quaternionAngleDeg(head.quaternion), quaternionAngleDeg(neck.quaternion)]);
      }
    }

    expect(turns.map((pair) => pair.map((deg) => Number(deg.toFixed(3))))).toEqual([
      [6, 4],
      [6, 4],
    ]);
  });

  it("a pose rewritten every frame carries the head/neck turn on top of the new pose", () => {
    const { vrm, head, neck, camera } = makeFixture();
    const gaze = createCursorGaze({
      camera,
      getVrm: () => vrm,
      gaze: CAPPED_GAZE,
      log: noopLog,
      mountWidth: () => 800,
      mountHeight: () => 600,
    });
    gaze.onVrmLoaded(vrm);
    gaze.setCursorCss(FAR_RIGHT);

    const pose = new THREE.Quaternion();
    for (let frame = 1; frame <= 60; frame++) {
      pose.setFromAxisAngle(new THREE.Vector3(1, 0, 0), frame * 0.5 * (Math.PI / 180));
      head.quaternion.copy(pose);
      neck.quaternion.copy(pose);
      gaze.step(0.05);
    }

    expect(
      [pose.angleTo(head.quaternion), pose.angleTo(neck.quaternion)].map((rad) =>
        Number((rad * RAD2DEG).toFixed(3)),
      ),
    ).toEqual([6, 4]);
  });

  it("a held neutral gaze makes no bone writes (settled no-op)", () => {
    const { vrm, head, neck, camera } = makeFixture();
    const gaze = createCursorGaze({
      camera,
      getVrm: () => vrm,
      gaze: GAZE,
      log: noopLog,
      mountWidth: () => 800,
      mountHeight: () => 600,
    });
    gaze.onVrmLoaded(vrm);
    // Cursor never set (stays null) ⇒ never trackable ⇒ already at neutral from load.
    gaze.step(1);
    expect(head.quaternion.equals(new THREE.Quaternion())).toBe(true);
    expect(neck.quaternion.equals(new THREE.Quaternion())).toBe(true);
    expect(gaze.isConverging()).toBe(false);
  });
});
