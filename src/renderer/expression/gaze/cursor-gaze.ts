/**
 * Cursor-gaze head/eye tracking — the stateful three.js apply layer over the
 * pure ./gaze-tracker math.
 *
 * Maps the cursor's screen offset from the head directly to a yaw/pitch residual
 * (VTube-Studio style) rather than unprojecting into a 3D target — a screen-space
 * offset reads as a far smaller angle once actually unprojected through a camera.
 *
 * Owns the damped gaze state, cached head/neck bones, the claimed lookAt, and the
 * per-frame scratch vectors. step() post-multiplies the motion-posed head/neck and
 * sets the eye yaw/pitch each frame; nothing else reads gaze state except the frame
 * gate, which reads isConverging().
 *
 * The motion mixer writes a bone only when its value changes, so a held pose is not
 * rewritten between frames; each bone therefore keeps the pose its last turn was
 * applied over and turns from that pose again while the bone still holds that turn.
 */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { GazeKnobs } from "../../../config/validators/avatar/types";
import { downPitchSign } from "./bone-pitch";
import { advanceGaze, type GazeState, NEUTRAL_GAZE, splitHeadNeck } from "./gaze-tracker";

const DEG2RAD = Math.PI / 180;

/** Ceiling on the (yaw, pitch) residual vector magnitude — below disengageDeg on purpose. */
const MAX_RESIDUAL_DEG = 40;

/**
 * Cursor screen-offset → yaw/pitch residual (VTube-Studio style direct mapping). Both axes
 * normalize by the mount WIDTH (one reference length) so equal pixel offsets read as equal
 * angles regardless of aspect ratio. CSS y grows downward; pitch is negated so a cursor above
 * the head reads as positive (look up). The (yaw, pitch) vector is clamped to MAX_RESIDUAL_DEG,
 * scaling both components together so direction is preserved.
 */
export function cursorToResidual(
  cursor: { x: number; y: number },
  headCss: { x: number; y: number },
  mountWidthPx: number,
  sensitivityDeg: number,
): { residualYawDeg: number; residualPitchDeg: number; eccentricityDeg: number } {
  const nx = (cursor.x - headCss.x) / mountWidthPx;
  const ny = (cursor.y - headCss.y) / mountWidthPx;
  let residualYawDeg = nx * sensitivityDeg;
  let residualPitchDeg = -ny * sensitivityDeg;
  const mag = Math.hypot(residualYawDeg, residualPitchDeg);
  if (mag > MAX_RESIDUAL_DEG) {
    const scale = MAX_RESIDUAL_DEG / mag;
    residualYawDeg *= scale;
    residualPitchDeg *= scale;
  }
  return { residualYawDeg, residualPitchDeg, eccentricityDeg: Math.min(mag, MAX_RESIDUAL_DEG) };
}

/** A bone the gaze turns on top of the motion's pose, never on top of its own last turn. */
interface TurnedBone {
  turn(delta: THREE.Quaternion): void;
}

function turnedBone(bone: THREE.Object3D): TurnedBone {
  const pose = new THREE.Quaternion();
  // NaN never equals a bone value, so the first turn takes the bone's pose.
  const turned = new THREE.Quaternion(Number.NaN, Number.NaN, Number.NaN, Number.NaN);
  return {
    turn(delta) {
      // Still holding the last turn: the motion did not rewrite it, so turn from its pose again.
      if (bone.quaternion.equals(turned)) bone.quaternion.copy(pose);
      else pose.copy(bone.quaternion);
      turned.copy(bone.quaternion.multiply(delta));
    },
  };
}

/** Logger surface the gaze path needs (matches the renderer logger). */
interface GazeLog {
  error(event: string, fields?: Record<string, unknown>): void;
}

interface CursorGazeDeps {
  camera: THREE.Camera;
  /** The live VRM (or undefined) — read fresh each step; never cached across frames. */
  getVrm: () => VRM | undefined;
  /** configs/avatar.json thresholds; live path is setConfig. null until the config arrives. */
  gaze: GazeKnobs | null;
  log: GazeLog;
  /** Mount element width (CSS px) — head screen-projection + residual normalization. */
  mountWidth(): number;
  /** Mount element height (CSS px) — head screen-projection. */
  mountHeight(): number;
}

