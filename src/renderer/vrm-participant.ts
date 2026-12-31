/**
 * VrmParticipant — the shared per-frame lifecycle every VRM-bound sub-controller
 * (perch/peek pins, sole grounding, cursor gaze, her face, mouth lipsync) implements, so
 * animate()/loadVRM/disposeCurrent/the frame gate hand-sequence one fixed-order
 * array instead of mismatched vocabularies (onVrmLoaded/onVrmDisposed/reset;
 * step; isConverging/isFading/openValue).
 *
 * Pure orchestration only — no DOM/GL state. buildVrmParticipants adapts each
 * sub-controller (called once at renderer construction, not per frame) into this
 * shape and returns them held in one fixed array.
 */

import type { VRM } from "@pixiv/three-vrm";
import type { PerspectiveCamera } from "three";
import type { EmotionCrossfade } from "./expression/emotion-crossfade";
import type { FaceLeases } from "./expression/face-leases";
import type { CursorGaze } from "./expression/gaze/cursor-gaze";
import type { MouthLipsync } from "./expression/mouth-lipsync";
import { isMouthConverging } from "./frame-gate";
import type { PinController } from "./pin-controller";

/** Per-frame context passed to every participant's step, before vrm.update(dt). */
interface VrmParticipantContext {
  readonly vrm: VRM;
  readonly dt: number;
  readonly elapsed: number;
}

export interface VrmParticipant {
  /** Adopt a newly (hot)loaded VRM — cache bones, claim lookAt, etc. */
  onVrmLoaded?(vrm: VRM): void;
  /** Drop refs to the disposed VRM and reset any in-flight state. */
  onVrmDisposed?(): void;
  /** One frame of work. Called in fixed array order, before vrm.update(dt). */
  step(ctx: VrmParticipantContext): void;
  /** True while still easing/animating — gates the idle frame cap. */
  isConverging?(): boolean;
}

/** Notify every participant a VRM was (hot)loaded, in array order. */
export function notifyVrmLoaded(participants: readonly VrmParticipant[], vrm: VRM): void {
  for (const p of participants) p.onVrmLoaded?.(vrm);
}

/** Notify every participant the current VRM was disposed, in array order. */
export function notifyVrmDisposed(participants: readonly VrmParticipant[]): void {
  for (const p of participants) p.onVrmDisposed?.();
}

/** Step every participant, in array order. */
export function stepParticipants(
  participants: readonly VrmParticipant[],
  ctx: VrmParticipantContext,
): void {
  for (const p of participants) p.step(ctx);
}

/** True when any participant reports it is still converging. */
export function anyConverging(participants: readonly VrmParticipant[]): boolean {
  for (const p of participants) {
    if (p.isConverging?.()) return true;
  }
  return false;
}

/** The sub-controllers a renderer instance owns, adapted into one VrmParticipant array. */
interface VrmParticipantSubControllers {
  pins: PinController;
  /** Writes vrm.scene.position.y from the perch offset pins have just updated. */
  grounding: VrmParticipant;
  /** Places tool panels, applies arm IK bone offsets, and sets the panel gaze target before gaze runs. */
  toolPanels: VrmParticipant;
  /** Places the single Reaction mark mesh after tool panels issue Puzzled mark intents. */
  reactionMarks: VrmParticipant;
  /** Places the held Quit pill mesh and emits its clip beats after tool panels run. */
  heldPill: VrmParticipant;
  /** Places the held Notepad mesh, plays its clips, and advances its fade. */
  heldNotepad: VrmParticipant;
  /** Plays the armchair scene's clips, fades the chair, and holds her wrists on its armrests. */
  armchair: VrmParticipant;
  /** Shows the Mouth tape mesh on her head bone and advances its fade. */
  mouthTape: VrmParticipant;
  /** Pins both middle fingers to the canvas bottom while the launch entrance grips. */
  bottomEdgeIk: VrmParticipant;
  gaze: CursorGaze;
  emotion: EmotionCrossfade;
  /** Owns which face is held; its VRM-load hook shows her held face, else the rest. */
  faces: Pick<FaceLeases, "onVrmLoaded">;
  mouth: MouthLipsync;
  /** Not a participant itself — pins.step needs it and it's stable for the renderer's lifetime. */
  camera: PerspectiveCamera;
}

/**
 * Build the fixed-order VrmParticipant array — pins/grounding/toolPanels/bottomEdgeIk/gaze (scene and bones)
 * before emotion/mouth (expression weights): pins.step → grounding.step → toolPanels.step → bottomEdgeIk.step →
 * gaze.step → emotion.step → mouth.step, all before vrm.update. Each sub-controller's methods are closures
 * (no `this`), so referencing them unbound (`pins.onVrmLoaded` rather than
 * `(v) => pins.onVrmLoaded(v)`) is safe.
 */
export function buildVrmParticipants(deps: VrmParticipantSubControllers): VrmParticipant[] {
  const {
    pins,
    grounding,
    toolPanels,
    reactionMarks,
    heldPill,
    heldNotepad,
    armchair,
    mouthTape,
    bottomEdgeIk,
    gaze,
    emotion,
    faces,
    mouth,
    camera,
  } = deps;

  const pinsParticipant: VrmParticipant = {
    onVrmLoaded: pins.onVrmLoaded,
    onVrmDisposed: pins.onVrmDisposed,
    step: (ctx) => pins.step(camera, ctx.dt),
    isConverging: pins.isConverging,
  };
  const gazeParticipant: VrmParticipant = {
    onVrmLoaded: gaze.onVrmLoaded,
    onVrmDisposed: gaze.onVrmDisposed,
    step: (ctx) => gaze.step(ctx.dt),
    isConverging: gaze.isConverging,
  };
  const emotionParticipant: VrmParticipant = {
    onVrmLoaded: faces.onVrmLoaded,
    onVrmDisposed: emotion.reset,
    step: (ctx) => emotion.step(ctx.dt),
    isConverging: emotion.isFading,
  };
  const mouthParticipant: VrmParticipant = {
    step: (ctx) => {
      if (ctx.vrm.expressionManager) mouth.step(ctx.dt, ctx.vrm.expressionManager);
    },
    isConverging: () => isMouthConverging(mouth.openValue()),
  };

  return [
    pinsParticipant,
    grounding,
    toolPanels,
    reactionMarks,
    heldPill,
    heldNotepad,
    armchair,
    mouthTape,
    bottomEdgeIk,
    gazeParticipant,
    emotionParticipant,
    mouthParticipant,
  ];
}
