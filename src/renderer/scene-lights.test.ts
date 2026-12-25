import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { sceneLights } from "./scene-lights";

function brightness(lights: THREE.Light[], normal: THREE.Vector3): number {
  let sum = 0;
  for (const light of lights) {
    if (light instanceof THREE.AmbientLight) {
      sum += light.intensity * light.color.r;
    } else if (light instanceof THREE.DirectionalLight) {
      const toLight = light.position.clone().normalize();
      sum += light.intensity * light.color.r * Math.max(0, normal.dot(toLight));
    }
  }
  return sum / Math.PI;
}

describe("sceneLights", () => {
  it("lights a matte white surface on every side and never past white", () => {
    const lights = sceneLights();
    const toward = new THREE.Vector3();
    for (const light of lights) {
      if (light instanceof THREE.DirectionalLight) toward.add(light.position);
    }
    toward.normalize();

    expect(brightness(lights, toward)).toBeCloseTo(1);
    expect(brightness(lights, toward.clone().negate())).toBeGreaterThan(0.2);
  });
});
