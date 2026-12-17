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
import { createCursorGaze, cursorToResidual, type CursorGaze } from "./cursor-gaze";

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

/** The frame-local behaviour of the renderer's bone offsets; the frame loop's restore is tested there. */
const addRotation = (bone: THREE.Object3D, delta: THREE.Quaternion): void => {
  bone.quaternion.multiply(delta);
};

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
  saccadeMinS: 0.8,
  saccadeMaxS: 2.5,
  saccadeYawDeg: 4,
  saccadePitchDeg: 2.5,
  saccadeTrackedDeg: 1.2,
  saccadeSmooth: 16,
  shiftDeg: 30,
};

describe("createCursorGaze — step()", () => {
  it("a cursor at the window corner drives a large settled head+neck rotation and lookAt yaw/pitch", () => {
    const { vrm, head, neck, camera } = makeFixture();
    const gaze = createCursorGaze({
      camera,
      getVrm: () => vrm,
      gaze: GAZE,
      log: noopLog,
      addRotation,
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
      addRotation,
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
      addRotation,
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
      addRotation,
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
      addRotation,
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

  it("a held neutral gaze makes no bone writes (settled no-op)", () => {
    const { vrm, head, neck, camera } = makeFixture();
    const gaze = createCursorGaze({
      camera,
      getVrm: () => vrm,
      gaze: GAZE,
      log: noopLog,
      addRotation,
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

describe("createCursorGaze — saccades and gaze shift", () => {
  function makeGaze(
    opts: { gaze?: GazeKnobs; rng?: () => number; onGazeShift?: () => void } = {},
  ) {
    const fixture = makeFixture();
    const gaze = createCursorGaze({
      camera: fixture.camera,
      getVrm: () => fixture.vrm,
      gaze: opts.gaze ?? GAZE,
      log: noopLog,
      addRotation,
      mountWidth: () => 800,
      mountHeight: () => 600,
      rng: opts.rng,
      onGazeShift: opts.onGazeShift,
    });
    gaze.onVrmLoaded(fixture.vrm);
    return { ...fixture, gaze };
  }

  const stepGaze = (
    gaze: CursorGaze,
    fixture: Pick<Fixture, "head" | "neck">,
    n: number,
    dt = 0.05,
  ): void => {
    for (let i = 0; i < n; i++) {
      fixture.head.quaternion.identity();
      fixture.neck.quaternion.identity();
      gaze.step(dt);
    }
  };

  it("at rest, ambient saccades stay within rest bounds, move the eyes, and never converge", () => {
    const { vrm, gaze } = makeGaze({ rng: () => 0.9 });
    gaze.setSaccadesEnabled(true);
    let maxYaw = 0;
    let maxPitch = 0;
    let converging = false;
    for (let i = 0; i < 200; i++) {
      gaze.step(0.05);
      maxYaw = Math.max(maxYaw, Math.abs(vrm.lookAt!.yaw));
      maxPitch = Math.max(maxPitch, Math.abs(vrm.lookAt!.pitch));
      converging = converging || gaze.isConverging();
    }
    expect(maxYaw).toBeGreaterThan(0);
    expect(maxYaw).toBeLessThanOrEqual(4);
    expect(maxPitch).toBeGreaterThan(0);
    expect(maxPitch).toBeLessThanOrEqual(2.5);
    expect(converging).toBe(false);
  });

  it("a tracked world target clamps a positive saccade at eyeMaxDeg and shows a negative one", () => {
    const positive = makeGaze({ gaze: { ...GAZE, eyeMaxDeg: 15 }, rng: () => 1 });
    positive.gaze.setEnabled(false);
    positive.gaze.setWorldTarget(new THREE.Vector3(1, 1.5, 0));
    positive.gaze.setSaccadesEnabled(true);
    stepGaze(positive.gaze, positive, 120);
    expect(positive.vrm.lookAt!.yaw).toBeCloseTo(15, 5);

    const negative = makeGaze({ gaze: { ...GAZE, eyeMaxDeg: 15 }, rng: () => 0 });
    negative.gaze.setEnabled(false);
    negative.gaze.setWorldTarget(new THREE.Vector3(1, 1.5, 0));
    negative.gaze.setSaccadesEnabled(true);
    stepGaze(negative.gaze, negative, 120);
    expect(negative.vrm.lookAt!.yaw).toBeCloseTo(13.8, 5);
  });

  it("cursor gaze composes the saccade on top of the settled eye value", () => {
    const { vrm, gaze } = makeGaze({ rng: () => 0 });
    gaze.setCursorCss({ x: 560, y: 300 });
    for (let i = 0; i < 120; i++) gaze.step(0.05);
    expect(vrm.lookAt!.yaw).toBeCloseTo(6, 5);
    gaze.setSaccadesEnabled(true);
    for (let i = 0; i < 60; i++) gaze.step(0.05);
    expect(vrm.lookAt!.yaw).toBeCloseTo(4.8, 5);
  });

  it("switching saccades off mid-offset returns lookAt to the gaze value and stops writing", () => {
    const { vrm, gaze } = makeGaze({ rng: () => 1 });
    gaze.setSaccadesEnabled(true);
    for (let i = 0; i < 10; i++) gaze.step(0.05);
    expect(vrm.lookAt!.yaw).toBeCloseTo(4, 5);
    gaze.setSaccadesEnabled(false);
    for (let i = 0; i < 60; i++) gaze.step(0.05);
    expect(vrm.lookAt!.yaw).toBe(0);
    expect(vrm.lookAt!.pitch).toBe(0);
    vrm.lookAt!.yaw = 42;
    gaze.step(0.05);
    expect(vrm.lookAt!.yaw).toBe(42);
  });

  it("a far world target fires the gaze-shift callback once, a slow sweep none, and a reload none", () => {
    let shifts = 0;
    const world = makeGaze({ onGazeShift: () => shifts++ });
    stepGaze(world.gaze, world, 3);
    world.gaze.setWorldTarget(new THREE.Vector3(1, 1.5, 0));
    stepGaze(world.gaze, world, 120);
    expect(shifts).toBe(1);

    shifts = 0;
    const cursor = makeGaze({ onGazeShift: () => shifts++ });
    cursor.gaze.setCursorCss({ x: 400, y: 300 });
    for (let i = 0; i < 100; i++) {
      cursor.gaze.setCursorCss({ x: 400 + i * 2, y: 300 });
      stepGaze(cursor.gaze, cursor, 1);
    }
    expect(shifts).toBe(0);

    shifts = 0;
    world.gaze.onVrmLoaded(world.vrm);
    stepGaze(world.gaze, world, 120);
    expect(shifts).toBe(0);
  });

  it("setConfig with a smaller amplitude damps the held offset within the new bound", () => {
    const { vrm, gaze } = makeGaze({ rng: () => 1 });
    gaze.setSaccadesEnabled(true);
    for (let i = 0; i < 40; i++) gaze.step(0.05);
    expect(vrm.lookAt!.yaw).toBeCloseTo(4, 5);
    expect(vrm.lookAt!.pitch).toBeCloseTo(-2.5, 5);
    gaze.setConfig({ ...GAZE, saccadeYawDeg: 2, saccadePitchDeg: 1.5 });
    for (let i = 0; i < 80; i++) gaze.step(0.05);
    expect(vrm.lookAt!.yaw).toBeCloseTo(2, 5);
    expect(vrm.lookAt!.pitch).toBeCloseTo(-1.5, 5);
  });
});

describe("createCursorGaze — world target", () => {
  it.each([
    ["VRM 1.0", "1"],
    ["VRM 0.x", "0"],
  ] as const)("world target 90° to her side settles head yaw at 25° and eye yaw at eyeMaxDeg (%s)", (_label, metaVersion) => {
    const { vrm, head, neck, camera } = makeFixture({ metaVersion });
    // Distinct eyeMaxDeg (15 != 25) ensures the eye assertion cannot pass on the head's clamp.
    const gaze = createCursorGaze({
      camera,
      getVrm: () => vrm,
      gaze: { ...GAZE, eyeMaxDeg: 15 },
      log: noopLog,
      addRotation,
      mountWidth: () => 800,
      mountHeight: () => 600,
    });
    gaze.onVrmLoaded(vrm);
    // Panel gaze must still work when Follow cursor is off.
    gaze.setEnabled(false);
    gaze.setWorldTarget(new THREE.Vector3(1, 1.5, 0));

    for (let i = 0; i < 120; i++) {
      head.quaternion.identity();
      neck.quaternion.identity();
      gaze.step(0.05);
    }

    const totalHeadYaw = quaternionAngleDeg(head.quaternion) + quaternionAngleDeg(neck.quaternion);
    expect(totalHeadYaw).toBeCloseTo(25, 1);
    expect(vrm.lookAt!.yaw).toBeCloseTo(15, 1);

    // Confirm both VRM 1.0 and VRM 0.x turn toward +X in world space.
    vrm.scene.updateMatrixWorld(true);
    const nativeFwd = new THREE.Vector3(0, 0, metaVersion === "0" ? -1 : 1);
    const headFwdWorld = nativeFwd.applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()));
    expect(headFwdWorld.x).toBeGreaterThan(0.2);
  });

  it("clearing the world target lets the cursor drive again with its own limits", () => {
    const { vrm, head, neck, camera } = makeFixture();
    const gaze = createCursorGaze({
      camera,
      getVrm: () => vrm,
      gaze: GAZE,
      log: noopLog,
      addRotation,
      mountWidth: () => 800,
      mountHeight: () => 600,
    });
    gaze.onVrmLoaded(vrm);
    gaze.setCursorCss({ x: 2000, y: 300 });
    gaze.setWorldTarget(new THREE.Vector3(1, 1.5, 0));

    for (let i = 0; i < 120; i++) {
      head.quaternion.identity();
      neck.quaternion.identity();
      gaze.step(0.05);
    }
    const cappedYaw = quaternionAngleDeg(head.quaternion) + quaternionAngleDeg(neck.quaternion);

    gaze.setWorldTarget(null);
    for (let i = 0; i < 120; i++) {
      head.quaternion.identity();
      neck.quaternion.identity();
      gaze.step(0.05);
    }
    const cursorYaw = quaternionAngleDeg(head.quaternion) + quaternionAngleDeg(neck.quaternion);

    expect(cappedYaw).toBeCloseTo(25, 1);
    expect(cursorYaw).toBeGreaterThan(35);
  });
});
