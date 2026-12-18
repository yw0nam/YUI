/** VrmParticipant owning the 3D held Quit pill mesh, clip playback, beats, and drop handling. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { Logger } from "../../logger";
import { projectToScreen } from "../geometry/probe/perch-geometry";
import type { ClipLibrary } from "../motion/clip/clip-library";
import type { MotionPlayback } from "../motion/playback/motion-playback";
import { clamp01, crossedFrame } from "../tool-panels/easing";
import { CLIP_FPS } from "../tool-panels/presentation";
import type { VrmParticipant } from "../vrm-participant";
import { createHeldPillArt } from "./pill-art";
import {
  CROSSFADE_S,
  HAND_OVER_S,
  type HeldPillEvent,
  type HeldPillPresentation,
  type HeldPillRect,
  PILL_HEIGHT_M,
  PILL_WIDTH_M,
  POCKET_ROLL_RAD,
  POCKET_TILT_RAD,
  POCKET_X_SCALE,
  POCKET_Y_OFFSET_M,
  POCKET_Z_OFFSET_M,
  QUIT_RETURN_CLIP_ID,
  QUIT_RETURN_RELEASE_FRAME,
  QUIT_TAKE_AT_CHEST_FRAME,
  QUIT_TAKE_CLIP_ID,
  QUIT_TAKE_CONTACT_FRAME,
} from "./presentation";

const VISIBLE_EPSILON = 0.001;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const HALF_W = PILL_WIDTH_M / 2;
const HALF_H = PILL_HEIGHT_M / 2;
const PILL_LOCAL_CORNERS: readonly THREE.Vector3[] = [
  new THREE.Vector3(-HALF_W, -HALF_H, 0),
  new THREE.Vector3(HALF_W, -HALF_H, 0),
  new THREE.Vector3(HALF_W, HALF_H, 0),
  new THREE.Vector3(-HALF_W, HALF_H, 0),
];

export interface HeldPillDeps {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  motion: Pick<
    MotionPlayback,
    "playMotion" | "finishMotion" | "current" | "currentTime" | "onMotionChange"
  >;
  clips: Pick<ClipLibrary, "duration">;
  mountWidth(): number;
  mountHeight(): number;
  log: Pick<Logger, "error">;
}

export interface HeldPillParticipant extends VrmParticipant {
  set(presentation: HeldPillPresentation | null): boolean;
  on(listener: (event: HeldPillEvent) => void): () => void;
  dispose(): void;
}

function quintic(u: number): number {
  const c = clamp01(u);
  return c * c * c * (10 - 15 * c + 6 * c * c);
}

/** Creates the VrmParticipant that plays quit_take / quit_return and positions the held pill mesh. */
export function createHeldPill(deps: HeldPillDeps): HeldPillParticipant {
  const { scene, camera, motion, clips, mountWidth, mountHeight, log } = deps;
  const art = createHeldPillArt();
  scene.add(art.mesh);

  const listeners = new Set<(event: HeldPillEvent) => void>();
  let currentVrm: VRM | null = null;
  let leftHandBone: THREE.Object3D | null = null;
  let rightHandBone: THREE.Object3D | null = null;
  let baseYaw = 0;
  let presentation: HeldPillPresentation | null = null;
  let takeFrames = 90;
  let returnFrames = 84;
  let prevFrame = 0;
  let contactFired = false;
  let atChestFired = false;
  let releaseFired = false;
  let returnBlendS = 0;
  let switching = false;

  const rootOrigin = new THREE.Vector3();
  const wrL = new THREE.Vector3();
  const wrR = new THREE.Vector3();
  const handsMid = new THREE.Vector3();
  const hugPocketPos = new THREE.Vector3();
  const contactLocalPos = new THREE.Vector3();
  const contactLocalQuat = new THREE.Quaternion();
  const lastLocalPos = new THREE.Vector3();
  const lastLocalQuat = new THREE.Quaternion();
  const blendFromLocalPos = new THREE.Vector3();
  const blendFromLocalQuat = new THREE.Quaternion();
  const targetLocalPos = new THREE.Vector3();
  const targetLocalQuat = new THREE.Quaternion();
  const blendedLocalPos = new THREE.Vector3();
  const blendedLocalQuat = new THREE.Quaternion();
  const releaseLocalTargetPos = new THREE.Vector3();
  const releaseWorldPos = new THREE.Vector3();
  const releaseWorldQuat = new THREE.Quaternion();
  const yawQuat = new THREE.Quaternion();
  const scratchEuler = new THREE.Euler(0, 0, 0, "XYZ");
  const cornerWorld = new THREE.Vector3();

  function emit(event: HeldPillEvent): void {
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch (err) {
        log.error("held_pill_listener_error", { error: String(err) });
      }
    }
  }

  function hideAndReset(): void {
    presentation = null;
    prevFrame = 0;
    contactFired = false;
    atChestFired = false;
    releaseFired = false;
    returnBlendS = 0;
    art.material.opacity = 0;
    art.mesh.visible = false;
  }

  function finishCurrentQuitClip(): void {
    const currentId = motion.current()?.id;
    if (currentId === QUIT_TAKE_CLIP_ID || currentId === QUIT_RETURN_CLIP_ID) {
      motion.finishMotion(currentId);
    }
  }

  function worldToFacingLocal(world: THREE.Vector3, facingYaw: number, out: THREE.Vector3): void {
    out.copy(world).sub(rootOrigin);
    if (facingYaw !== 0) out.applyAxisAngle(Y_AXIS, -facingYaw);
  }

  function applyFacingPose(
    localPos: THREE.Vector3,
    localQuat: THREE.Quaternion,
    facingYaw: number,
  ): void {
    lastLocalPos.copy(localPos);
    lastLocalQuat.copy(localQuat);
    art.mesh.position.copy(localPos);
    if (facingYaw !== 0) art.mesh.position.applyAxisAngle(Y_AXIS, facingYaw);
    art.mesh.position.add(rootOrigin);
    if (facingYaw !== 0) {
      yawQuat.setFromAxisAngle(Y_AXIS, facingYaw);
      art.mesh.quaternion.copy(yawQuat).multiply(localQuat);
    } else {
      art.mesh.quaternion.copy(localQuat);
    }
  }

  function projectPillRect(): HeldPillRect | null {
    const w = mountWidth();
    const h = mountHeight();
    art.mesh.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const corner of PILL_LOCAL_CORNERS) {
      cornerWorld.copy(corner).applyMatrix4(art.mesh.matrixWorld);
      const pt = projectToScreen(cornerWorld, camera, w, h);
      if (!pt) return null;
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  function emitBeatOrDrop(beat: "contact" | "at_chest" | "release"): boolean {
    const rect = projectPillRect();
    if (rect === null) {
      hideAndReset();
      finishCurrentQuitClip();
      emit({ beat: "dropped", rect: null });
      return false;
    }
    emit({ beat, rect });
    return true;
  }

  const stopMotionWatch = motion.onMotionChange((event) => {
    if (switching || presentation === null) return;
    if (event.type !== "ended") return;
    const expectedId = presentation.phase === "take" ? QUIT_TAKE_CLIP_ID : QUIT_RETURN_CLIP_ID;
    if (event.id !== expectedId) return;
    if (presentation.phase === "return" && event.reason === "finished") {
      hideAndReset();
      emit({ beat: "done", rect: null });
      return;
    }
    hideAndReset();
    emit({ beat: "dropped", rect: null });
  });

  function stepTake(
    frame: number,
    forearmsFrontZ: number,
    hugRoll: number,
    facingYaw: number,
    heldLabel: string,
  ): void {
    const crossedContact =
      !contactFired && crossedFrame(prevFrame, frame, QUIT_TAKE_CONTACT_FRAME, takeFrames);
    if (!contactFired && !crossedContact) {
      art.material.opacity = 0;
      art.mesh.visible = false;
      prevFrame = frame;
      return;
    }

    if (crossedContact) {
      contactFired = true;
      contactLocalPos.set(
        handsMid.x,
        handsMid.y,
        Math.min(forearmsFrontZ + POCKET_Z_OFFSET_M, handsMid.z),
      );
      contactLocalQuat.identity();
      applyFacingPose(contactLocalPos, contactLocalQuat, facingYaw);
      if (!emitBeatOrDrop("contact")) return;
      if (presentation?.phase !== "take") return;
    }

    const contactAgeS = Math.max(0, (frame - QUIT_TAKE_CONTACT_FRAME) / CLIP_FPS);
    const crossedAtChest =
      !atChestFired && crossedFrame(prevFrame, frame, QUIT_TAKE_AT_CHEST_FRAME, takeFrames);

    if (atChestFired || crossedAtChest || frame >= QUIT_TAKE_AT_CHEST_FRAME) {
      targetLocalQuat.setFromEuler(scratchEuler.set(POCKET_TILT_RAD, 0, hugRoll, "XYZ"));
      applyFacingPose(hugPocketPos, targetLocalQuat, facingYaw);
      art.material.opacity = 1;
      art.mesh.visible = true;
      prevFrame = frame;
      if (crossedAtChest) {
        atChestFired = true;
        art.setLabel(heldLabel);
        emitBeatOrDrop("at_chest");
      }
      return;
    }

    if (contactAgeS < HAND_OVER_S) {
      applyFacingPose(contactLocalPos, contactLocalQuat, facingYaw);
      const fadeStart = HAND_OVER_S - CROSSFADE_S;
      const opacity =
        contactAgeS <= fadeStart ? 0 : clamp01((contactAgeS - fadeStart) / CROSSFADE_S);
      art.material.opacity = opacity;
      art.mesh.visible = opacity > VISIBLE_EPSILON;
      prevFrame = frame;
      return;
    }

    const u = quintic(
      (frame - QUIT_TAKE_CONTACT_FRAME) / (QUIT_TAKE_AT_CHEST_FRAME - QUIT_TAKE_CONTACT_FRAME),
    );
    targetLocalPos.copy(handsMid).lerp(hugPocketPos, u);
    targetLocalPos.z = Math.min(forearmsFrontZ + POCKET_Z_OFFSET_M, targetLocalPos.z);
    targetLocalQuat.setFromEuler(scratchEuler.set(POCKET_TILT_RAD * u, 0, hugRoll * u, "XYZ"));
    const handOverBlend = quintic((contactAgeS - HAND_OVER_S) / HAND_OVER_S);
    blendedLocalPos.copy(contactLocalPos).lerp(targetLocalPos, handOverBlend);
    blendedLocalQuat.copy(contactLocalQuat).slerp(targetLocalQuat, handOverBlend);
    applyFacingPose(blendedLocalPos, blendedLocalQuat, facingYaw);
    art.material.opacity = 1;
    art.mesh.visible = true;
    prevFrame = frame;
  }

  function stepReturn(dt: number, frame: number, hugRoll: number, facingYaw: number): void {
    returnBlendS += dt;
    const phaseBlend = quintic(returnBlendS / HAND_OVER_S);
    const crossedRelease =
      !releaseFired && crossedFrame(prevFrame, frame, QUIT_RETURN_RELEASE_FRAME, returnFrames);

    if (crossedRelease) {
      releaseFired = true;
      releaseLocalTargetPos.copy(handsMid);
      targetLocalQuat.identity();
      blendedLocalPos.copy(blendFromLocalPos).lerp(releaseLocalTargetPos, phaseBlend);
      blendedLocalQuat.copy(blendFromLocalQuat).slerp(targetLocalQuat, phaseBlend);
      applyFacingPose(blendedLocalPos, blendedLocalQuat, facingYaw);
      releaseWorldPos.copy(art.mesh.position);
      releaseWorldQuat.copy(art.mesh.quaternion);
      art.material.opacity = 1;
      art.mesh.visible = true;
      if (!emitBeatOrDrop("release")) return;
      if (presentation?.phase !== "return") return;
    }

    if (releaseFired) {
      if (phaseBlend < 1) {
        targetLocalQuat.identity();
        blendedLocalPos.copy(blendFromLocalPos).lerp(releaseLocalTargetPos, phaseBlend);
        blendedLocalQuat.copy(blendFromLocalQuat).slerp(targetLocalQuat, phaseBlend);
        applyFacingPose(blendedLocalPos, blendedLocalQuat, facingYaw);
        releaseWorldPos.copy(art.mesh.position);
        releaseWorldQuat.copy(art.mesh.quaternion);
      } else {
        art.mesh.position.copy(releaseWorldPos);
        art.mesh.quaternion.copy(releaseWorldQuat);
      }
      const releaseAgeS = Math.max(0, (frame - QUIT_RETURN_RELEASE_FRAME) / CLIP_FPS);
      const opacity = clamp01(1 - releaseAgeS / CROSSFADE_S);
      art.material.opacity = opacity;
      art.mesh.visible = opacity > VISIBLE_EPSILON;
      prevFrame = frame;
      return;
    }

    const u = quintic(frame / QUIT_RETURN_RELEASE_FRAME);
    targetLocalPos.copy(hugPocketPos).lerp(handsMid, u);
    targetLocalQuat.setFromEuler(
      scratchEuler.set(POCKET_TILT_RAD * (1 - u), 0, hugRoll * (1 - u), "XYZ"),
    );
    blendedLocalPos.copy(blendFromLocalPos).lerp(targetLocalPos, phaseBlend);
    blendedLocalQuat.copy(blendFromLocalQuat).slerp(targetLocalQuat, phaseBlend);
    applyFacingPose(blendedLocalPos, blendedLocalQuat, facingYaw);
    art.material.opacity = 1;
    art.mesh.visible = true;
    prevFrame = frame;
  }

  return {
    onVrmLoaded(vrm) {
      currentVrm = vrm;
      baseYaw = vrm.scene.rotation.y;
      leftHandBone = vrm.humanoid?.getNormalizedBoneNode("leftHand") ?? null;
      rightHandBone = vrm.humanoid?.getNormalizedBoneNode("rightHand") ?? null;
    },

    onVrmDisposed() {
      const wasActive = presentation !== null;
      currentVrm = null;
      leftHandBone = null;
      rightHandBone = null;
      hideAndReset();
      if (wasActive) emit({ beat: "dropped", rect: null });
    },

    set(next) {
      if (next === null) {
        hideAndReset();
        finishCurrentQuitClip();
        return true;
      }

      if (next.phase === "take") {
        if (presentation !== null && !(presentation.phase === "return" && releaseFired)) {
          return false;
        }
        if (!currentVrm || !leftHandBone || !rightHandBone) return false;
        const takeDuration = clips.duration(QUIT_TAKE_CLIP_ID);
        const returnDuration = clips.duration(QUIT_RETURN_CLIP_ID);
        if (takeDuration === null || returnDuration === null) return false;
        switching = true;
        let claim: ReturnType<MotionPlayback["playMotion"]> = null;
        try {
          claim = motion.playMotion({ id: QUIT_TAKE_CLIP_ID, keep: true, mirror: next.mirror });
        } finally {
          switching = false;
        }
        if (!claim?.isActive()) {
          hideAndReset();
          return false;
        }
        hideAndReset();
        presentation = { ...next };
        takeFrames = Math.max(1, takeDuration * CLIP_FPS);
        returnFrames = Math.max(1, returnDuration * CLIP_FPS);
        art.setLabel(next.label);
        return true;
      }

      if (!currentVrm || presentation?.phase !== "take" || !contactFired) return false;
      const mirror = presentation.mirror;
      switching = true;
      let claim: ReturnType<MotionPlayback["playMotion"]> = null;
      try {
        claim = motion.playMotion({ id: QUIT_RETURN_CLIP_ID, mirror });
      } finally {
        switching = false;
      }
      if (!claim?.isActive()) {
        if (motion.current()?.id !== QUIT_TAKE_CLIP_ID) {
          hideAndReset();
          emit({ beat: "dropped", rect: null });
        }
        return false;
      }
      blendFromLocalPos.copy(lastLocalPos);
      blendFromLocalQuat.copy(lastLocalQuat);
      presentation = { ...next, mirror };
      prevFrame = 0;
      releaseFired = false;
      returnBlendS = 0;
      art.setLabel(next.label);
      return true;
    },

    on(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    step(ctx) {
      if (!currentVrm || !presentation || !leftHandBone || !rightHandBone) return;
      const expectedId = presentation.phase === "take" ? QUIT_TAKE_CLIP_ID : QUIT_RETURN_CLIP_ID;
      if (motion.current()?.id !== expectedId) return;
      const timeS = motion.currentTime();
      if (timeS === null) return;

      currentVrm.scene.updateMatrixWorld(true);
      const facingYaw = currentVrm.scene.rotation.y - baseYaw;
      rootOrigin.copy(currentVrm.scene.position);
      leftHandBone.getWorldPosition(wrL);
      rightHandBone.getWorldPosition(wrR);
      worldToFacingLocal(wrL, facingYaw, wrL);
      worldToFacingLocal(wrR, facingYaw, wrR);

      handsMid.copy(wrL).add(wrR).multiplyScalar(0.5);
      const forearmsFrontZ = Math.min(wrL.z, wrR.z);
      hugPocketPos.set(
        (wrL.x + wrR.x) * POCKET_X_SCALE,
        Math.max(wrL.y, wrR.y) + POCKET_Y_OFFSET_M,
        forearmsFrontZ + POCKET_Z_OFFSET_M,
      );
      const hugRoll = (presentation.mirror ? -1 : 1) * POCKET_ROLL_RAD;
      const frame = timeS * CLIP_FPS;

      if (presentation.phase === "take") {
        stepTake(frame, forearmsFrontZ, hugRoll, facingYaw, presentation.heldLabel);
      } else {
        stepReturn(ctx.dt, frame, hugRoll, facingYaw);
      }
    },

    isConverging() {
      if (!presentation) return false;
      return presentation.phase === "return" || !atChestFired;
    },

    dispose() {
      stopMotionWatch();
      listeners.clear();
      currentVrm = null;
      leftHandBone = null;
      rightHandBone = null;
      hideAndReset();
      scene.remove(art.mesh);
      art.dispose();
    },
  };
}
