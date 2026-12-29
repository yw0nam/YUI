/**
 * pin-controller.test.ts — stateful perch/peek application.
 *
 * Pins lifecycle, mutual exclusion, convergence, and scene-position writes
 * against stub VRMs and a headless three.js camera.
 */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import type { Logger } from "../logger";
import type { ViewWindow } from "./camera/view-window";
import { createGrounding } from "./motion/grounding/grounding";
import { createPinController, type PinController } from "./pin-controller";

/** One frame of the pins, then the grounding's scene-Y write at grounding weight 0. */
function stepPins(
  pins: PinController,
  camera: THREE.PerspectiveCamera,
  scene: THREE.Object3D,
  dt = 0.016,
) {
  pins.step(camera, dt);
  createGrounding({
    groundedWeight: () => 0,
    perchOffsetY: () => pins.perchOffsetY(),
    log: { debug: vi.fn() },
  }).step({ vrm: { scene } as unknown as VRM, dt: 0, elapsed: 0 });
}

function createFixture(view: ViewWindow | null = null) {
  const hips = new THREE.Object3D();
  const scene = new THREE.Object3D();
  scene.add(hips);
  const vrm = {
    scene,
    humanoid: {
      getNormalizedBoneNode: (name: string) => (name === "hips" ? hips : null),
    },
  } as unknown as VRM;
  const log = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  } satisfies Logger;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  const mountWidth = vi.fn(() => 100);
  const mountHeight = vi.fn(() => 100);
  const pins = createPinController({ log, mountWidth, mountHeight, viewWindow: () => view });
  pins.onVrmLoaded(vrm);
  scene.updateWorldMatrix(true, true);
  return { camera, hips, log, mountHeight, mountWidth, pins, scene, vrm };
}

