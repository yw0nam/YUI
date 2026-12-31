/**
 * screen-probes.test.ts
 *
 * Pins the renderer's read-only screen probes (feet anchor, width, pixels per
 * metre, hand anchors, tap points, perch seat) against a bare camera and a fake
 * humanoid, comparing against the pure helpers they delegate to. Node env, no
 * DOM/WebGL (same pattern as perch-geometry.test.ts).
 */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  characterScreenHeight,
  projectToScreen,
  seatAnchorWorld,
  worldYPerPixel,
} from "./perch-geometry";
import { projectBoxWidthPx, projectFeetAnchor } from "./project-anchor";
import { createScreenProbes } from "./screen-probes";

const W = 400;
const H = 600;

/** Camera at (0, 1, 5) looking at (0, 1, 0) — the model stands 5 units in front. */
function makeCamera(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 1, 5);
  camera.lookAt(0, 1, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return camera;
}

/**
 * Bare camera + fake humanoid fixtures. The bones are world-space Object3D
 * nodes exposed through a fake VRM humanoid; the body is a mesh spanning the
 * character box (−0.3, 0, −0.2)–(0.3, 1.6, 0.2) so Box3.setFromObject(scene)
 * is non-empty (bare Object3Ds contribute nothing to a box).
 */
function makeFixture() {
  const camera = makeCamera();
  const scene = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.6, 0.4));
  body.position.y = 0.8; // rest the box on the ground: y ∈ [0, 1.6]
  scene.add(body);
  const bones = new Map<string, THREE.Object3D>();
  const bone = (name: string, x: number, y: number, z: number): THREE.Object3D => {
    const node = new THREE.Object3D();
    node.name = name;
    node.position.set(x, y, z);
    scene.add(node);
    bones.set(name, node);
    return node;
  };
  const head = bone("head", 0, 1.5, 0);
  const hips = bone("hips", 0, 0.9, 0);
  bone("upperChest", 0, 1.2, 0);
  bone("chest", 0, 1.1, 0);
  bone("leftHand", -0.4, 0.9, 0);
  const rightHand = bone("rightHand", 0.4, 0.9, 0);
  scene.updateWorldMatrix(true, true);

  const vrm = {
    scene,
    humanoid: { getNormalizedBoneNode: (name: string) => bones.get(name) ?? null },
  } as unknown as VRM;
  const modelBox = new THREE.Box3().setFromObject(scene);

  // Mutable locals the probes read through the deps — each case sets its own.
  let currentVrm: VRM | undefined = vrm;
  let box: THREE.Box3 | undefined = modelBox;
  const make = (overrides?: {
    hipsBone?: () => THREE.Object3D | null;
    seatDrop?: number;
    cameraAt?: (aspect: number, k: number) => THREE.PerspectiveCamera | null;
  }) =>
    createScreenProbes({
      camera,
      getVrm: () => currentVrm,
      getModelBox: () => box,
      mountWidth: () => W,
      mountHeight: () => H,
      hipsBone: () => hips,
      seatDrop: 0.1,
      cameraAt: () => null,
      ...overrides,
    });
  return {
    camera,
    modelBox,
    hips,
    head,
    rightHand,
    make,
    hideVrm: (): void => {
      currentVrm = undefined;
    },
    hideBox: (): void => {
      box = undefined;
    },
    /** Move her scene the way the pins do: the peek pin's x and z, the grounding's y. */
    moveBody: (dx: number, dy = 0): void => {
      scene.position.x += dx;
      scene.position.y += dy;
      scene.updateWorldMatrix(true, true);
    },
    removeBone: (name: string): void => {
      bones.delete(name);
    },
  };
}

