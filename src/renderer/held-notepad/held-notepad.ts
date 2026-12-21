/** VrmParticipant owning the 3D held Notepad mesh, its clip sequence, fade, and placement. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { Logger } from "../../logger";
import { facingLocalToWorld, worldToFacingLocal } from "../geometry/facing-frame";
import type { ClipLibrary } from "../motion/clip/clip-library";
import type { MotionPlayback } from "../motion/playback/motion-playback";
import { surfaceEase } from "../tool-panels/easing";
import type { VrmParticipant } from "../vrm-participant";
import { createHeldNotepadArt } from "./notepad-art";
import {
  NOTEPAD_FADE_S,
  NOTEPAD_HOLD_CLIP_ID,
  NOTEPAD_JOIN_FADE_MS,
  NOTEPAD_LOWER_CLIP_ID,
  NOTEPAD_RAISE_CLIP_ID,
  NOTEPAD_Y_OFFSET_M,
  NOTEPAD_Z_OFFSET_M,
} from "./presentation";

type NotepadPhase = "idle" | "raising" | "holding" | "lowering";

const AWAITED_CLIP_ID: Record<Exclude<NotepadPhase, "idle">, string> = {
  raising: NOTEPAD_RAISE_CLIP_ID,
  holding: NOTEPAD_HOLD_CLIP_ID,
  lowering: NOTEPAD_LOWER_CLIP_ID,
};

export interface HeldNotepadDeps {
  scene: THREE.Scene;
  motion: Pick<MotionPlayback, "playMotion" | "current" | "onMotionChange">;
  clips: Pick<ClipLibrary, "duration">;
  log: Pick<Logger, "error">;
}

export interface HeldNotepadParticipant extends VrmParticipant {
  set(on: boolean): void;
  isHeld(): boolean;
  dispose(): void;
}

/** Creates the VrmParticipant that plays the Notepad clips and positions the held Notepad mesh. */
export function createHeldNotepad(deps: HeldNotepadDeps): HeldNotepadParticipant {
  const { scene, motion, clips } = deps;
  const art = createHeldNotepadArt();
  scene.add(art.mesh);

  let currentVrm: VRM | null = null;
  let leftHandBone: THREE.Object3D | null = null;
  let rightHandBone: THREE.Object3D | null = null;
  let baseYaw = 0;
  let phase: NotepadPhase = "idle";
  let pendingRaise = false;
  let awaitingReset = false;
  let opacity = 0;
  let fadeFrom = 0;
  let fadeTarget = 0;
  let fadeElapsed = NOTEPAD_FADE_S;
  let fadeDelayS = 0;

  const rootOrigin = new THREE.Vector3();
  const wrL = new THREE.Vector3();
  const wrR = new THREE.Vector3();
  const handsMid = new THREE.Vector3();
  const holdPos = new THREE.Vector3();
  const placeLocal = new THREE.Vector3();
  const yawQuat = new THREE.Quaternion();
  const Y_AXIS = new THREE.Vector3(0, 1, 0);

  function hide(): void {
    opacity = 0;
    fadeFrom = 0;
    fadeTarget = 0;
    fadeElapsed = NOTEPAD_FADE_S;
    fadeDelayS = 0;
    art.material.opacity = 0;
    art.mesh.visible = false;
  }

  function beginFade(to: 0 | 1, delayS: number): void {
    fadeFrom = opacity;
    fadeTarget = to;
    fadeElapsed = 0;
    fadeDelayS = delayS;
  }

  function stepFade(dt: number): void {
    if (fadeDelayS <= 0 && fadeElapsed >= NOTEPAD_FADE_S) return;
    let remaining = dt;
    if (fadeDelayS > 0) {
      const used = Math.min(fadeDelayS, remaining);
      fadeDelayS -= used;
      remaining -= used;
      if (fadeDelayS > 0) return;
    }
    fadeElapsed = Math.min(NOTEPAD_FADE_S, fadeElapsed + remaining);
    opacity = fadeFrom + (fadeTarget - fadeFrom) * surfaceEase(fadeElapsed / NOTEPAD_FADE_S);
    art.material.opacity = opacity;
    art.mesh.visible = opacity > 0;
  }

  function startRaise(): boolean {
    if (!currentVrm || !leftHandBone || !rightHandBone) return false;
    const raiseDuration = clips.duration(NOTEPAD_RAISE_CLIP_ID);
    if (
      raiseDuration === null ||
      clips.duration(NOTEPAD_HOLD_CLIP_ID) === null ||
      clips.duration(NOTEPAD_LOWER_CLIP_ID) === null
    ) {
      return false;
    }
    const current = motion.current();
    if (current !== null && current.kind !== "ambient") return false;

    phase = "raising";
    opacity = 0;
    art.material.opacity = 0;
    art.mesh.visible = false;
    beginFade(1, raiseDuration / 2);
    const claim = motion.playMotion({ id: NOTEPAD_RAISE_CLIP_ID });
    if (!claim?.isActive()) {
      phase = "idle";
      hide();
      return false;
    }
    return true;
  }

  function startHold(): void {
    phase = "holding";
    const claim = motion.playMotion({
      id: NOTEPAD_HOLD_CLIP_ID,
      fade_ms: NOTEPAD_JOIN_FADE_MS,
    });
    if (!claim?.isActive()) {
      phase = "idle";
      hide();
    }
  }

  function startLower(): void {
    phase = "lowering";
    beginFade(0, 0);
    const claim = motion.playMotion({
      id: NOTEPAD_LOWER_CLIP_ID,
      fade_ms: NOTEPAD_JOIN_FADE_MS,
    });
    if (!claim?.isActive()) {
      phase = "idle";
      hide();
    }
  }

  function finishLower(): void {
    const raise = pendingRaise;
    pendingRaise = false;
    phase = "idle";
    hide();
    if (raise) startRaise();
  }

  function drop(): void {
    phase = "idle";
    pendingRaise = false;
    awaitingReset = true;
    hide();
  }

  const stopMotionWatch = motion.onMotionChange((event) => {
    if (event.type !== "ended") return;
    if (event.reason === "replaced") {
      if (phase !== "idle" && event.id === AWAITED_CLIP_ID[phase]) drop();
      return;
    }
    if (phase === "raising" && event.id === NOTEPAD_RAISE_CLIP_ID) {
      startHold();
    } else if (phase === "lowering" && event.id === NOTEPAD_LOWER_CLIP_ID) {
      finishLower();
    }
  });

  return {
    onVrmLoaded(vrm) {
      currentVrm = vrm;
      baseYaw = vrm.scene.rotation.y;
      leftHandBone = vrm.humanoid?.getNormalizedBoneNode("leftHand") ?? null;
      rightHandBone = vrm.humanoid?.getNormalizedBoneNode("rightHand") ?? null;
    },

    onVrmDisposed() {
      currentVrm = null;
      leftHandBone = null;
      rightHandBone = null;
      phase = "idle";
      pendingRaise = false;
      awaitingReset = false;
      hide();
    },

    set(on) {
      if (on) {
        if (phase === "lowering") {
          pendingRaise = true;
          return;
        }
        if (phase === "idle" && !awaitingReset) startRaise();
        return;
      }
      awaitingReset = false;
      pendingRaise = false;
      if (phase === "raising" || phase === "holding") startLower();
    },

    step(ctx) {
      stepFade(ctx.dt);
      if (!currentVrm || !leftHandBone || !rightHandBone) return;
      if (phase === "idle" || opacity <= 0) return;

      currentVrm.scene.updateMatrixWorld(true);
      const facingYaw = currentVrm.scene.rotation.y - baseYaw;
      rootOrigin.copy(currentVrm.scene.position);
      leftHandBone.getWorldPosition(wrL);
      rightHandBone.getWorldPosition(wrR);
      worldToFacingLocal(wrL, rootOrigin, facingYaw, wrL);
      worldToFacingLocal(wrR, rootOrigin, facingYaw, wrR);

      handsMid.copy(wrL).add(wrR).multiplyScalar(0.5);
      holdPos.copy(handsMid);
      holdPos.y += NOTEPAD_Y_OFFSET_M;
      holdPos.z += NOTEPAD_Z_OFFSET_M;
      const blend = phase === "holding" ? 1 : opacity;
      placeLocal.copy(wrR).lerp(holdPos, blend);
      facingLocalToWorld(placeLocal, rootOrigin, facingYaw, art.mesh.position);
      if (facingYaw !== 0) {
        yawQuat.setFromAxisAngle(Y_AXIS, facingYaw);
        art.mesh.quaternion.copy(yawQuat);
      } else {
        art.mesh.quaternion.identity();
      }
    },

    isHeld() {
      return opacity > 0;
    },

    dispose() {
      stopMotionWatch();
      currentVrm = null;
      leftHandBone = null;
      rightHandBone = null;
      phase = "idle";
      hide();
      scene.remove(art.mesh);
      art.dispose();
    },
  };
}
