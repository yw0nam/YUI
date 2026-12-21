/** VrmParticipant owning the 3D held Notepad mesh, its clip sequence, fade, and placement. */

import * as THREE from "three";
import type { Logger } from "../../logger";
import type { ClipLibrary } from "../motion/clip/clip-library";
import type { MotionPlayback } from "../motion/playback/motion-playback";
import type { VrmParticipant } from "../vrm-participant";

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
  const material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.28), material);
  mesh.visible = false;
  deps.scene.add(mesh);
  let shown = false;

  return {
    onVrmLoaded() {},
    onVrmDisposed() {},
    set(on) {
      shown = on;
      if (on) deps.motion.playMotion({ id: "note_raise" });
      else deps.motion.playMotion({ id: "note_lower", fade_ms: 80 });
    },
    step() {},
    isHeld() {
      return shown;
    },
    dispose() {
      deps.scene.remove(mesh);
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
