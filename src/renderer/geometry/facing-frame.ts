/** Converts points between world space and her facing-local frame around her root origin. */

import * as THREE from "three";

const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** Her root origin and both wrists in her facing frame, captured for a prop anchored to her hands. */
export interface FacingHands {
  facingYaw: number;
  readonly origin: THREE.Vector3;
  readonly leftWrist: THREE.Vector3;
  readonly rightWrist: THREE.Vector3;
}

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

/** Updates `scene`'s world matrices and writes her facing yaw, root origin and both wrists into `out`. */
export function captureFacingHands(
  out: FacingHands,
  scene: THREE.Object3D,
  baseYaw: number,
  leftHand: THREE.Object3D,
  rightHand: THREE.Object3D,
): void {
  scene.updateMatrixWorld(true);
  out.facingYaw = scene.rotation.y - baseYaw;
  out.origin.copy(scene.position);
  leftHand.getWorldPosition(out.leftWrist);
  rightHand.getWorldPosition(out.rightWrist);
  worldToFacingLocal(out.leftWrist, out.origin, out.facingYaw, out.leftWrist);
  worldToFacingLocal(out.rightWrist, out.origin, out.facingYaw, out.rightWrist);
}
