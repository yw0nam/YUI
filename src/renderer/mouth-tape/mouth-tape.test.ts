// @vitest-environment jsdom
/** Tests for src/renderer/mouth-tape/mouth-tape.ts — the Mouth tape mesh on her head bone and its fade. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOOL_PANELS_LAYER } from "../tool-panels/presentation";
import { createMouthTape, type MouthTape } from "./mouth-tape";

const MOUTH_POSITIONS: ReadonlyArray<readonly [number, number, number]> = [
  [0.2, 1.4, 0.22],
  [0.2, 1.4, 0.18],
  [0.22, 1.42, 0.22],
  [0.18, 1.42, 0.18],
];
const MOUTH_DISPLACEMENTS: ReadonlyArray<readonly [number, number, number]> = [
  [-0.02, 0, 0],
  [0.02, 0, 0],
  [-0.02, 0, 0],
  [0.02, 0, 0],
];

function stubContext(): CanvasRenderingContext2D {
  const props: Record<string, unknown> = {};
  return new Proxy(props, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      return () => undefined;
    },
    set(target, prop: string, value) {
      target[prop] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

function makeHarness(options?: { withMouth?: boolean }): {
  head: THREE.Object3D;
  vrm: VRM;
  tape: MouthTape;
} {
  const scene = new THREE.Group();
  const head = new THREE.Object3D();
  head.position.set(0.1, 1.4, 0.2);
  head.rotation.y = Math.PI / 2;
  scene.add(head);

  let aa: unknown = null;
  if (options?.withMouth !== false) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(MOUTH_POSITIONS.flat(), 3));
    geometry.morphAttributes.position = [
      new THREE.Float32BufferAttribute(MOUTH_DISPLACEMENTS.flat(), 3),
    ];
    const mouthMesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    scene.add(mouthMesh);
    aa = { binds: [{ primitives: [mouthMesh], index: 0 }] };
  }

  const vrm = {
    scene,
    humanoid: { getRawBoneNode: (name: string) => (name === "head" ? head : null) },
    expressionManager: { getExpression: (name: string) => (name === "aa" ? aa : null) },
  } as unknown as VRM;

  return { head, vrm, tape: createMouthTape({ document }) };
}

describe("createMouthTape", () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() =>
      stubContext()) as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("puts the tape on her head bone facing world +Z, opaque after TAPE_FADE_S of steps", () => {
    const h = makeHarness();
    h.tape.onVrmLoaded(h.vrm);
    h.tape.set(true);
    h.tape.step(0.07);
    h.tape.step(0.07);

    expect(h.head.children).toHaveLength(1);
    const mesh = h.head.children[0] as THREE.Mesh;
    expect(mesh.layers.isEnabled(TOOL_PANELS_LAYER)).toBe(true);
    const material = mesh.material as THREE.MeshBasicMaterial;
    expect(material.opacity).toBe(1);
    expect(mesh.position.x).toBeCloseTo(-0.024, 6);
    expect(mesh.position.y).toBeCloseTo(0.01, 6);
    expect(mesh.position.z).toBeCloseTo(0.1, 6);
    expect(mesh.scale.x).toBeCloseTo(0.048, 6);
    expect(mesh.scale.y).toBeCloseTo(0.048, 6);
    h.head.updateMatrixWorld(true);
    expect(
      mesh.getWorldQuaternion(new THREE.Quaternion()).angleTo(new THREE.Quaternion()),
    ).toBeCloseTo(0, 6);
  });

  it("set(true) adds no mesh and does not throw when the VRM gave no mouth", () => {
    const h = makeHarness({ withMouth: false });
    h.tape.onVrmLoaded(h.vrm);
    h.tape.set(true);
    h.tape.step(0.14);

    expect(h.head.children).toHaveLength(0);
  });

  it("set(false) fades back to hidden, isConverging is true only while fading, and onVrmDisposed removes the mesh", () => {
    const h = makeHarness();
    h.tape.onVrmLoaded(h.vrm);
    expect(h.tape.isConverging()).toBe(false);
    h.tape.set(true);
    expect(h.tape.isConverging()).toBe(true);
    h.tape.step(0.14);
    expect(h.tape.isConverging()).toBe(false);
    expect(h.head.children).toHaveLength(1);
    const mesh = h.head.children[0] as THREE.Mesh;
    const material = mesh.material as THREE.MeshBasicMaterial;
    expect(material.opacity).toBe(1);

    h.tape.set(false);
    expect(h.tape.isConverging()).toBe(true);
    h.tape.step(0.07);
    expect(material.opacity).toBeGreaterThan(0);
    expect(material.opacity).toBeLessThan(1);
    expect(h.tape.isConverging()).toBe(true);
    h.tape.step(0.07);
    expect(material.opacity).toBe(0);
    expect(mesh.visible).toBe(false);
    expect(h.tape.isConverging()).toBe(false);

    h.tape.onVrmDisposed();
    expect(h.head.children).toHaveLength(0);
  });
});
