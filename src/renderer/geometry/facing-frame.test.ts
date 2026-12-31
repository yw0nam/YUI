/** Tests for src/renderer/geometry/facing-frame.ts — converting points about her offset, yawed root. */

import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { facingLocalToWorld, worldToFacingLocal } from "./facing-frame";

describe("facing-frame", () => {
  it("maps world to facing-local and back about a root at (1, 2, 3) yawed 90 degrees", () => {
    const origin = new THREE.Vector3(1, 2, 3);
    const facingYaw = Math.PI / 2;

    const local = new THREE.Vector3();
    worldToFacingLocal(new THREE.Vector3(4, 5, 7), origin, facingYaw, local);
    expect(local.x).toBeCloseTo(-4, 6);
    expect(local.y).toBeCloseTo(3, 6);
    expect(local.z).toBeCloseTo(3, 6);

    const world = new THREE.Vector3();
    facingLocalToWorld(new THREE.Vector3(-4, 3, 3), origin, facingYaw, world);
    expect(world.x).toBeCloseTo(4, 6);
    expect(world.y).toBeCloseTo(5, 6);
    expect(world.z).toBeCloseTo(7, 6);
  });
});
