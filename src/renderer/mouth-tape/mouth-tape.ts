/** The Mouth tape: an X of tape on her head bone, shown while one of her lines is on the bubble. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { surfaceEase } from "../tool-panels/easing";
import { PANEL_RENDER_ORDER } from "../tool-panels/panel-art";
import { TOOL_PANELS_LAYER } from "../tool-panels/presentation";
import type { VrmParticipant } from "../vrm-participant";
import { findEyeSpan, findMouth } from "./find-mouth";
import {
  TAPE_EYE_SPAN_RATIO,
  TAPE_FADE_S,
  TAPE_GAP_M,
  TAPE_MAX_M,
  TAPE_MIN_M,
  TAPE_WIDTH_RATIO,
} from "./presentation";
import { createTapeCanvas } from "./tape-art";

export interface MouthTape extends VrmParticipant {
  onVrmLoaded(vrm: VRM): void;
  onVrmDisposed(): void;
  /** Shows or hides the tape; the wanted state carries across VRM loads. */
  set(on: boolean): void;
  /** Whether the Mouth tape is on her mouth: asked for, and the loaded VRM gave a mouth. */
  isOn(): boolean;
  isConverging(): boolean;
  dispose(): void;
}

/** Creates the Mouth tape participant for one renderer. */
export function createMouthTape(): MouthTape {
  const canvas = createTapeCanvas();
  let mesh: THREE.Mesh | null = null;
  let material: THREE.MeshBasicMaterial | null = null;
  let texture: THREE.CanvasTexture | null = null;
  let wanted = false;
  let opacity = 0;
  let fadeFrom = 0;
  let fadeTarget = 0;
  let fadeElapsed = TAPE_FADE_S;

  function removeMesh(): void {
    if (!mesh) return;
    mesh.removeFromParent();
    mesh.geometry.dispose();
    material?.dispose();
    texture?.dispose();
    mesh = null;
    material = null;
    texture = null;
  }

  function resetFade(): void {
    opacity = 0;
    fadeFrom = 0;
    fadeTarget = 0;
    fadeElapsed = TAPE_FADE_S;
  }

  function startFade(target: 0 | 1): void {
    fadeFrom = opacity;
    fadeTarget = target;
    fadeElapsed = fadeFrom === target ? TAPE_FADE_S : 0;
  }

  function onVrmLoaded(vrm: VRM): void {
    removeMesh();
    resetFade();
    vrm.scene.updateMatrixWorld(true);
    const mouth = findMouth(vrm);
    if (!mouth) return;
    const headBone = vrm.humanoid?.getRawBoneNode("head") ?? null;
    if (!headBone) return;

    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    mesh.layers.set(TOOL_PANELS_LAYER);
    // Draws above her face's transparent materials and under a Reaction mark.
    mesh.renderOrder = PANEL_RENDER_ORDER;
    mesh.visible = false;

    const eyeSpan = findEyeSpan(vrm);
    const longest =
      eyeSpan === null ? TAPE_MAX_M : Math.min(TAPE_MAX_M, eyeSpan * TAPE_EYE_SPAN_RATIO);
    const side = THREE.MathUtils.clamp(mouth.width * TAPE_WIDTH_RATIO, TAPE_MIN_M, longest);
    mesh.scale.set(side, side, 1);

    mesh.position.set(mouth.center.x, mouth.center.y, mouth.frontZ + TAPE_GAP_M);
    headBone.worldToLocal(mesh.position);
    headBone.getWorldQuaternion(mesh.quaternion).invert();
    headBone.add(mesh);
    if (wanted) startFade(1);
  }

  function onVrmDisposed(): void {
    removeMesh();
    resetFade();
  }

  return {
    onVrmLoaded,

    onVrmDisposed,

    set(on) {
      if (wanted === on) return;
      wanted = on;
      if (mesh) startFade(on ? 1 : 0);
    },

    step(ctx) {
      if (!mesh || !material) return;
      if (fadeElapsed >= TAPE_FADE_S) return;
      fadeElapsed = Math.min(TAPE_FADE_S, fadeElapsed + ctx.dt);
      opacity = fadeFrom + (fadeTarget - fadeFrom) * surfaceEase(fadeElapsed / TAPE_FADE_S);
      material.opacity = opacity;
      mesh.visible = opacity > 0;
    },

    isOn() {
      return wanted && mesh !== null;
    },

    isConverging() {
      return mesh !== null && fadeElapsed < TAPE_FADE_S;
    },

    dispose() {
      onVrmDisposed();
    },
  };
}
