/**
 * Cursor-gaze head/eye tracking and the gaze arbitrator — the stateful three.js apply
 * layer over the pure ./gaze-tracker and ./attention math.
 *
 * Maps the cursor's screen offset from the head directly to a yaw/pitch residual
 * (VTube-Studio style) rather than unprojecting into a 3D target — a screen-space
 * offset reads as a far smaller angle once actually unprojected through a camera.
 *
 * Owns the damped gaze state, the held attention phases and their reducer state, cached
 * head/neck bones, the claimed lookAt, and the per-frame scratch vectors. step() picks the
 * gaze source (panel target, then attention, then aversion, then cursor), adds its head/neck turn on top
 * of what the motion wrote through the renderer's bone offsets, and sets the eye yaw/pitch
 * each frame; nothing else reads gaze state except the frame gate, which reads isConverging().
 */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { AttentionKnobs, GazeKnobs } from "../../../config/validators/avatar/types";
import type { BoneOffsets } from "../../motion/bone-offsets/bone-offsets";
import {
  type AttentionPhase,
  type AttentionPose,
  type AttentionState,
  advanceAttention,
  REST_ATTENTION,
} from "./attention";
import { downPitchSign } from "./bone-pitch";
import { advanceGaze, clampDeg, type GazeState, NEUTRAL_GAZE, splitHeadNeck } from "./gaze-tracker";
import { advanceSaccade, REST_SACCADE, type SaccadeState } from "./saccade";

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/** Ceiling on the (yaw, pitch) residual vector magnitude — below disengageDeg on purpose. */
const MAX_RESIDUAL_DEG = 40;
/** Head yaw cap for a world-space target; the eyes carry the remainder up to eyeMaxDeg. */
const WORLD_TARGET_MAX_HEAD_YAW_DEG = 25;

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
  /** Conversation attention tunables; live path is setAttentionConfig. null until the config arrives. */
  attention: AttentionKnobs | null;
  log: GazeLog;
  /** Adds a bone turn on top of what the motion wrote for this frame. */
  addRotation: BoneOffsets["add"];
  /** Mount element width (CSS px) — head screen-projection + residual normalization. */
  mountWidth(): number;
  /** Mount element height (CSS px) — head screen-projection. */
  mountHeight(): number;
  /** Random source for saccade target draws; defaults to Math.random. */
  rng?: () => number;
  /** Called inside a step when the shaped gaze target jumps by at least shiftDeg. */
  onGazeShift?: () => void;
  /** Called once for each listening nod signal. */
  onAttentionNod?: () => void;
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
  /** Enable/disable the ambient eye saccades. */
  setSaccadesEnabled(enabled: boolean): void;
  /** Latest window-local CSS px cursor position; null = unavailable (eases back to neutral). */
  setCursorCss(pos: { x: number; y: number } | null): void;
  /** World-space target point (panel centre); wins over the cursor and works when Follow cursor is off. */
  setWorldTarget(point: THREE.Vector3 | null): void;
  /** Turn her gaze this far from the front (yaw positive to screen right, pitch positive up); null eases it back. */
  setAversion(turn: { yawDeg: number; pitchDeg: number } | null): void;
  /** Hold or release a conversation phase; the gaze arbitrator resolves their priority. */
  setAttentionPhase(phase: AttentionPhase, held: boolean): void;
  /** Replace the conversation attention tunables; null disables attention. */
  setAttentionConfig(knobs: AttentionKnobs | null): void;
  /** Stop attention aversions, roll and nods under reduced motion. */
  setReducedMotion(reduced: boolean): void;
  /** True while a conversation phase is effective, or its speaking linger is still running. */
  isAttentionActive(): boolean;
}

