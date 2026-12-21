/** Converts points between world space and her facing-local frame around her root origin. */

import * as THREE from "three";

const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** Writes `world` into `out` relative to `origin`, rotated back by `facingYaw` into her facing frame. */
export function worldToFacingLocal(
  world: THREE.Vector3,
  origin: THREE.Vector3,
  facingYaw: number,
  out: THREE.Vector3,
): void {
  out.copy(world).sub(origin);
  if (facingYaw !== 0) out.applyAxisAngle(Y_AXIS, -facingYaw);
}

/** Writes her facing-local point `local` into `out` in world space, yawed by `facingYaw` about `origin`. */
export function facingLocalToWorld(
  local: THREE.Vector3,
  origin: THREE.Vector3,
  facingYaw: number,
  out: THREE.Vector3,
): void {
  out.copy(local);
  if (facingYaw !== 0) out.applyAxisAngle(Y_AXIS, facingYaw);
  out.add(origin);
}
