/** Bone offsets — rotations layered on top of the motion's pose for one frame, then taken off again. */

import type { Object3D, Quaternion } from "three";

export interface BoneOffsets {
  /** Turns the bone by `delta` on top of what it holds; the first call per bone in a frame remembers the motion's pose. */
  add(bone: Object3D, delta: Quaternion): void;
  /** Puts every bone turned this frame back to the motion's pose it held. */
  restore(): void;
}

export function createBoneOffsets(): BoneOffsets {
  const poses = new Map<Object3D, Quaternion>();
  return {
    add(bone, delta) {
      if (!poses.has(bone)) poses.set(bone, bone.quaternion.clone());
      bone.quaternion.multiply(delta);
    },
    restore() {
      for (const [bone, pose] of poses) bone.quaternion.copy(pose);
      poses.clear();
    },
  };
}
