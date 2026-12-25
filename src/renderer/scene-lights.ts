import * as THREE from "three";

/** One light at full strength: MToon adds every light up, so a second one clips her light colours to white. */
export function sceneLights(): THREE.Light[] {
  const dir = new THREE.DirectionalLight(0xffffff, Math.PI);
  dir.position.set(1, 1, 1).normalize();
  return [dir];
}
