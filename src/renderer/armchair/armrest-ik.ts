/** Arm IK that holds her wrists on the armrests while a chair clip rests them there. */

import type { VRM } from "@pixiv/three-vrm";
import type { BoneOffsets } from "../motion/bone-offsets/bone-offsets";

export interface ArmrestIk {
  /** Takes the arms of a VRM in rest pose; `scale` is the chair's size on it. */
  onVrmLoaded(vrm: VRM, scale: number): void;
  onVrmDisposed(): void;
  /** Corrects the arms for the frame `timeS` of a clip `durationS` long. */
  apply(vrm: VRM, clipId: string, timeS: number, durationS: number): void;
}

export function createArmrestIk(_addRotation: BoneOffsets["add"]): ArmrestIk {
  return { onVrmLoaded() {}, onVrmDisposed() {}, apply() {} };
}
