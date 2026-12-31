/** Tests for src/renderer/motion/ik/bottom-edge-ik.ts — entrance-peek canvas-bottom grip on plain Object3D bones. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createBoneOffsets } from "../bone-offsets/bone-offsets";
import {
  BOTTOM_EDGE_ENTRANCE_ID,
  bottomEdgeGripWeights,
  createBottomEdgeIk,
  worldYAtCanvasBottom,
} from "./bottom-edge-ik";

const VIEWPORT_W = 1728;
const VIEWPORT_H = 1084;

function makeCamera(withViewOffset: boolean): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(22, VIEWPORT_W / VIEWPORT_H, 0.1, 100);
  camera.position.set(0, 1.4, 2);
  camera.lookAt(0, 1.4, 0);
  if (withViewOffset) camera.setViewOffset(3456, 2168, 0, 800, VIEWPORT_W, VIEWPORT_H);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return camera;
}

function ndcY(camera: THREE.PerspectiveCamera, point: THREE.Vector3): number {
  return point.clone().project(camera).y;
}

/** Builds one side's T-pose arm from plain Object3D nodes, the left mirrored along +X. */
function addArm(
  root: THREE.Group,
  bones: Record<string, THREE.Object3D>,
  side: "left" | "right",
): void {
  const sign = side === "left" ? 1 : -1;
  const upper = new THREE.Object3D();
  upper.position.set(0.12 * sign, 1.4, 0);
  const lower = new THREE.Object3D();
  lower.position.set(0.26 * sign, 0, 0);
  const hand = new THREE.Object3D();
  hand.position.set(0.24 * sign, 0, 0);
  const middleProximal = new THREE.Object3D();
  middleProximal.position.set(0.07 * sign, 0, 0);
  const middleIntermediate = new THREE.Object3D();
  middleIntermediate.position.set(0.03 * sign, 0, 0);
  const indexIntermediate = new THREE.Object3D();
  indexIntermediate.position.set(0.07 * sign, 0, 0);
  const indexDistal = new THREE.Object3D();
  indexDistal.position.set(0.03 * sign, 0, 0);

  root.add(upper);
  upper.add(lower);
  lower.add(hand);
  hand.add(middleProximal);
  middleProximal.add(middleIntermediate);
  hand.add(indexIntermediate);
  indexIntermediate.add(indexDistal);

  bones[`${side}UpperArm`] = upper;
  bones[`${side}LowerArm`] = lower;
  bones[`${side}Hand`] = hand;
  bones[`${side}MiddleProximal`] = middleProximal;
  bones[`${side}MiddleIntermediate`] = middleIntermediate;
  bones[`${side}IndexIntermediate`] = indexIntermediate;
  bones[`${side}IndexDistal`] = indexDistal;
}

/** A fake VRM whose humanoid exposes the plain Object3D rig above. */
function makeFakeVrm(): {
  vrm: VRM;
  root: THREE.Group;
  bones: Record<string, THREE.Object3D>;
} {
  const root = new THREE.Group();
  const bones: Record<string, THREE.Object3D> = {};
  addArm(root, bones, "left");
  addArm(root, bones, "right");
  root.updateMatrixWorld(true);
  const vrm = {
    scene: root,
    humanoid: { getNormalizedBoneNode: (name: string) => bones[name] ?? null },
  } as unknown as VRM;
  return { vrm, root, bones };
}

/** Raises both arms overhead so the middle fingers hang above the canvas bottom. */
function poseArmsUp(root: THREE.Group, bones: Record<string, THREE.Object3D>): void {
  bones.rightUpperArm.quaternion.setFromEuler(new THREE.Euler(0, 0, -1.15));
  bones.leftUpperArm.quaternion.setFromEuler(new THREE.Euler(0, 0, 1.15));
  root.updateMatrixWorld(true);
}

const RIGHT_BONES = ["rightUpperArm", "rightLowerArm", "rightHand"] as const;

describe("bottomEdgeGripWeights", () => {
  it("holds both hands off before the ramp-in and after the drop", () => {
    for (const timeS of [0, 0.45, 4.95, 5.5, Number.NaN]) {
      expect(bottomEdgeGripWeights(timeS)).toEqual({ left: 0, right: 0 });
    }
  });

  it("ramps both hands in together between 0.45 s and 0.70 s", () => {
    const mid = bottomEdgeGripWeights(0.575);
    expect(mid.left).toBeGreaterThan(0);
    expect(mid.right).toBe(mid.left);
    expect(mid.left).toBeLessThan(1);
  });

  it("grips at full weight across the plateau", () => {
    for (const timeS of [0.7, 2.5]) {
      expect(bottomEdgeGripWeights(timeS)).toEqual({ left: 1, right: 1 });
    }
  });

  it("releases the right hand early for the shh gesture", () => {
    const shh = bottomEdgeGripWeights(3.45);
    expect(shh.left).toBe(1);
    expect(shh.right).toBeGreaterThan(0);
    expect(shh.right).toBeLessThan(1);
    for (const timeS of [3.6, 4.2]) {
      expect(bottomEdgeGripWeights(timeS)).toEqual({ left: 1, right: 0 });
    }
  });

  it("releases the left hand last", () => {
    const drop = bottomEdgeGripWeights(4.825);
    expect(drop.left).toBeGreaterThan(0);
    expect(drop.left).toBeLessThan(1);
    expect(drop.right).toBe(0);
  });
});