export interface CursorGaze {
  /**
   * One frame of cursor-gaze tracking — call after mixer.update, before vrm.update,
   * so the head/neck nudge rides on the posed skeleton and the eyes compose on it.
   */
  step(dt: number): void;
  /** Cache head/neck bones, reset damped state, claim lookAt for eye control. */
  onVrmLoaded(vrm: VRM): void;
  /** Drop bone/lookAt refs + reset damped state so nothing carries to the next VRM. */
  onVrmDisposed(): void;
  /** True while the damped gaze is still easing toward target — gates the idle frame cap. */
  isConverging(): boolean;
  /** Replace the tracking thresholds. */
  setConfig(next: GazeKnobs): void;
  /** Enable/disable head+eye tracking at runtime. Disabled ⇒ eased back to neutral. */
  setEnabled(enabled: boolean): void;
  /** Latest window-local CSS px cursor position; null = unavailable (eases back to neutral). */
  setCursorCss(pos: { x: number; y: number } | null): void;
}

export function createCursorGaze(deps: CursorGazeDeps): CursorGaze {
  const { camera, getVrm, log, mountWidth, mountHeight } = deps;

  // ── Cursor gaze (head/eye tracking) state ────────────────────────────────────
  // Thresholds from configs/avatar.json; null until the config arrives (this layer is
  // built with the renderer, before the config loads), and nothing tracks before then.
  let gazeConfig: GazeKnobs | null = deps.gaze;
  // Runtime on/off (persisted by main.ts). Disabled ⇒ eased back to neutral, not snapped.
  let gazeEnabled = true;
  // Persistent damped angles (deg) carried frame to frame.
  let gazeState: GazeState = { ...NEUTRAL_GAZE };
  // True while the damped gaze is still easing toward target — gates the idle frame cap.
  let gazeConverging = false;
  // Cached head/neck bones for the per-frame nudge (refreshed on load; no per-frame lookup).
  let gazeHeadBone: THREE.Object3D | null = null;
  let gazeHeadTurn: TurnedBone | null = null;
  let gazeNeckTurn: TurnedBone | null = null;
  // The bone pitch sign follows the model's native facing (VRM 0.x faces -Z).
  let bonePitchSign = -1;
  // True once the loaded VRM's lookAt has been claimed (autoUpdate off) for eye control.
  let gazeLookAtReady = false;
  // Latest window-local CSS px cursor position; null = unavailable.
  let gazeCursor: { x: number; y: number } | null = null;
  // Scratch reused every frame for the head's world→screen projection + bone-nudge apply.
  const gazeHeadPos = new THREE.Vector3();
  const gazeDeltaEuler = new THREE.Euler(0, 0, 0, "YXZ");
  const gazeDeltaQuat = new THREE.Quaternion();

  /**
   * One frame of cursor-gaze tracking — called after mixer.update, before vrm.update,
   * so the head/neck nudge rides on the posed skeleton into the humanoid/spring apply
   * and the eyes (driven via lookAt inside vrm.update) compose on the nudged head.
   *
   * Projects the head bone through the camera to its screen position, then maps the
   * cursor's screen offset from it directly to a yaw/pitch residual (see cursorToResidual),
   * damps toward the shaped targets, then post-multiplies the head/neck bones and sets the
   * eye yaw/pitch. Additive over whatever motion is playing, held or moving. No-op (no
   * bone writes) once settled.
   */
  function step(dt: number): void {
    const currentVrm = getVrm();
    if (!currentVrm || !gazeConfig) {
      gazeConverging = false;
      return;
    }
    let residualYawDeg = 0;
    let residualPitchDeg = 0;
    let eccentricityDeg = 0;
    const trackable = gazeEnabled && gazeHeadBone !== null && gazeCursor !== null;
    if (trackable) {
      try {
        const head = gazeHeadBone as THREE.Object3D;
        const cursor = gazeCursor as { x: number; y: number };
        head.getWorldPosition(gazeHeadPos);
        gazeHeadPos.project(camera); // world → NDC, in place
        const headCss = {
          x: (gazeHeadPos.x + 1) * 0.5 * mountWidth(),
          y: (1 - gazeHeadPos.y) * 0.5 * mountHeight(),
        };
        const res = cursorToResidual(cursor, headCss, mountWidth(), gazeConfig.sensitivity);
        residualYawDeg = res.residualYawDeg;
        residualPitchDeg = res.residualPitchDeg;
        eccentricityDeg = res.eccentricityDeg;
      } catch (err) {
        log.error("step_gaze_read", { error: String(err) });
      }
    }

    const adv = advanceGaze(
      gazeState,
      { enabled: trackable, residualYawDeg, residualPitchDeg, eccentricityDeg },
      gazeConfig,
      dt,
    );
    gazeState = adv.state;
    gazeConverging = adv.converging;
    if (!adv.active) return; // settled at neutral — leave the motion/eyes untouched.

    try {
      const hasNeck = gazeNeckTurn !== null;
      const yawSplit = splitHeadNeck(gazeState.headYaw, gazeConfig.headNeckSplit, hasNeck);
      const pitchSplit = splitHeadNeck(gazeState.headPitch, gazeConfig.headNeckSplit, hasNeck);
      if (gazeNeckTurn) {
        gazeDeltaEuler.set(
          bonePitchSign * pitchSplit.neck * DEG2RAD,
          yawSplit.neck * DEG2RAD,
          0,
          "YXZ",
        );
        gazeNeckTurn.turn(gazeDeltaQuat.setFromEuler(gazeDeltaEuler));
      }
      if (gazeHeadTurn) {
        gazeDeltaEuler.set(
          bonePitchSign * pitchSplit.head * DEG2RAD,
          yawSplit.head * DEG2RAD,
          0,
          "YXZ",
        );
        gazeHeadTurn.turn(gazeDeltaQuat.setFromEuler(gazeDeltaEuler));
      }
      // Eyes — applied inside vrm.update (after the head nudge is copied to raw bones).
      if (gazeLookAtReady && currentVrm.lookAt) {
        currentVrm.lookAt.yaw = gazeState.eyeYaw;
        // This module's pitch is positive up; three-vrm's lookAt pitch is positive down.
        currentVrm.lookAt.pitch = -gazeState.eyePitch;
      }
    } catch (err) {
      log.error("step_gaze_apply", { error: String(err) });
    }
  }

  function onVrmLoaded(vrm: VRM): void {
    // Cache head/neck for the per-frame gaze nudge; claim lookAt for eye control.
    gazeHeadBone = vrm.humanoid?.getNormalizedBoneNode("head") ?? null;
    gazeHeadTurn = gazeHeadBone ? turnedBone(gazeHeadBone) : null;
    const neck = vrm.humanoid?.getNormalizedBoneNode("neck");
    gazeNeckTurn = neck ? turnedBone(neck) : null;
    bonePitchSign = -downPitchSign(vrm);
    gazeState = { ...NEUTRAL_GAZE };
    gazeConverging = false;
    gazeLookAtReady = vrm.lookAt != null;
    if (vrm.lookAt) vrm.lookAt.autoUpdate = false; // we drive yaw/pitch ourselves each frame.
  }

  function onVrmDisposed(): void {
    // Drop gaze bone refs + reset damped state so nothing carries to the next VRM.
    gazeHeadBone = null;
    gazeHeadTurn = null;
    gazeNeckTurn = null;
    bonePitchSign = -1;
    gazeLookAtReady = false;
    gazeState = { ...NEUTRAL_GAZE };
    gazeConverging = false;
  }

  return {
    step,
    onVrmLoaded,
    onVrmDisposed,
    isConverging() {
      return gazeConverging;
    },
    setConfig(next) {
      gazeConfig = next;
    },
    setEnabled(enabled) {
      gazeEnabled = enabled;
    },
    setCursorCss(pos) {
      gazeCursor = pos;
    },
  };
}
