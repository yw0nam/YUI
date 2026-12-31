/** The armchair's model: loaded once, sized to her, faded as one. */

import { type VRM, VRMUtils } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const ARMCHAIR_URL = "/props/armchair.glb";
/** Rest hip height of AvatarSample_A, the model the chair and its clips were authored on. */
const AUTHORING_HIPS_M = 0.8953759;
/** The chair's size and place under the authoring model. */
const SCALE = 0.82;
const BACK_M = -0.394;
/** Where `chair_watch` holds her hips, in authoring metres. */
export const ARMCHAIR_ROOT_AT = { y: 0.523, z: -0.389 };

/** How large the chair is for this VRM, against the authoring model; read in rest pose. */
export function armchairScale(vrm: VRM): number {
  const hips = vrm.humanoid?.getNormalizedBoneNode("hips");
  if (!hips) return 1;
  vrm.scene.updateMatrixWorld(true);
  const height =
    hips.getWorldPosition(new THREE.Vector3()).y -
    vrm.scene.getWorldPosition(new THREE.Vector3()).y;
  return height / AUTHORING_HIPS_M;
}

export interface ArmchairModel {
  /** Puts the chair in the scene, unseen; rejects when the file does not load. */
  load(): Promise<void>;
  place(scale: number): void;
  setOpacity(opacity: number): void;
  dispose(): void;
}

export function createArmchairModel(deps: {
  scene: THREE.Scene;
  loader: Pick<GLTFLoader, "loadAsync">;
}): ArmchairModel {
  let model: THREE.Object3D | null = null;
  let disposed = false;
  /** Every surface and outline material. */
  const materials = new Set<THREE.Material & { update?: (delta: number) => void }>();

  return {
    async load() {
      if (model) return;
      const { scene: loaded } = await deps.loader.loadAsync(ARMCHAIR_URL);
      if (model || disposed) return;
      model = loaded;
      model.visible = false;
      model.traverse((object) => {
        const { material } = object as THREE.Mesh;
        for (const each of [material ?? []].flat()) materials.add(each);
      });
      deps.scene.add(model);
    },

    place(scale) {
      model?.scale.setScalar(SCALE * scale);
      model?.position.set(0, 0, BACK_M * scale);
    },

    setOpacity(opacity) {
      if (!model) return;
      model.visible = opacity > 0;
      const transparent = opacity < 1;
      for (const material of materials) {
        if (material.transparent !== transparent) material.needsUpdate = true;
        material.transparent = transparent;
        material.opacity = opacity;
        // MToon copies opacity to its uniform in update(), which vrm.update calls only for the VRM.
        material.update?.(0);
      }
    },

    dispose() {
      disposed = true;
      if (!model) return;
      deps.scene.remove(model);
      VRMUtils.deepDispose(model);
      model = null;
      materials.clear();
    },
  };
}
