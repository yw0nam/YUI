/** Bone offsets — rotations layered on top of what the motion wrote for one frame, then taken off again. */

import type { Object3D, Quaternion } from "three";

export interface BoneOffsets {
  /** Turns the bone by `delta` on top of what it holds; the first call per bone in a frame remembers the rotation the motion wrote. */
  add(bone: Object3D, delta: Quaternion): void;
  /** Puts every bone turned this frame back to the rotation the motion wrote. */
  restore(): void;
}

export function createBoneOffsets(): BoneOffsets {
  const held = new Map<Object3D, Quaternion>();
  return {
    add(bone, delta) {
      if (!held.has(bone)) held.set(bone, bone.quaternion.clone());
      bone.quaternion.multiply(delta);
    },
    restore() {
      for (const [bone, rotation] of held) bone.quaternion.copy(rotation);
      held.clear();
    },
  };
}