describe("worldYAtCanvasBottom", () => {
  it("solves the world Y that projects to the canvas bottom", () => {
    for (const withViewOffset of [false, true]) {
      const camera = makeCamera(withViewOffset);
      for (const [x, z] of [
        [0, 0],
        [0.2, 0.05],
        [-0.3, -0.1],
      ]) {
        const y = worldYAtCanvasBottom(camera, x, z);
        expect(y).not.toBeNull();
        expect(ndcY(camera, new THREE.Vector3(x, y as number, z))).toBeCloseTo(-1, 5);
      }
    }
  });

  it("returns null for a point behind the camera or a non-finite input", () => {
    const camera = makeCamera(true);
    expect(worldYAtCanvasBottom(camera, 0, 5)).toBeNull();
    expect(worldYAtCanvasBottom(camera, Number.NaN, 0)).toBeNull();
    expect(worldYAtCanvasBottom(camera, 0, Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe("createBottomEdgeIk", () => {
  function mount(): {
    vrm: VRM;
    root: THREE.Group;
    bones: Record<string, THREE.Object3D>;
    camera: THREE.PerspectiveCamera;
    motion: { id: string | null; time: number | null };
    setEnabled: (enabled: boolean) => void;
    step: () => void;
  } {
    const { vrm, root, bones } = makeFakeVrm();
    const camera = makeCamera(true);
    const offsets = createBoneOffsets();
    const motion = { id: null as string | null, time: null as number | null };
    const participant = createBottomEdgeIk({
      camera,
      addRotation: offsets.add,
      getMotionId: () => motion.id,
      getMotionTime: () => motion.time,
    });
    participant.onVrmLoaded?.(vrm);
    poseArmsUp(root, bones);
    return {
      vrm,
      root,
      bones,
      camera,
      motion,
      setEnabled: (enabled) => participant.setEnabled(enabled),
      step: () => participant.step({ vrm, dt: 1 / 60, elapsed: 0 }),
    };
  }

  it("adds no offsets while disabled or while another motion plays", () => {
    const rig = mount();
    const before = RIGHT_BONES.map((name) => rig.bones[name].quaternion.clone());

    rig.step();
    RIGHT_BONES.forEach((name, index) => {
      expect(rig.bones[name].quaternion.angleTo(before[index])).toBe(0);
    });

    rig.setEnabled(true);
    rig.motion.id = "idle_01";
    rig.motion.time = 2.5;
    rig.step();
    RIGHT_BONES.forEach((name, index) => {
      expect(rig.bones[name].quaternion.angleTo(before[index])).toBe(0);
    });
  });

  it("lands both middle fingers on the canvas bottom through the grip plateau", () => {
    const rig = mount();
    rig.setEnabled(true);
    rig.motion.id = BOTTOM_EDGE_ENTRANCE_ID;
    rig.motion.time = 2.5;

    rig.step();
    rig.root.updateMatrixWorld(true);

    for (const name of ["leftMiddleIntermediate", "rightMiddleIntermediate"]) {
      const point = rig.bones[name].getWorldPosition(new THREE.Vector3());
      expect(ndcY(rig.camera, point)).toBeCloseTo(-1, 3);
    }
  });

  it("keeps the right arm on the shh gesture once its grip has released", () => {
    const rig = mount();
    rig.setEnabled(true);
    rig.motion.id = BOTTOM_EDGE_ENTRANCE_ID;
    rig.motion.time = 4;
    const before = RIGHT_BONES.map((name) => rig.bones[name].quaternion.clone());

    rig.step();
    rig.root.updateMatrixWorld(true);

    const left = rig.bones.leftMiddleIntermediate.getWorldPosition(new THREE.Vector3());
    expect(ndcY(rig.camera, left)).toBeCloseTo(-1, 3);
    RIGHT_BONES.forEach((name, index) => {
      expect(rig.bones[name].quaternion.angleTo(before[index])).toBe(0);
    });
  });
});