describe("createScreenProbes", () => {
  it("returns null from every probe with no VRM and no model box", () => {
    const { make, hideVrm, hideBox } = makeFixture();
    hideVrm();
    hideBox();
    const probes = make();
    expect(probes.getCharacterAnchor()).toBeNull();
    expect(probes.getCharacterWidthPx()).toBeNull();
    expect(probes.getPerchProbe()).toBeNull();
    expect(probes.getTapPoints()).toBeNull();
    expect(probes.getHandAnchors()).toBeNull();
    expect(probes.getPxPerMetre()).toBeNull();
  });

  it("projects the feet anchor and width the same way the pure helpers do", () => {
    const { camera, modelBox, make } = makeFixture();
    const probes = make();
    expect(probes.getCharacterAnchor()).toEqual(projectFeetAnchor(modelBox, camera, W, H));
    expect(probes.getCharacterWidthPx()).toBeCloseTo(projectBoxWidthPx(modelBox, camera, W)!);
  });

  it("reads her feet share and drawn scale in another window from the camera fit to it", () => {
    const { make } = makeFixture();
    // The fit for that window: twice as far from her.
    const at = makeCamera();
    at.position.set(0, 1, 10);
    at.updateMatrixWorld();
    const probes = make({ cameraAt: () => at });

    const fit = probes.getFrameFit(400, 900, 0);

    expect(fit?.feetShare).toBeCloseTo(0.690411, 6);
    // Twice as far, in a window 1.5 times as tall: 0.75 of her drawn size now.
    expect(fit?.scale).toBeCloseTo(0.75, 9);
  });

  it("reads the fit at the stage framing it is asked for", () => {
    const { make } = makeFixture();
    // Her own fit at a 0.5 zoom stands twice as far as the stage's.
    const stage = makeCamera();
    const own = makeCamera();
    own.position.set(0, 1, 10);
    own.updateMatrixWorld();
    const probes = make({ cameraAt: (_aspect, k) => (k === 1 ? stage : own) });

    expect(probes.getFrameFit(400, 600, 1)?.feetShare).toBeCloseTo(0.888755, 6);
    expect(probes.getFrameFit(400, 600, 0)?.feetShare).toBeCloseTo(0.690411, 6);
  });

  it("reads the floor seam share at a chosen world height through the fit camera", () => {
    const { modelBox, make } = makeFixture();
    const at = makeCamera();
    const aspects: number[] = [];
    const probes = make({
      cameraAt: (aspect) => {
        aspects.push(aspect);
        return at;
      },
    });
    const centerX = (modelBox.min.x + modelBox.max.x) / 2;
    const projectedShare = (worldY: number): number => {
      const ndc = new THREE.Vector3(centerX, worldY, 0).project(at);
      return 1 - (ndc.y * 0.5 + 0.5);
    };

    const seam = probes.getFloorSeamShare(W, H, 1, 0);
    expect(seam).not.toBeNull();
    expect(seam!).toBeCloseTo(projectedShare(0), 9);
    expect(probes.getFloorSeamShare(W, H, 1, 0.5)).toBeCloseTo(projectedShare(0.5), 9);
    expect(aspects).toContain(W / H);

    // The fit's feet share projects the box corner nearest the camera (max z), the seam the mid-plane.
    expect(modelBox.max.z).toBeGreaterThan(0);
    const fit = probes.getFrameFit(W, H, 1)!;
    expect(seam!).not.toBeCloseTo(fit.feetShare, 3);
    expect(seam!).toBeLessThan(fit.feetShare);
  });

  it("returns null from the floor seam probe with no model box, no fit camera or no world y", () => {
    const { make, hideBox } = makeFixture();
    const at = makeCamera();
    const probes = make({ cameraAt: () => at });
    expect(probes.getFloorSeamShare(W, H, 1, 0)).not.toBeNull();
    expect(make().getFloorSeamShare(W, H, 1, 0)).toBeNull(); // no fit camera
    expect(probes.getFloorSeamShare(W, H, 1, Number.NaN)).toBeNull();
    expect(probes.getFloorSeamShare(W, H, 1, Number.POSITIVE_INFINITY)).toBeNull();
    hideBox();
    expect(probes.getFloorSeamShare(W, H, 1, 0)).toBeNull();
  });

  it("reports a finite positive pixels-per-metre that grows as the model comes closer", () => {
    const { camera, modelBox, make } = makeFixture();
    const probes = make();
    const far = probes.getPxPerMetre();
    expect(far).not.toBeNull();
    expect(Number.isFinite(far!)).toBe(true);
    // A positive, growing value survives any constant rescale; pin the scale itself.
    const { min, max } = modelBox;
    const feet = new THREE.Vector3((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);
    const depth = feet.sub(camera.position).dot(camera.getWorldDirection(new THREE.Vector3()));
    expect(far!).toBeCloseTo(1 / worldYPerPixel(camera, depth, H)!, 9);
    modelBox.translate(new THREE.Vector3(0, 0, 1)); // 1 unit toward the camera at z=5.
    const near = probes.getPxPerMetre();
    expect(near).not.toBeNull();
    expect(Number.isFinite(near!)).toBe(true);
    expect(near!).toBeGreaterThan(far!);
  });

  it("returns hand anchors only when both hand bones exist", () => {
    const { make, removeBone, rightHand } = makeFixture();
    const hands = make().getHandAnchors();
    expect(hands).not.toBeNull();
    expect(hands!.left.x).toBeLessThan(hands!.right.x);
    removeBone(rightHand.name);
    expect(make().getHandAnchors()).toBeNull();

    const noLeft = makeFixture();
    noLeft.removeBone("leftHand");
    expect(noLeft.make().getHandAnchors()).toBeNull();
  });

  it("returns tap points with the projected character height", () => {
    const { camera, modelBox, head, make } = makeFixture();
    const taps = make().getTapPoints();
    expect(taps).not.toBeNull();
    expect(taps!.head).not.toBeNull();
    expect(taps!.chest).not.toBeNull();
    expect(taps!.hips).not.toBeNull();
    expect(taps!.head!.y).toBeLessThan(taps!.hips!.y); // screen y grows downward
    const { min, max } = modelBox;
    const feet = new THREE.Vector3((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);
    const headWorld = head.getWorldPosition(new THREE.Vector3());
    expect(taps!.charHpx).toBeCloseTo(characterScreenHeight(headWorld, feet, camera, W, H)!, 9);

    // The chest point prefers `upperChest`, falling back to the lower `chest` bone.
    const noUpperChest = makeFixture();
    noUpperChest.removeBone("upperChest");
    const fallback = noUpperChest.make().getTapPoints()!.chest;
    expect(fallback).not.toBeNull();
    expect(fallback!.y).toBeGreaterThan(taps!.chest!.y); // chest sits below upperChest
  });

  it("seats the perch probe at the hips dropped by seatDrop", () => {
    const { camera, hips, head, modelBox, make } = makeFixture();
    const probe = make().getPerchProbe();
    expect(probe).not.toBeNull();
    const headWorld = head.getWorldPosition(new THREE.Vector3());
    const { min, max } = modelBox;
    const feet = new THREE.Vector3((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);
    expect(probe!.charHpx).toBeCloseTo(characterScreenHeight(headWorld, feet, camera, W, H)!, 9);
    const hipsWorld = hips.getWorldPosition(new THREE.Vector3());
    const expected = projectToScreen(seatAnchorWorld(hipsWorld, 0.1), camera, W, H)!;
    expect(probe!.seatPx.x).toBeCloseTo(expected.x, 9);
    expect(probe!.seatPx.y).toBeCloseTo(expected.y, 9);
    const deeper = make({ seatDrop: 0.5 }).getPerchProbe()!;
    expect(deeper.seatPx.y).toBeGreaterThan(probe!.seatPx.y); // a larger drop seats lower
  });

  it("projects against the camera's current transform without the caller refreshing it", () => {
    const { camera, modelBox, make } = makeFixture();
    const probes = make();
    camera.position.set(0, 1, 3); // move in, and deliberately leave the matrices stale
    const got = probes.getCharacterAnchor();
    camera.updateMatrixWorld(); // only now refresh, to build the expectation
    expect(got).toEqual(projectFeetAnchor(modelBox, camera, W, H));
  });

  it("measures the height from the head bone to the carried box's feet", () => {
    const { camera, modelBox, head, make, moveBody } = makeFixture();
    const probes = make();
    moveBody(0, 0.5); // the grounding raises her drawn body; the carried box stays on the floor
    const headWorld = head.getWorldPosition(new THREE.Vector3());
    const { min, max } = modelBox;
    const carriedFeet = new THREE.Vector3((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);
    const liveFeet = new THREE.Vector3((min.x + max.x) / 2, min.y + 0.5, (min.z + max.z) / 2);
    const fromCarried = characterScreenHeight(headWorld, carriedFeet, camera, W, H)!;
    const fromLive = characterScreenHeight(headWorld, liveFeet, camera, W, H)!;
    expect(fromCarried).not.toBeCloseTo(fromLive, 3); // the two arms must be distinguishable
    expect(probes.getTapPoints()!.charHpx).toBeCloseTo(fromCarried, 9);
  });

  it("carries her box with the peek pin: her feet follow her x", () => {
    const { make, moveBody } = makeFixture();
    const probes = make();
    moveBody(0.5, 0); // the peek pin carries the scene half a metre to the right
    const at = probes.getCharacterAnchor();
    expect(at!.x).toBeCloseTo(274.641, 3);
    expect(at!.y).toBeCloseTo(533.253, 3);
    expect(probes.getCharacterWidthPx()).toBeCloseTo(89.569, 3);
  });

  it("keeps her standing feet when the grounding raises the scene", () => {
    const { make, moveBody } = makeFixture();
    const probes = make();
    moveBody(0, 0.3); // a perch offset plus a sole offset raise her drawn body
    const at = probes.getCharacterAnchor();
    expect(at!.x).toBeCloseTo(200, 9);
    expect(at!.y).toBeCloseTo(533.253178, 6);
  });

  it("returns null from the perch probe with no hips bone", () => {
    const { make } = makeFixture();
    const probes = make({ hipsBone: () => null });
    expect(probes.getPerchProbe()).toBeNull();
    expect(probes.getCharacterAnchor()).not.toBeNull();
  });
});
