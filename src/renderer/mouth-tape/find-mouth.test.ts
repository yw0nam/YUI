/** Tests for src/renderer/mouth-tape/find-mouth.ts — her mouth box from the vertices the aa expression moves. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { findMouth } from "./find-mouth";

type Vec3 = readonly [number, number, number];

function meshWithMorph(positions: readonly Vec3[], displacements: readonly Vec3[]): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions.flat(), 3));
  geometry.morphAttributes.position = [new THREE.Float32BufferAttribute(displacements.flat(), 3)];
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
}

function makeVrm(meshes: readonly THREE.Mesh[], aa: unknown): VRM {
  const scene = new THREE.Group();
  const head = new THREE.Object3D();
  head.position.set(0, 1.4, 0);
  scene.add(head);
  for (const mesh of meshes) head.add(mesh);
  scene.updateMatrixWorld(true);
  return {
    scene,
    expressionManager: { getExpression: (name: string) => (name === "aa" ? aa : null) },
  } as unknown as VRM;
}

describe("findMouth", () => {
  it("boxes the world points whose aa displacement is at least 30% of the largest", () => {
    const moving = meshWithMorph(
      [
        [-0.02, 0, 0.1],
        [0.02, 0, 0.1],
        [-0.02, 0.02, 0.12],
        [0.02, 0.02, 0.08],
      ],
      [
        [-0.02, 0, 0],
        [0.02, 0, 0],
        [-0.02, 0, 0],
        [0.02, 0, 0],
      ],
    );
    const faint = meshWithMorph(
      [
        [0.5, 0.5, 0.5],
        [0.7, 0.5, 0.5],
      ],
      [
        [0.005, 0, 0],
        [0, 0.005, 0],
      ],
    );
    const binds = [
      { primitives: [moving], index: 0 },
      { primitives: [faint], index: 0 },
    ];

    const mouth = findMouth(makeVrm([moving, faint], { binds }));

    expect(mouth?.center.x).toBeCloseTo(0, 6);
    expect(mouth?.center.y).toBeCloseTo(1.41, 6);
    expect(mouth?.center.z).toBeCloseTo(0.1, 6);
    expect(mouth?.frontZ).toBeCloseTo(0.12, 6);
    expect(mouth?.width).toBeCloseTo(0.04, 6);
  });

  it("returns null when the VRM has no aa expression", () => {
    const mesh = meshWithMorph([[-0.02, 0, 0.1]], [[-0.02, 0, 0]]);

    expect(findMouth(makeVrm([mesh], null))).toBeNull();
  });
});
