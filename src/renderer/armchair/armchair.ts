/** VrmParticipant that performs the armchair scene: the chair, its clips, marks and armrest IK. */

import type * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { Logger } from "../../logger";
import type { BoneOffsets } from "../motion/bone-offsets/bone-offsets";
import type { ClipLibrary } from "../motion/clip/clip-library";
import type { MotionPlayback } from "../motion/playback/motion-playback";
import type { HeldPosture } from "../motion/playback/perch-hold";
import type { ReactionMarks } from "../reaction-marks/reaction-marks";
import type { VrmParticipant } from "../vrm-participant";
import type { ArmchairEvent, ArmchairPresentation } from "./presentation";

export interface ArmchairDeps {
  scene: THREE.Scene;
  loader: Pick<GLTFLoader, "loadAsync">;
  motion: Pick<
    MotionPlayback,
    "playMotion" | "current" | "currentTime" | "onMotionChange" | "endStateMotion"
  >;
  clips: Pick<ClipLibrary, "preload" | "duration">;
  marks: Pick<ReactionMarks, "showCue">;
  addRotation: BoneOffsets["add"];
  log: Pick<Logger, "warn">;
}

export interface ArmchairParticipant extends VrmParticipant {
  set(presentation: ArmchairPresentation | null): void;
  /** Takes her out of the chair at once. */
  cut(): void;
  on(listener: (event: ArmchairEvent) => void): () => void;
  heldPosture(): HeldPosture | null;
  dispose(): void;
}

export function createArmchair(_deps: ArmchairDeps): ArmchairParticipant {
  return {
    step() {},
    set() {},
    cut() {},
    on: () => () => {},
    heldPosture: () => null,
    dispose() {},
  };
}