describe("createPinController — state and conflicts", () => {
  it("reports perch transitions only when set state changes", () => {
    const { pins } = createFixture();

    expect(pins.setPerchTarget({ edgeLocalYpx: 25 })).toBe(true);
    expect(pins.isPerched()).toBe(true);
    expect(pins.setPerchTarget({ edgeLocalYpx: 20 })).toBe(false);
    expect(pins.setPerchTarget(null)).toBe(true);
    expect(pins.isPerched()).toBe(false);
    expect(pins.setPerchTarget(null)).toBe(false);
  });

  it("accepts every peek target and clear while no perch is set", () => {
    const { pins } = createFixture();

    expect(pins.setPeekTarget({ targetXpx: 75 })).toBe(true);
    expect(pins.isPeeking()).toBe(true);
    expect(pins.setPeekTarget({ targetXpx: 80 })).toBe(true);
    expect(pins.setPeekTarget(null)).toBe(true);
    expect(pins.isPeeking()).toBe(false);
    expect(pins.setPeekTarget(null)).toBe(true);
  });

  it("keeps the active pin when the other pin is requested", () => {
    const { log, pins } = createFixture();
    pins.setPeekTarget({ targetXpx: 75 });

    expect(pins.setPerchTarget({ edgeLocalYpx: 25 })).toBe(false);
    expect(pins.isPeeking()).toBe(true);
    expect(pins.isPerched()).toBe(false);
    expect(log.warn).toHaveBeenCalledWith("perch_pin_conflict", {
      active: "peek",
      requested: "perch",
    });
    expect(log.warn).toHaveBeenCalledTimes(1);

    pins.setPeekTarget(null);
    log.warn.mockClear();
    pins.setPerchTarget({ edgeLocalYpx: 25 });

    expect(pins.setPeekTarget({ targetXpx: 75 })).toBe(false);
    expect(pins.isPerched()).toBe(true);
    expect(pins.isPeeking()).toBe(false);
    expect(log.warn).toHaveBeenCalledWith("perch_pin_conflict", {
      active: "perch",
      requested: "peek",
    });
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it("updates active numeric targets even when the state does not change", () => {
    const { camera, pins, scene } = createFixture();
    pins.setPerchTarget({ edgeLocalYpx: 10 });
    stepPins(pins, camera, scene);
    const firstY = scene.position.y;

    expect(pins.setPerchTarget({ edgeLocalYpx: 90 })).toBe(false);
    stepPins(pins, camera, scene);

    expect(scene.position.y).toBeLessThan(firstY);

    pins.setPerchTarget(null);
    pins.setPeekTarget({ targetXpx: 10 });
    stepPins(pins, camera, scene);
    const firstX = scene.position.x;

    expect(pins.setPeekTarget({ targetXpx: 90 })).toBe(true);
    stepPins(pins, camera, scene);

    expect(scene.position.x).toBeGreaterThan(firstX);
  });
});

describe("createPinController — stepping", () => {
  it("tracks convergence while either pin approaches its target", () => {
    const { camera, pins, scene } = createFixture();
    pins.setPerchTarget({ edgeLocalYpx: 10 });
    stepPins(pins, camera, scene);
    expect(pins.isConverging()).toBe(true);

    for (let i = 0; i < 20; i += 1) stepPins(pins, camera, scene);
    expect(pins.isConverging()).toBe(false);

    pins.setPerchTarget(null);
    pins.setPeekTarget({ targetXpx: 90 });
    stepPins(pins, camera, scene);
    expect(pins.isConverging()).toBe(true);

    for (let i = 0; i < 20; i += 1) stepPins(pins, camera, scene);
    expect(pins.isConverging()).toBe(false);
  });

  it("converges the perch offset and writes the peek offset to scene x/z", () => {
    const { camera, pins, scene } = createFixture();
    pins.setPerchTarget({ edgeLocalYpx: 10 });
    for (let i = 0; i < 20; i += 1) stepPins(pins, camera, scene);
    expect(pins.isConverging()).toBe(false);
    expect(scene.position.y).toBeGreaterThan(0);

    pins.setPerchTarget(null);
    pins.setPeekTarget({ targetXpx: 90 });
    for (let i = 0; i < 20; i += 1) stepPins(pins, camera, scene);
    expect(pins.isConverging()).toBe(false);
    expect(scene.position.x).toBeGreaterThan(0);
    expect(scene.position.z).toBeCloseTo(0);
  });

  it("eases a cleared perch offset to 0 over release.easeMs", () => {
    const { camera, pins, scene } = createFixture();
    pins.setPerchTarget({ edgeLocalYpx: 10 });
    for (let i = 0; i < 20; i += 1) stepPins(pins, camera, scene);
    expect(pins.isConverging()).toBe(false);
    const perchedY = scene.position.y;
    expect(perchedY).toBeGreaterThan(0);

    const easeMs = 200;
    const frameMs = 10;
    pins.setPerchTarget(null, { easeMs });
    expect(pins.isPerched()).toBe(false);
    expect(pins.isConverging()).toBe(true);

    stepPins(pins, camera, scene, frameMs / 1000);
    expect(scene.position.y).toBeCloseTo(perchedY * (1 - frameMs / easeMs), 4);
    expect(pins.isConverging()).toBe(true);

    for (let i = 0; i < 9; i += 1) stepPins(pins, camera, scene, frameMs / 1000);
    expect(scene.position.y).toBeCloseTo(perchedY / 2, 3);
    expect(pins.isConverging()).toBe(true);

    for (let i = 0; i < 9; i += 1) stepPins(pins, camera, scene, frameMs / 1000);
    expect(scene.position.y).toBeGreaterThan(0);
    expect(pins.isConverging()).toBe(true);

    stepPins(pins, camera, scene, frameMs / 1000);
    expect(scene.position.y).toBe(0);
    expect(pins.isConverging()).toBe(false);
  });

  it("cuts a perched offset, its release fade and a peek pin at once", () => {
    const { camera, pins, scene } = createFixture();
    pins.setPerchTarget({ edgeLocalYpx: 10 });
    for (let i = 0; i < 20; i += 1) stepPins(pins, camera, scene);
    expect(scene.position.y).toBeGreaterThan(0);

    pins.setPerchTarget(null, { easeMs: 200 });
    stepPins(pins, camera, scene, 0.01);
    expect(pins.perchOffsetY()).not.toBe(0);

    pins.cut();
    expect([pins.isPerched(), pins.isConverging(), pins.perchOffsetY()]).toEqual([false, false, 0]);

    pins.setPeekTarget({ targetXpx: 90 });
    for (let i = 0; i < 20; i += 1) stepPins(pins, camera, scene);
    expect(pins.isPeeking()).toBe(true);

    pins.cut();
    expect([pins.isPeeking(), scene.position.x, scene.position.z]).toEqual([false, 0, 0]);
  });

  it.each([
    ["with release", { easeMs: 200 }],
    ["without release", undefined],
  ] as const)("leaves a running release fade unchanged on a second clear %s", (_label, secondRelease) => {
    const { camera, pins, scene } = createFixture();
    pins.setPerchTarget({ edgeLocalYpx: 10 });
    for (let i = 0; i < 20; i += 1) stepPins(pins, camera, scene);
    const perchedY = scene.position.y;

    const easeMs = 200;
    const frameMs = 10;
    pins.setPerchTarget(null, { easeMs });
    for (let i = 0; i < 10; i += 1) stepPins(pins, camera, scene, frameMs / 1000);
    const midY = scene.position.y;
    expect(midY).toBeCloseTo(perchedY / 2, 3);

    expect(pins.setPerchTarget(null, secondRelease)).toBe(false);
    expect(pins.isPerched()).toBe(false);
    expect(pins.isConverging()).toBe(true);
    expect(pins.perchOffsetY()).toBeCloseTo(midY, 5);

    stepPins(pins, camera, scene, frameMs / 1000);
    expect(scene.position.y).toBeCloseTo(midY - perchedY * (frameMs / easeMs), 3);
  });

  it("starts a new perch target from the offset a release fade reached", () => {
    const { camera, pins, scene } = createFixture();
    pins.setPerchTarget({ edgeLocalYpx: 10 });
    for (let i = 0; i < 20; i += 1) stepPins(pins, camera, scene);
    const perchedY = scene.position.y;

    const frameMs = 10;
    pins.setPerchTarget(null, { easeMs: 200 });
    for (let i = 0; i < 10; i += 1) stepPins(pins, camera, scene, frameMs / 1000);
    const midY = scene.position.y;
    expect(midY).toBeCloseTo(perchedY / 2, 3);

    expect(pins.setPerchTarget({ edgeLocalYpx: 10 })).toBe(true);
    expect(pins.isPerched()).toBe(true);
    expect(pins.perchOffsetY()).toBeCloseTo(midY, 5);

    stepPins(pins, camera, scene, 0.001);
    expect(scene.position.y).toBeGreaterThan(midY);
    expect(scene.position.y - midY).toBeLessThan((perchedY - midY) / 2);

    for (let i = 0; i < 20; i += 1) stepPins(pins, camera, scene);
    expect(scene.position.y).toBeCloseTo(perchedY, 2);
    expect(pins.isConverging()).toBe(false);
  });

  it("converges the perch to the same offset after the same elapsed time at 60 and 120 Hz", () => {
    const offsetAt = (dt: number, steps: number): number => {
      const { camera, pins, scene } = createFixture();
      pins.setPerchTarget({ edgeLocalYpx: 10 });
      for (let i = 0; i < steps; i += 1) stepPins(pins, camera, scene, dt);
      return scene.position.y;
    };

    expect(offsetAt(1 / 60, 3)).toBeCloseTo(offsetAt(1 / 120, 6), 4);
  });

  it("converges the peek to the same offset after the same elapsed time at 60 and 120 Hz", () => {
    const offsetAt = (dt: number, steps: number): number => {
      const { camera, pins, scene } = createFixture();
      pins.setPeekTarget({ targetXpx: 90, holdsPosture: false });
      for (let i = 0; i < steps; i += 1) stepPins(pins, camera, scene, dt);
      return scene.position.x;
    };

    expect(offsetAt(1 / 60, 3)).toBeCloseTo(offsetAt(1 / 120, 6), 4);
  });

  it("no-ops without an adopted VRM, hips bone, or active pin", () => {
    const { camera, log, mountHeight, mountWidth, pins, scene } = createFixture();
    expect(() => pins.step(camera, 0.016)).not.toThrow();
    expect(scene.position.toArray()).toEqual([0, 0, 0]);
    expect(mountWidth).not.toHaveBeenCalled();
    expect(mountHeight).not.toHaveBeenCalled();

    pins.onVrmDisposed();
    pins.setPerchTarget({ edgeLocalYpx: 10 });
    expect(() => pins.step(camera, 0.016)).not.toThrow();

    pins.onVrmLoaded({ scene: new THREE.Object3D() } as unknown as VRM);
    expect(() => pins.step(camera, 0.016)).not.toThrow();
    expect(log.error).not.toHaveBeenCalled();
  });

  it("keeps distinct error names for the two step paths", () => {
    const { camera, hips, log, pins } = createFixture();
    vi.spyOn(hips, "getWorldPosition").mockImplementation(() => {
      throw new Error("read failed");
    });

    pins.setPerchTarget({ edgeLocalYpx: 10 });
    pins.step(camera, 0.016);
    expect(log.error).toHaveBeenCalledWith("step_perch", { error: "Error: read failed" });

    pins.setPerchTarget(null);
    log.error.mockClear();
    pins.setPeekTarget({ targetXpx: 90 });
    pins.step(camera, 0.016);
    expect(log.error).toHaveBeenCalledWith("step_peek", { error: "Error: read failed" });
  });
});

// Hips at the origin project to x 50 of the 100-px view; 40 px at depth 5 under a 30° fov is
// 40 × 2·5·tan 15° / 100 = 1.0718 world units.
const PIN_90PX = 1.0718;

describe("createPinController — stage peek pin", () => {
  it("eases the converged offset in over easeMs", () => {
    const { camera, pins, scene } = createFixture();
    pins.setPeekTarget({ targetXpx: 90, easeMs: 200, holdsPosture: false });

    for (let i = 0; i < 10; i += 1) stepPins(pins, camera, scene, 0.01);
    expect(scene.position.x).toBeCloseTo(PIN_90PX / 2, 2);
    for (let i = 0; i < 10; i += 1) stepPins(pins, camera, scene, 0.01);
    expect(scene.position.x).toBeCloseTo(PIN_90PX, 3);
  });

  it("eases a cleared pin back to the centre over release.easeMs, and snaps without one", () => {
    const { camera, pins, scene } = createFixture();
    pins.setPeekTarget({ targetXpx: 90, holdsPosture: false });
    for (let i = 0; i < 20; i += 1) stepPins(pins, camera, scene);

    pins.setPeekTarget(null, { easeMs: 200 });
    for (let i = 0; i < 10; i += 1) stepPins(pins, camera, scene, 0.01);
    expect(scene.position.x).toBeCloseTo(PIN_90PX / 2, 3);
    for (let i = 0; i < 10; i += 1) stepPins(pins, camera, scene, 0.01);
    expect(scene.position.x).toBe(0);

    pins.setPeekTarget({ targetXpx: 90, holdsPosture: false });
    for (let i = 0; i < 20; i += 1) stepPins(pins, camera, scene);
    pins.setPeekTarget(null);
    expect(scene.position.x).toBe(0);
  });

  it("pins her window's px inside a travel's view window", () => {
    // A 100-px view drawn at x 300 of a 400 × 100 canvas, as a travel parks it.
    const view = { x: 300, y: 0, width: 100, height: 100 };
    const { camera, mountWidth, pins, scene } = createFixture(view);
    mountWidth.mockReturnValue(400);
    camera.setViewOffset(100, 100, -300, 0, 400, 100);
    camera.updateProjectionMatrix();
    pins.setPeekTarget({ targetXpx: 90, holdsPosture: false });

    for (let i = 0; i < 30; i += 1) stepPins(pins, camera, scene);

    expect(scene.position.x).toBeCloseTo(PIN_90PX, 3);
  });

  it("holds no posture: a set stage pin is not peeking", () => {
    const { pins } = createFixture();

    expect(pins.setPeekTarget({ targetXpx: 90, holdsPosture: false })).toBe(true);
    expect(pins.isPeeking()).toBe(false);
  });
});

describe("createPinController — lifecycle", () => {
  it("replaces the cached hips bone on load", () => {
    const { pins } = createFixture();
    const replacement = new THREE.Object3D();
    const nextVrm = {
      scene: new THREE.Object3D(),
      humanoid: { getNormalizedBoneNode: () => replacement },
    } as unknown as VRM;

    pins.onVrmLoaded(nextVrm);

    expect(pins.hipsBone()).toBe(replacement);
  });

  it("preserves the perch target but clears offsets, peek state, and cached refs on dispose", () => {
    const { camera, pins, scene } = createFixture();
    pins.setPerchTarget({ edgeLocalYpx: 10 });
    stepPins(pins, camera, scene);
    scene.position.x = 3;
    scene.position.z = 4;
    const pinnedY = scene.position.y;

    pins.onVrmDisposed();

    expect(pins.isPerched()).toBe(true);
    expect(pins.isConverging()).toBe(false);
    expect(pins.hipsBone()).toBeNull();
    expect(scene.position.toArray()).toEqual([0, pinnedY, 0]);

    const nextHips = new THREE.Object3D();
    const nextScene = new THREE.Object3D();
    nextScene.add(nextHips);
    const nextVrm = {
      scene: nextScene,
      humanoid: { getNormalizedBoneNode: () => nextHips },
    } as unknown as VRM;
    pins.onVrmLoaded(nextVrm);
    nextScene.updateWorldMatrix(true, true);
    stepPins(pins, camera, nextScene);
    expect(nextScene.position.y).toBeCloseTo(pinnedY);

    pins.setPerchTarget(null);
    pins.setPeekTarget({ targetXpx: 90 });
    stepPins(pins, camera, nextScene);
    const peekFirstX = nextScene.position.x;
    expect(pins.isPeeking()).toBe(true);
    expect(pins.isConverging()).toBe(true);

    pins.onVrmDisposed();

    expect(pins.isPeeking()).toBe(false);
    expect(pins.isConverging()).toBe(false);
    expect(nextScene.position.x).toBe(0);
    expect(nextScene.position.z).toBe(0);

    const finalHips = new THREE.Object3D();
    const finalScene = new THREE.Object3D();
    finalScene.add(finalHips);
    pins.onVrmLoaded({
      scene: finalScene,
      humanoid: { getNormalizedBoneNode: () => finalHips },
    } as unknown as VRM);
    finalScene.updateWorldMatrix(true, true);
    pins.setPeekTarget({ targetXpx: 90 });
    stepPins(pins, camera, finalScene);
    expect(finalScene.position.x).toBeCloseTo(peekFirstX);
  });

  it("starts the next model at 0 with no fade after disposing mid-release", () => {
    const { camera, pins, scene } = createFixture();
    pins.setPerchTarget({ edgeLocalYpx: 10 });
    for (let i = 0; i < 20; i += 1) stepPins(pins, camera, scene);
    pins.setPerchTarget(null, { easeMs: 200 });
    stepPins(pins, camera, scene, 0.01);

    pins.onVrmDisposed();

    expect(pins.perchOffsetY()).toBe(0);
    expect(pins.isConverging()).toBe(false);

    const nextHips = new THREE.Object3D();
    const nextScene = new THREE.Object3D();
    nextScene.add(nextHips);
    pins.onVrmLoaded({
      scene: nextScene,
      humanoid: { getNormalizedBoneNode: () => nextHips },
    } as unknown as VRM);
    nextScene.updateWorldMatrix(true, true);
    stepPins(pins, camera, nextScene);

    expect(nextScene.position.y).toBe(0);
  });
});
