/** The Mouth tape: an X of tape on her head bone, shown while one of her lines is on the bubble. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { surfaceEase } from "../tool-panels/easing";
import { TOOL_PANELS_LAYER } from "../tool-panels/presentation";
import { findMouth } from "./find-mouth";
import { TAPE_FADE_S, TAPE_GAP_M, TAPE_MAX_M, TAPE_MIN_M, TAPE_WIDTH_RATIO } from "./presentation";
import { createTapeCanvas } from "./tape-art";

export interface MouthTapeDeps {
  document: Pick<Document, "createElement">;
}

export interface MouthTape {
  onVrmLoaded(vrm: VRM): void;
  onVrmDisposed(): void;
  /** Shows or hides the tape; no-op while the loaded VRM gave no mouth. */
  set(on: boolean): void;
  step(dt: number): void;
  isConverging(): boolean;
  dispose(): void;
}

/** Creates the Mouth tape participant for one renderer. */
export function createMouthTape(deps: MouthTapeDeps): MouthTape {
  const canvas = createTapeCanvas(deps.document);
  let mesh: THREE.Mesh | null = null;
  let material: THREE.MeshBasicMaterial | null = null;
  let texture: THREE.CanvasTexture | null = null;
  let shown = false;
  let fadeProgress = 0;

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

  function onVrmLoaded(vrm: VRM): void {
    removeMesh();
    shown = false;
    fadeProgress = 0;
    vrm.scene.updateMatrixWorld(true);
    const mouth = findMouth(vrm);
    if (!mouth) return;
    const headBone = vrm.humanoid?.getRawBoneNode("head") ?? null;
    if (!headBone) return;

    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
      toneMapped: false,
    });
    mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    mesh.layers.set(TOOL_PANELS_LAYER);
    mesh.visible = false;

    const side = THREE.MathUtils.clamp(mouth.width * TAPE_WIDTH_RATIO, TAPE_MIN_M, TAPE_MAX_M);
    mesh.scale.set(side, side, 1);

    mesh.position.set(mouth.center.x, mouth.center.y, mouth.frontZ + TAPE_GAP_M);
    headBone.worldToLocal(mesh.position);
    headBone.getWorldQuaternion(mesh.quaternion).invert();
    headBone.add(mesh);
  }

  function onVrmDisposed(): void {
    removeMesh();
    shown = false;
    fadeProgress = 0;
  }

  return {
    onVrmLoaded,

    onVrmDisposed,

    set(on) {
      if (!mesh) return;
      shown = on;
    },

    step(dt) {
      if (!mesh || !material) return;
      const target = shown ? 1 : 0;
      if (fadeProgress === target) return;
      const delta = dt / TAPE_FADE_S;
      fadeProgress = shown ? Math.min(1, fadeProgress + delta) : Math.max(0, fadeProgress - delta);
      const opacity = surfaceEase(fadeProgress);
      material.opacity = opacity;
      mesh.visible = opacity > 0;
    },

    isConverging() {
      return mesh !== null && fadeProgress !== (shown ? 1 : 0);
    },

    dispose() {
      onVrmDisposed();
    },
  };
}
