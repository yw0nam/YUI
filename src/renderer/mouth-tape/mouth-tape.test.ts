// @vitest-environment jsdom
/** Tests for src/renderer/mouth-tape/mouth-tape.ts — the Mouth tape mesh on her head bone and its fade. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOOL_PANELS_LAYER } from "../tool-panels/presentation";
import { createMouthTape, type MouthTape } from "./mouth-tape";

const MOUTH_DISPLACEMENTS: ReadonlyArray<readonly [number, number, number]> = [
  [-0.02, 0, 0],
  [0.02, 0, 0],
  [-0.02, 0, 0],
  [0.02, 0, 0],
];

function mouthPositions(width: number): ReadonlyArray<readonly [number, number, number]> {
  const left = 0.2 - width / 2;
  const right = 0.2 + width / 2;
  return [
    [right, 1.4, 0.22],
    [right, 1.4, 0.18],
    [right, 1.42, 0.22],
    [left, 1.42, 0.18],
  ];
}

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

interface RigOptions {
  withMouth?: boolean;
  mouthWidth?: number;
  /** Width in metres of the box her `blink` expression moves; no `blink` expression without it. */
  eyeSpan?: number;
}

function makeRig(options?: RigOptions): {
  head: THREE.Object3D;
  vrm: VRM;
} {
  const scene = new THREE.Group();
  const head = new THREE.Object3D();
  head.position.set(0.1, 1.4, 0.2);
  head.rotation.y = Math.PI / 2;
  scene.add(head);

  let aa: unknown = null;
  if (options?.withMouth !== false) {
    const geometry = new THREE.BufferGeometry();
    const positions = mouthPositions(options?.mouthWidth ?? 0.04);
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions.flat(), 3));
    geometry.morphAttributes.position = [
      new THREE.Float32BufferAttribute(MOUTH_DISPLACEMENTS.flat(), 3),
    ];
    const mouthMesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    scene.add(mouthMesh);
    aa = { binds: [{ primitives: [mouthMesh], index: 0 }] };
  }

  let blink: unknown = null;
  if (options?.eyeSpan !== undefined) {
    const half = options.eyeSpan / 2;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([0.2 - half, 1.46, 0.2, 0.2 + half, 1.46, 0.2], 3),
    );
    geometry.morphAttributes.position = [
      new THREE.Float32BufferAttribute([0, -0.01, 0, 0, -0.01, 0], 3),
    ];
    const eyeMesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    scene.add(eyeMesh);
    blink = { binds: [{ primitives: [eyeMesh], index: 0 }] };
  }

  const expressions: Record<string, unknown> = { aa, blink };
  const vrm = {
    scene,
    humanoid: { getRawBoneNode: (name: string) => (name === "head" ? head : null) },
    expressionManager: { getExpression: (name: string) => expressions[name] ?? null },
  } as unknown as VRM;

  return { head, vrm };
}