export function createCursorGaze(deps: CursorGazeDeps): CursorGaze {
  const { camera, getVrm, log, addRotation, mountWidth, mountHeight } = deps;
  const rng = deps.rng ?? Math.random;
  const onGazeShift = deps.onGazeShift;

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
  // Ambient eye saccades: off until Tier 1 switches them on; the state carries the held offset.
  let saccadesEnabled = false;
  let saccadeState: SaccadeState = { ...REST_SACCADE };
  // True when the previous step was live, so lookAt gets one last write at the gaze value.
  let gazeWasLive = false;
  // Shaped gaze target of the previous step, for the gaze-shift jump signal.
  let gazeShiftFrom: { yaw: number; pitch: number } | null = null;
  // Cached head/neck bones for the per-frame nudge (refreshed on load; no per-frame lookup).
  let gazeHeadBone: THREE.Object3D | null = null;
  let gazeNeckBone: THREE.Object3D | null = null;
  // The bone pitch sign follows the model's native facing (VRM 0.x faces -Z).
  let bonePitchSign = -1;
  // True once the loaded VRM's lookAt has been claimed (autoUpdate off) for eye control.
  let gazeLookAtReady = false;
  // Latest window-local CSS px cursor position; null = unavailable.
  let gazeCursor: { x: number; y: number } | null = null;
  // Optional world-space gaze target (tool panel centre); wins over the cursor and Follow cursor off.
  let hasWorldTarget = false;
  const worldTarget = new THREE.Vector3();
  // The turn away from the front she was asked for; loses to a panel target and to attention.
  let aversion: { yawDeg: number; pitchDeg: number } | null = null;
  // Conversation attention: held phases, tunables, reduced motion and the reducer state.
  let attentionConfig: AttentionKnobs | null = deps.attention;
  const onAttentionNod = deps.onAttentionNod;
  const attentionHeld = new Set<AttentionPhase>();
  let attentionState: AttentionState = REST_ATTENTION;
  let attentionActive = false;
  let reducedMotion = false;
  const NO_ATTENTION_POSE: AttentionPose = {
    active: false,
    avertYawDeg: 0,
    avertPitchDeg: 0,
    headRollDeg: 0,
    nod: false,
    rolling: false,
  };
  // Scratch reused every frame for the head's world→screen projection, rest-frame math, and bone-nudge apply.
  const gazeHeadPos = new THREE.Vector3();
  const sceneWorldQ = new THREE.Quaternion();
  const restFwdW = new THREE.Vector3();
  const restUpW = new THREE.Vector3();
  const restRightW = new THREE.Vector3();
  const toTargetW = new THREE.Vector3();
  const gazeDeltaEuler = new THREE.Euler(0, 0, 0, "YXZ");
  const gazeDeltaQuat = new THREE.Quaternion();

  /** Residual yaw/pitch in the head's rest frame toward a world-space point. */
  function worldTargetResidual(
    vrm: VRM,
    point: THREE.Vector3,
  ): { residualYawDeg: number; residualPitchDeg: number } {
    const head = gazeHeadBone as THREE.Object3D;
    vrm.scene.updateMatrixWorld(true);
    head.getWorldPosition(gazeHeadPos);
    vrm.scene.getWorldQuaternion(sceneWorldQ);
    // Convert the world point into the head's rest frame (native forward flipped on VRM 0.x).
    restFwdW.set(0, 0, -bonePitchSign).applyQuaternion(sceneWorldQ).normalize();
    restUpW.set(0, 1, 0).applyQuaternion(sceneWorldQ).normalize();
    restRightW.crossVectors(restUpW, restFwdW).normalize();
    toTargetW.copy(point).sub(gazeHeadPos);
    const rx = toTargetW.dot(restRightW);
    const ry = toTargetW.dot(restUpW);
    const rz = toTargetW.dot(restFwdW);
    const residualYawDeg = Math.atan2(rx, rz) * RAD2DEG;
    const residualPitchDeg = Math.atan2(ry, Math.hypot(rx, rz)) * RAD2DEG;
    return { residualYawDeg, residualPitchDeg };
  }

  /**
   * One frame of cursor-gaze tracking — called after mixer.update, before vrm.update,
   * so the head/neck nudge rides on the posed skeleton into the humanoid/spring apply
   * and the eyes (driven via lookAt inside vrm.update) compose on the nudged head.
   *
   * Projects the head bone through the camera to its screen position, then maps the
   * cursor's screen offset from it directly to a yaw/pitch residual (see cursorToResidual),
   * damps toward the shaped targets, then adds the head/neck turn through addRotation and
   * sets the eye yaw/pitch plus the ambient saccade offset. Additive over whatever motion is
   * playing. Head and neck are written only while the gaze is active; lookAt is written while the
   * gaze or a saccade offset is live, and once more on the step after.
   */
  function step(dt: number): void {
    const currentVrm = getVrm();
    if (!currentVrm || !gazeConfig) {
      gazeConverging = false;
      attentionActive = false;
      return;
    }
    let pose: AttentionPose = NO_ATTENTION_POSE;
    if (attentionConfig) {
      const attention = advanceAttention(
        attentionState,
        { held: attentionHeld, dt, reducedMotion },
        attentionConfig,
        rng,
      );
      attentionState = attention.state;
      pose = attention.pose;
      if (pose.nod) onAttentionNod?.();
    }
    attentionActive = pose.active;

    let residualYawDeg = 0;
    let residualPitchDeg = 0;
    let eccentricityDeg = 0;
    const usePanel = hasWorldTarget && gazeHeadBone !== null;
    const useAttention = !usePanel && pose.active && gazeHeadBone !== null;
    const turn = !usePanel && !useAttention && gazeHeadBone !== null ? aversion : null;
    const useCursor =
      !usePanel &&
      !useAttention &&
      turn === null &&
      gazeEnabled &&
      gazeHeadBone !== null &&
      gazeCursor !== null;
    const trackable = usePanel || useAttention || turn !== null || useCursor;
    let activeConfig = gazeConfig;
    if (usePanel || useAttention) {
      try {
        const base = worldTargetResidual(currentVrm, usePanel ? worldTarget : camera.position);
        residualYawDeg = base.residualYawDeg + (usePanel ? 0 : pose.avertYawDeg);
        residualPitchDeg = base.residualPitchDeg + (usePanel ? 0 : pose.avertPitchDeg);
        eccentricityDeg = Math.min(Math.hypot(residualYawDeg, residualPitchDeg), MAX_RESIDUAL_DEG);
        activeConfig = {
          ...gazeConfig,
          maxHeadYaw: Math.min(gazeConfig.maxHeadYaw, WORLD_TARGET_MAX_HEAD_YAW_DEG),
        };
      } catch (err) {
        log.error("step_gaze_read", { error: String(err) });
      }
    } else if (turn !== null) {
      residualYawDeg = turn.yawDeg;
      residualPitchDeg = turn.pitchDeg;
      eccentricityDeg = Math.min(Math.hypot(turn.yawDeg, turn.pitchDeg), MAX_RESIDUAL_DEG);
    } else if (useCursor) {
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
      activeConfig,
      dt,
    );
    gazeState = adv.state;
    gazeConverging = adv.converging || pose.rolling;

    const shapedYaw = adv.target.headYaw + adv.target.eyeYaw;
    const shapedPitch = adv.target.headPitch + adv.target.eyePitch;
    if (
      gazeShiftFrom !== null &&
      Math.hypot(shapedYaw - gazeShiftFrom.yaw, shapedPitch - gazeShiftFrom.pitch) >=
        gazeConfig.shiftDeg
    ) {
      onGazeShift?.();
    }
    gazeShiftFrom = { yaw: shapedYaw, pitch: shapedPitch };

    const amplitude = !saccadesEnabled
      ? { yawDeg: 0, pitchDeg: 0 }
      : useAttention || adv.active
        ? { yawDeg: gazeConfig.saccadeTrackedDeg, pitchDeg: gazeConfig.saccadeTrackedDeg }
        : { yawDeg: gazeConfig.saccadeYawDeg, pitchDeg: gazeConfig.saccadePitchDeg };
    saccadeState = advanceSaccade(saccadeState, dt, gazeConfig, amplitude, rng);

    if (pose.headRollDeg !== 0 && gazeHeadBone) {
      // Facing sign turns the same roll to the same screen side on VRM 0.x and 1.0.
      gazeDeltaEuler.set(0, 0, -bonePitchSign * pose.headRollDeg * DEG2RAD, "YXZ");
      addRotation(gazeHeadBone, gazeDeltaQuat.setFromEuler(gazeDeltaEuler));
    }

    const live = adv.active || saccadeState.yaw !== 0 || saccadeState.pitch !== 0;
    const writeLookAt = live || gazeWasLive;
    gazeWasLive = live;
    if (!writeLookAt) return; // settled at neutral — leave the motion/eyes untouched.

    try {
      if (adv.active) {
        const hasNeck = gazeNeckBone !== null;
        const yawSplit = splitHeadNeck(gazeState.headYaw, gazeConfig.headNeckSplit, hasNeck);
        const pitchSplit = splitHeadNeck(gazeState.headPitch, gazeConfig.headNeckSplit, hasNeck);
        if (gazeNeckBone) {
          gazeDeltaEuler.set(
            bonePitchSign * pitchSplit.neck * DEG2RAD,
            yawSplit.neck * DEG2RAD,
            0,
            "YXZ",
          );
          addRotation(gazeNeckBone, gazeDeltaQuat.setFromEuler(gazeDeltaEuler));
        }
        if (gazeHeadBone) {
          gazeDeltaEuler.set(
            bonePitchSign * pitchSplit.head * DEG2RAD,
            yawSplit.head * DEG2RAD,
            0,
            "YXZ",
          );
          addRotation(gazeHeadBone, gazeDeltaQuat.setFromEuler(gazeDeltaEuler));
        }
      }
      // Eyes — applied inside vrm.update (after the head nudge is copied to raw bones).
      if (gazeLookAtReady && currentVrm.lookAt) {
        currentVrm.lookAt.yaw = clampDeg(gazeState.eyeYaw + saccadeState.yaw, gazeConfig.eyeMaxDeg);
        const pitch = clampDeg(gazeState.eyePitch + saccadeState.pitch, gazeConfig.eyeMaxDeg);
        // This module's pitch is positive up; three-vrm's lookAt pitch is positive down.
        currentVrm.lookAt.pitch = pitch === 0 ? 0 : -pitch;
      }
    } catch (err) {
      log.error("step_gaze_apply", { error: String(err) });
    }
  }

  function onVrmLoaded(vrm: VRM): void {
    // Cache head/neck for the per-frame gaze nudge; claim lookAt for eye control.
    gazeHeadBone = vrm.humanoid?.getNormalizedBoneNode("head") ?? null;
    gazeNeckBone = vrm.humanoid?.getNormalizedBoneNode("neck") ?? null;
    bonePitchSign = -downPitchSign(vrm);
    gazeState = { ...NEUTRAL_GAZE };
    saccadeState = { ...REST_SACCADE };
    gazeConverging = false;
    gazeWasLive = false;
    gazeShiftFrom = null;
    attentionState = { ...attentionState, headRollDeg: 0 };
    gazeLookAtReady = vrm.lookAt != null;
    if (vrm.lookAt) vrm.lookAt.autoUpdate = false; // we drive yaw/pitch ourselves each frame.
  }

  function onVrmDisposed(): void {
    // Drop gaze bone refs + reset damped state so nothing carries to the next VRM.
    gazeHeadBone = null;
    gazeNeckBone = null;
    bonePitchSign = -1;
    gazeLookAtReady = false;
    hasWorldTarget = false;
    aversion = null;
    gazeState = { ...NEUTRAL_GAZE };
    saccadeState = { ...REST_SACCADE };
    gazeConverging = false;
    gazeWasLive = false;
    gazeShiftFrom = null;
    attentionState = { ...attentionState, headRollDeg: 0 };
    attentionActive = false;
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
    setSaccadesEnabled(enabled) {
      saccadesEnabled = enabled;
    },
    setCursorCss(pos) {
      gazeCursor = pos;
    },
    setWorldTarget(point) {
      if (point === null) {
        hasWorldTarget = false;
        return;
      }
      worldTarget.copy(point);
      hasWorldTarget = true;
    },
    setAversion(turn) {
      aversion = turn;
    },
    setAttentionPhase(phase, held) {
      if (held) attentionHeld.add(phase);
      else attentionHeld.delete(phase);
    },
    setAttentionConfig(next) {
      attentionConfig = next;
    },
    setReducedMotion(reduced) {
      reducedMotion = reduced;
    },
    isAttentionActive() {
      return attentionActive;
    },
  };
}
