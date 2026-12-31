import * as THREE from "three";

/** The lights add up to 1: more clips light colours to white, and without the ambient light the far side of a PBR model is black. */
export function sceneLights(): THREE.Light[] {
  const dir = new THREE.DirectionalLight(0xffffff, 0.7 * Math.PI);
  dir.position.set(1, 1, 1).normalize();
  const ambient = new THREE.AmbientLight(0xffffff, 0.3 * Math.PI);
  return [dir, ambient];
}
