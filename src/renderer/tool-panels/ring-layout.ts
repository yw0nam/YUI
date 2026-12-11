/** Arm-relative panel placement and waist-ring orbit geometry. */

import * as THREE from "three";
import type { ToolKind } from "../../contract";
import type { ArmChain } from "./arm-ik";

/** Reference arm length (metres) measured on the calibration rig; scales ring and panel dimensions. */
const REF_ARM_LEN_M = 0.633179;
const BASE_ORBIT_RADIUS_M = 0.36;
const BASE_ORBIT_PANEL_W_M = 0.25;
const BASE_ACTIVE_PANEL_W_M = 0.38;
const RING_RADIAL_PAD_M = 0.014;
const OUTWARD_NORMAL_BLEND = 0.38;
const CAMERA_NORMAL_BLEND = 0.62;

/** Arm-length-normalized offsets from the right shoulder at rest. */
const REF_FRONT_OFFSET_NORM = new THREE.Vector3(-0.406159, 0.013001, 0.556576);
const REF_SIDE_OFFSET_NORM = new THREE.Vector3(-0.681892, -0.049477, 0.227453);
const REF_FRONT_NORMAL = new THREE.Vector3(-0.513243, 0, 0.858243).normalize();
const REF_SIDE_NORMAL = new THREE.Vector3(-0.78, 0, 0.62).normalize();

/** Ring completes one revolution in 20 s. */
export const RING_ANGULAR_SPEED = (Math.PI * 2) / 20;
/** Starting orbit angle placing terminal near her right working side. */
export const REST_ORBIT_ANGLE = 1.05;
/** Standing orbit angle under reduced motion so none of the three 120° slots hides behind her. */
export const REDUCED_MOTION_ORBIT_ANGLE = 0;

/** Fixed angular offsets around the ring per kind so a joining panel never shifts existing ones. */
export const SLOT_OFFSET: Record<ToolKind, number> = {
  web: 0,
  terminal: -(Math.PI * 2) / 3,
  files: (Math.PI * 2) / 3,
};

export interface PanelPlacement {
  readonly orbitRadius: number;
  readonly orbitPanelW: number;
  readonly activePanelW: number;
  readonly restHipsY: number;
  readonly frontSpot: THREE.Vector3;
  readonly sideCatch: THREE.Vector3;
  readonly frontPanelQuat: THREE.Quaternion;
  readonly sidePanelQuat: THREE.Quaternion;
}

/** Builds a vertical-up panel orientation facing along `normal`. */
export function quatFromNormal(
  normal: THREE.Vector3,
  out = new THREE.Quaternion(),
): THREE.Quaternion {
  const unitNormal = normal.clone().normalize();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(worldUp, unitNormal);
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
  right.normalize();
  const up = new THREE.Vector3().crossVectors(unitNormal, right).normalize();
  return out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, unitNormal));
}

/** Computes arm-relative ring dimensions and front/side anchor poses from the right-arm chain. */
export function computeArmRelativePlacement(chain: ArmChain, restHipsY: number): PanelPlacement {
  const scale = chain.armLen / REF_ARM_LEN_M;
  const frontSpot = chain.restShoulderWorld
    .clone()
    .addScaledVector(REF_FRONT_OFFSET_NORM, chain.armLen);
  const sideCatch = chain.restShoulderWorld
    .clone()
    .addScaledVector(REF_SIDE_OFFSET_NORM, chain.armLen);
  return {
    orbitRadius: BASE_ORBIT_RADIUS_M * scale,
    orbitPanelW: BASE_ORBIT_PANEL_W_M * scale,
    activePanelW: BASE_ACTIVE_PANEL_W_M * scale,
    restHipsY,
    frontSpot,
    sideCatch,
    frontPanelQuat: quatFromNormal(REF_FRONT_NORMAL),
    sidePanelQuat: quatFromNormal(REF_SIDE_NORMAL),
  };
}

/** Point on the waist ring at `angle`, padded slightly outside the torus line. */
export function ringPoint(
  radius: number,
  hipsY: number,
  angle: number,
  origin: THREE.Vector3,
  out = new THREE.Vector3(),
): THREE.Vector3 {
  const paddedRadius = radius + RING_RADIAL_PAD_M;
  return out.set(
    origin.x + Math.sin(angle) * paddedRadius,
    origin.y + hipsY,
    origin.z + Math.cos(angle) * paddedRadius,
  );
}

/** Panel orientation blending radial outward direction with camera-facing readability. */
export function outwardQuat(
  position: THREE.Vector3,
  origin: THREE.Vector3,
  cameraPosition: THREE.Vector3,
  out = new THREE.Quaternion(),
): THREE.Quaternion {
  const outward = new THREE.Vector3(position.x - origin.x, 0, position.z - origin.z).normalize();
  const toCamera = cameraPosition.clone().sub(position).normalize();
  const normal = outward
    .multiplyScalar(OUTWARD_NORMAL_BLEND)
    .add(toCamera.multiplyScalar(CAMERA_NORMAL_BLEND))
    .normalize();
  return quatFromNormal(normal, out);
}
