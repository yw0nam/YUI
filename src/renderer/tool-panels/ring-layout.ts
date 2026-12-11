/** Arm-relative panel placement, ring orbit geometry, and DESIGN.md surface easing. */

import * as THREE from "three";
import type { ArmChain } from "./arm-ik";
import type { ToolKind } from "./presentation";

/** Prototype reference arm length on yui-aut0013 (metres), used to scale ring and panel sizes. */
const REF_ARM_LEN = 0.633179;
const BASE_ORBIT_RADIUS = 0.36;
const BASE_ORBIT_PANEL_W = 0.25;
const BASE_ACTIVE_PANEL_W = 0.38;

/** Arm-length-normalized offsets from right shoulder at rest, measured on yui-aut0013. */
const REF_FRONT_OFFSET_NORM = new THREE.Vector3(-0.406159, 0.013001, 0.556576);
const REF_SIDE_OFFSET_NORM = new THREE.Vector3(-0.681892, -0.049477, 0.227453);
const REF_FRONT_NORMAL = new THREE.Vector3(-0.513243, 0, 0.858243).normalize();
const REF_SIDE_NORMAL = new THREE.Vector3(-0.78, 0, 0.62).normalize();

/** Ring completes one revolution in 20 s. */
export const RING_ANGULAR_SPEED = (Math.PI * 2) / 20;
/** Starting angle so terminal sits near her working right side when the ring first opens. */
export const REST_ORBIT_ANGLE = 1.05;
/** Join and leave fade duration in seconds (200 ms). */
export const SURFACE_FADE_S = 0.2;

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

export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
export const easeOut = (k: number): number => 1 - (1 - k) ** 3;
export const easeInOut = (k: number): number =>
  k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Evaluates CSS `cubic-bezier(0.22, 1, 0.36, 1)` (DESIGN.md surface curve) at progress `t`. */
export function surfaceEase(t: number): number {
  const x = clamp01(t);
  if (x === 0 || x === 1) return x;
  const x1 = 0.22;
  const y1 = 1.0;
  const x2 = 0.36;
  const y2 = 1.0;
  // Solve B_x(u) = x via Newton-Raphson; monotonic cubic converges within 5 steps.
  let u = x;
  for (let i = 0; i < 6; i++) {
    const one = 1 - u;
    const bx = 3 * one * one * u * x1 + 3 * one * u * u * x2 + u * u * u;
    const dbx = 3 * one * one * x1 + 6 * one * u * (x2 - x1) + 3 * u * u * (1 - x2);
    if (Math.abs(dbx) < 1e-6) break;
    u = clamp01(u - (bx - x) / dbx);
  }
  const one = 1 - u;
  return 3 * one * one * u * y1 + 3 * one * u * u * y2 + u * u * u;
}

export function quatFromNormal(
  normal: THREE.Vector3,
  out = new THREE.Quaternion(),
): THREE.Quaternion {
  const n = normal.clone().normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(up, n);
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
  right.normalize();
  const up2 = new THREE.Vector3().crossVectors(n, right).normalize();
  return out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up2, n));
}

/** Computes arm-relative ring and front/side spots from the loaded VRM's right-arm chain. */
export function computeArmRelativePlacement(chain: ArmChain, restHipsY: number): PanelPlacement {
  const scale = chain.armLen / REF_ARM_LEN;
  const frontSpot = chain.restShoulderWorld
    .clone()
    .addScaledVector(REF_FRONT_OFFSET_NORM, chain.armLen);
  const sideCatch = chain.restShoulderWorld
    .clone()
    .addScaledVector(REF_SIDE_OFFSET_NORM, chain.armLen);
  return {
    orbitRadius: BASE_ORBIT_RADIUS * scale,
    orbitPanelW: BASE_ORBIT_PANEL_W * scale,
    activePanelW: BASE_ACTIVE_PANEL_W * scale,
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
  radialPad = 0.014,
): THREE.Vector3 {
  const r = radius + radialPad;
  return out.set(origin.x + Math.sin(angle) * r, origin.y + hipsY, origin.z + Math.cos(angle) * r);
}

/** Panel orientation blending radial outward direction with camera-facing readability. */
export function outwardQuat(
  pos: THREE.Vector3,
  origin: THREE.Vector3,
  cameraPos: THREE.Vector3,
  out = new THREE.Quaternion(),
): THREE.Quaternion {
  const outward = new THREE.Vector3(pos.x - origin.x, 0, pos.z - origin.z).normalize();
  const toCam = cameraPos.clone().sub(pos).normalize();
  const n = outward.multiplyScalar(0.38).add(toCam.multiplyScalar(0.62)).normalize();
  return quatFromNormal(n, out);
}

/** True when a looping playhead advancing `prev -> curr` crossed `target` within `period`. */
export function crossedFrame(prev: number, curr: number, target: number, period: number): boolean {
  if (prev < 0) return false;
  if (curr >= prev) return prev < target && curr >= target;
  if (prev - curr > period * 0.5) return prev < target || curr >= target;
  return false;
}