function makeHarness(options?: RigOptions): {
  head: THREE.Object3D;
  vrm: VRM;
  tape: MouthTape;
  step(dt: number): void;
} {
  const rig = makeRig(options);
  const tape = createMouthTape();
  return { ...rig, tape, step: (dt) => tape.step({ vrm: rig.vrm, dt, elapsed: 0 }) };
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
    expect(h.tape.isOn()).toBe(true);
    h.step(0.07);
    h.step(0.07);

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
    expect(h.tape.isOn()).toBe(false);
    h.step(0.14);

    expect(h.head.children).toHaveLength(0);
  });

  it("set(false) fades back to hidden, isConverging is true only while fading, and onVrmDisposed removes the mesh", () => {
    const h = makeHarness();
    h.tape.onVrmLoaded(h.vrm);
    expect(h.tape.isConverging()).toBe(false);
    h.tape.set(true);
    expect(h.tape.isOn()).toBe(true);
    expect(h.tape.isConverging()).toBe(true);
    h.step(0.14);
    expect(h.tape.isConverging()).toBe(false);
    expect(h.head.children).toHaveLength(1);
    const mesh = h.head.children[0] as THREE.Mesh;
    const material = mesh.material as THREE.MeshBasicMaterial;
    expect(material.opacity).toBe(1);

    h.tape.set(false);
    expect(h.tape.isOn()).toBe(false);
    expect(h.tape.isConverging()).toBe(true);
    h.step(0.07);
    expect(material.opacity).toBeGreaterThan(0);
    expect(material.opacity).toBeLessThan(1);
    expect(h.tape.isConverging()).toBe(true);
    h.step(0.07);
    expect(material.opacity).toBe(0);
    expect(mesh.visible).toBe(false);
    expect(h.tape.isConverging()).toBe(false);

    h.tape.onVrmDisposed();
    expect(h.head.children).toHaveLength(0);
  });

  it("set(true) before a VRM load fades the tape in once the VRM loads", () => {
    const h = makeHarness();
    h.tape.set(true);
    expect(h.tape.isOn()).toBe(false);
    h.tape.onVrmLoaded(h.vrm);
    expect(h.tape.isOn()).toBe(true);
    h.step(0.07);
    h.step(0.07);

    expect(h.head.children).toHaveLength(1);
    const material = (h.head.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
    expect(material.opacity).toBe(1);
  });

  it("the wanted tape shows on the next VRM after a dispose and load", () => {
    const first = makeRig();
    const second = makeRig();
    const tape = createMouthTape();
    tape.onVrmLoaded(first.vrm);
    tape.set(true);
    expect(tape.isOn()).toBe(true);
    tape.step({ vrm: first.vrm, dt: 0.14, elapsed: 0 });
    tape.onVrmDisposed();
    expect(tape.isOn()).toBe(false);
    tape.onVrmLoaded(second.vrm);
    expect(tape.isOn()).toBe(true);
    tape.step({ vrm: second.vrm, dt: 0.07, elapsed: 0 });
    tape.step({ vrm: second.vrm, dt: 0.07, elapsed: 0 });

    expect(second.head.children).toHaveLength(1);
    const material = (second.head.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
    expect(material.opacity).toBe(1);
    expect(first.head.children).toHaveLength(0);
  });

  it("fades in and out on surfaceEase, half-faded at half of TAPE_FADE_S in both directions", () => {
    const h = makeHarness();
    h.tape.onVrmLoaded(h.vrm);
    h.tape.set(true);
    h.step(0.07);
    const mesh = h.head.children[0] as THREE.Mesh;
    const material = mesh.material as THREE.MeshBasicMaterial;
    expect(material.opacity).toBeGreaterThan(0.9);
    h.step(0.07);
    expect(material.opacity).toBe(1);
    h.tape.set(false);
    h.step(0.07);
    expect(material.opacity).toBeLessThan(0.1);
  });

  it("a hide begun mid-show goes on from the opacity the tape had", () => {
    const h = makeHarness();
    h.tape.onVrmLoaded(h.vrm);
    h.tape.set(true);
    h.step(0.014);
    const material = (h.head.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
    const shown = material.opacity;
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(1);

    h.tape.set(false);
    h.step(0.0014);

    expect(material.opacity).toBeLessThan(shown);
    expect(material.opacity).toBeGreaterThan(0);
  });

  it("clamps the tape side to TAPE_MAX_M for a wide mouth and TAPE_MIN_M for a narrow one", () => {
    const wide = makeHarness({ mouthWidth: 0.1 });
    wide.tape.onVrmLoaded(wide.vrm);
    const wideMesh = wide.head.children[0] as THREE.Mesh;
    expect(wideMesh.scale.x).toBeCloseTo(0.055, 6);

    const narrow = makeHarness({ mouthWidth: 0.01 });
    narrow.tape.onVrmLoaded(narrow.vrm);
    const narrowMesh = narrow.head.children[0] as THREE.Mesh;
    expect(narrowMesh.scale.x).toBeCloseTo(0.03, 6);
  });

  it("keeps the tape within 38 % of the width her eyes span, and never under TAPE_MIN_M", () => {
    const side = (eyeSpan: number): number => {
      const h = makeHarness({ mouthWidth: 0.1, eyeSpan });
      h.tape.onVrmLoaded(h.vrm);
      return (h.head.children[0] as THREE.Mesh).scale.x;
    };

    expect(side(0.1)).toBeCloseTo(0.038, 6);
    expect(side(0.2)).toBeCloseTo(0.055, 6);
    expect(side(0.05)).toBeCloseTo(0.03, 6);
  });
});
