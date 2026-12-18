/** VrmParticipant owning the 3D held Quit pill mesh, clip playback, beats, and drop handling. */

import type * as THREE from "three";
import type { ClipLibrary } from "../motion/clip/clip-library";
import type { MotionPlayback } from "../motion/playback/motion-playback";
import type { VrmParticipant } from "../vrm-participant";
import type { HeldPillEvent, HeldPillPresentation } from "./presentation";

export interface HeldPillDeps {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  motion: Pick<
    MotionPlayback,
    "playMotion" | "finishMotion" | "current" | "currentTime" | "onMotionChange"
  >;
  clips: Pick<ClipLibrary, "preload" | "duration">;
  mountWidth(): number;
  mountHeight(): number;
}

export interface HeldPillParticipant extends VrmParticipant {
  set(presentation: HeldPillPresentation | null): boolean;
  on(listener: (event: HeldPillEvent) => void): () => void;
  dispose(): void;
}

/** Creates the held Quit pill participant. */
export function createHeldPill(_deps: HeldPillDeps): HeldPillParticipant {
  return {
    step() {},
    set() {
      return true;
    },
    on() {
      return () => {};
    },
    dispose() {},
  };
}
