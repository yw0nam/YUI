/** VrmParticipant composing the 3D tool-panel ring, sequence, slot motion, arm IK driver, and panel gaze. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { TOOL_KINDS, type ToolKind } from "../../contract";
import type { RenderEmotionSignal } from "../expression/emotion-resolver";
import type { FaceLease } from "../expression/face-leases";
import type { BoneOffsets } from "../motion/bone-offsets/bone-offsets";
import type { MotionPlayback } from "../motion/playback/motion-playback";
import {
  createReactionMarks,
  type ReactionMarks,
  type ToolPanelMarksPort,
} from "../reaction-marks/reaction-marks";
import type { VrmParticipant } from "../vrm-participant";
import { createArmDriver } from "./arm-driver";
import { type ArmChain, buildHandArmChain } from "./arm-ik";
import { createPanelFadeState, VISIBLE_ALPHA_THRESHOLD } from "./fade-state";
import type { ToolPanelPalette } from "./palette";
import type { ToolPanelArtKit } from "./panel-art";
import { selectPanelGazeTarget } from "./panel-gaze";
import {
  CLIP_FPS,
  type Hand,
  PUZZLED_FRAMES,
  TAP_FRAMES,
  type ToolClipId,
  type ToolPanelOutcome,
  type ToolPanelsPresentation,
} from "./presentation";
import { createToolReaction } from "./reaction";
import {
  computeArmRelativePlacement,
  type PanelPlacement,
  REDUCED_MOTION_ORBIT_ANGLE,
} from "./ring-layout";
import { createRingVisuals } from "./ring-visuals";
import { createToolPanelSequence, type SequenceCommand, XFADE_RELEASE_MS } from "./sequence";
import { createSlotMotion } from "./slot-motion";
import { createDocumentThemeSource, type ThemeSource } from "./theme";

const DEFAULT_REST_HIPS_Y = 1.0;

export interface ToolPanelsParticipant extends VrmParticipant {
  onVrmLoaded(vrm: VRM): void;
  onVrmDisposed(): void;
  isConverging(): boolean;
  setPresentation(presentation: ToolPanelsPresentation | null): void;
  /** Flashes the done or failed mark on this kind's panel; nothing before the model loads. */
  markOutcome(kind: ToolKind, outcome: ToolPanelOutcome): void;
  dispose(): void;
}

export interface ToolPanelsDeps {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  motion: Pick<
    MotionPlayback,
    "playMotion" | "finishMotion" | "onMotionChange" | "current" | "currentTime"
  >;
  addRotation: BoneOffsets["add"];
  setGazeWorldTarget(point: THREE.Vector3 | null): void;
  /** Her face, for the puzzled reaction's staging; a face anyone else holds wins. */
  expression: { showIfResting(signal: RenderEmotionSignal): FaceLease | null };
  mountWidth(): number;
  mountHeight(): number;
  createArtKit?: (initialWidth: number, initialPalette: ToolPanelPalette) => ToolPanelArtKit;
  /** Source-bound marks port owned by the renderer participant. */
  marks?: ToolPanelMarksPort;
  createMarks?: typeof createReactionMarks;
  random?: () => number;
  theme?: ThemeSource;
}

/** Composes tool-panel visuals, clip sequence, slot motion, arm correction, and panel gaze. */
export function createToolPanelsParticipant(deps: ToolPanelsDeps): ToolPanelsParticipant {
  const { scene, camera, motion, addRotation, setGazeWorldTarget } = deps;
  const theme = deps.theme ?? createDocumentThemeSource();
  const visuals = createRingVisuals({ scene, theme, createArtKit: deps.createArtKit });
  const sequence = createToolPanelSequence();
  const fadeState = createPanelFadeState();
  const slotMotion = createSlotMotion();
  const armDriver = createArmDriver();
  const ownedMarks: ReactionMarks | null = deps.marks
    ? null
    : (deps.createMarks ?? createReactionMarks)({
        scene,
        theme,
        mountWidth: deps.mountWidth,
        mountHeight: deps.mountHeight,
      });
  const marksPort: ToolPanelMarksPort = deps.marks ?? {
    show: (kind, side, markHand) => {
      ownedMarks!.setHand(markHand);
      ownedMarks!.show(kind, side, "tool_panels", markHand);
    },
    hide: () => ownedMarks!.hide("tool_panels"),
  };
  const reaction = createToolReaction({
    marks: {
      show: (kind, side) => marksPort.show(kind, side, hand),
      hide: () => marksPort.hide(),
    },
    expression: deps.expression,
    random: deps.random ?? Math.random,
  });

  let presentation: ToolPanelsPresentation | null = null;
  let currentVrm: VRM | null = null;
  let hand: Hand = "right";
  const chains: Record<Hand, ArmChain | null> = { right: null, left: null };
  let placement: PanelPlacement | null = null;
  let restHipsY = DEFAULT_REST_HIPS_Y;
  const vrmOrigin = new THREE.Vector3();

  function buildPlacement(): PanelPlacement | null {
    const chain = chains[hand];
    return chain ? computeArmRelativePlacement(chain, restHipsY) : null;
  }

  /** Switches to `next`'s chain and placement, tearing down the other hand's ring. */
  function adoptHand(next: Hand): void {
    hand = next;
    ownedMarks?.setHand(next);
    placement = buildPlacement();
    fadeState.reset();
    slotMotion.reset(hand);
    armDriver.reset();
    if (placement) visuals.build(placement);
  }

  function readOrigin(): THREE.Vector3 {
    return currentVrm ? vrmOrigin.copy(currentVrm.scene.position) : vrmOrigin.set(0, 0, 0);
  }

  function currentClipFrame(clip: ToolClipId): number | null {
    if (motion.current()?.id !== clip) return null;
    const time = motion.currentTime();
    if (time === null) return null;
    const frame = time * CLIP_FPS;
    if (clip === "tool_tap") return ((frame % TAP_FRAMES) + TAP_FRAMES) % TAP_FRAMES;
    if (clip === "tool_puzzled")
      return ((frame % PUZZLED_FRAMES) + PUZZLED_FRAMES) % PUZZLED_FRAMES;
    return frame;
  }

  function releaseArmOnCut(fadeMs: number): void {
    if (!presentation?.reducedMotion && fadeMs > 0) armDriver.startRelease(fadeMs);
    else armDriver.cancelRelease();
  }

  function executeCommands(commands: SequenceCommand[]): void {
    for (const cmd of commands) {
      if (cmd.type === "returnPanel") {
        releaseArmOnCut(XFADE_RELEASE_MS);
        slotMotion.returnKind(cmd.kind, placement, visuals.artKit(), readOrigin());
        continue;
      }

      if (cmd.type === "finish") {
        releaseArmOnCut(cmd.fadeMs ?? 0);
        motion.finishMotion(cmd.id, cmd.fadeMs);
        continue;
      }

      if (cmd.id === "tool_pull" && placement) {
        const targetKind = sequence.state().inHand;
        if (targetKind) {
          slotMotion.beginPull(
            targetKind,
            placement,
            visuals.artKit(),
            readOrigin(),
            camera.position,
          );
        }
      } else if (cmd.id === "tool_push") {
        slotMotion.beginPush();
      }
      if (cmd.id !== "tool_tap") armDriver.resetTapTracker();

      const claim = motion.playMotion({ id: cmd.id, fade_ms: cmd.fadeMs, mirror: hand === "left" });
      if (!claim) {
        const followUp = sequence.onClipIgnored();
        if (followUp.length > 0) executeCommands(followUp);
        return;
      }
    }
  }

  function syncPresentation(next: ToolPanelsPresentation | null): void {
    if (next === null || next.kinds.length === 0) {
      const { clearedImmediately } = fadeState.syncPresentation(next);
      if (clearedImmediately) {
        armDriver.cancelRelease();
        slotMotion.resetAllToOrbit();
      } else {
        slotMotion.freezeForExit();
      }
      return;
    }

    const { resumedFromExit, droppedKinds } = fadeState.syncPresentation(next);
    if (resumedFromExit) slotMotion.resetAllToOrbit();
    for (const dropped of droppedKinds) slotMotion.resetKind(dropped);

    const artKit = visuals.artKit();
    if (!artKit) return;
    for (const kind of TOOL_KINDS) {
      artKit.setMarked(kind, next.reducedMotion && next.held === kind);
    }
  }

  function teardownVrm(keepWaitingForStable: boolean): void {
    setGazeWorldTarget(null);
    visuals.clear();
    currentVrm = null;
    chains.right = null;
    chains.left = null;
    placement = null;
    fadeState.reset();
    slotMotion.reset(hand);
    armDriver.reset();
    sequence.reset(keepWaitingForStable);
  }

  const stopMotionWatch = motion.onMotionChange((event) => {
    if (!currentVrm) return;
    if (event.type === "ended" && event.id === "tool_pull" && event.reason === "finished") {
      slotMotion.lockActiveFront();
    }
    const cmds = sequence.onMotionEvent(event);
    if (cmds.length > 0) executeCommands(cmds);
  });

  return {
    markOutcome(kind, outcome) {
      visuals.artKit()?.markOutcome(kind, outcome);
    },
    setPresentation(next) {
      const previousHeld = presentation?.held ?? null;
      const wasNone = presentation === null || presentation.kinds.length === 0;
      presentation = next;
      ownedMarks?.setReducedMotion(next?.reducedMotion ?? false);
      if (next === null || next.kinds.length === 0 || next.held !== previousHeld) reaction.cut();
      if (!currentVrm) return;
      if (wasNone && next !== null && next.kinds.length > 0 && next.hand !== hand) {
        adoptHand(next.hand);
      }
      syncPresentation(next);
      const cmds = sequence.setPresentation(next);
      if (cmds.length > 0) executeCommands(cmds);
    },

    onVrmLoaded(vrm) {
      currentVrm = vrm;
      vrm.scene.updateMatrixWorld(true);
      hand = presentation?.hand ?? "right";
      ownedMarks?.setHand(hand);
      ownedMarks?.onVrmLoaded(vrm);
      chains.right = buildHandArmChain(vrm, "right");
      chains.left = buildHandArmChain(vrm, "left");
      restHipsY =
        vrm.humanoid?.getNormalizedBoneNode("hips")?.getWorldPosition(new THREE.Vector3()).y ??
        DEFAULT_REST_HIPS_Y;
      placement = buildPlacement();
      fadeState.reset();
      slotMotion.reset(hand);
      armDriver.reset();
      if (placement) visuals.build(placement);
      if (presentation) {
        syncPresentation(presentation);
        sequence.reset(true);
        sequence.setPresentation(presentation);
      }
    },

    onVrmDisposed() {
      teardownVrm(presentation !== null);
      ownedMarks?.onVrmDisposed();
      reaction.cut();
    },

    step(ctx) {
      const artKit = visuals.artKit();
      if (!currentVrm || !placement || !artKit) {
        setGazeWorldTarget(null);
        return;
      }

      const { dt } = ctx;
      const reducedMotion = presentation?.reducedMotion ?? false;
      const fadeStep = fadeState.step(dt);
      if (fadeStep.exitCompleted) {
        slotMotion.resetAllToOrbit();
        for (const kind of TOOL_KINDS) artKit.clearEffects(kind);
      }

      const seqState = sequence.state();
      const activeClip = seqState.clip;
      const clipFrame = activeClip ? (currentClipFrame(activeClip) ?? 0) : 0;
      const origin = readOrigin();

      slotMotion.step({
        dt,
        spinOrbit: !reducedMotion && fadeStep.anyVisible && !fadeState.isExiting(),
        standingAngle: reducedMotion ? REDUCED_MOTION_ORBIT_ANGLE : null,
        activeClip,
        clipFrame,
        placement,
        artKit,
        origin,
        cameraPosition: camera.position,
        scaleFactorFor: (kind) => fadeState.joinScale(kind, reducedMotion),
      });

      const activeKind = slotMotion.activeKind();
      const anyMarked = artKit.anyMarked();
      for (const kind of TOOL_KINDS) {
        const panel = artKit.byKind(kind);
        const opacity = fadeState.panelOpacity(
          kind,
          kind === activeKind,
          artKit.isMarked(kind),
          anyMarked,
        );
        panel.material.opacity = opacity;
        panel.group.visible = opacity > VISIBLE_ALPHA_THRESHOLD;
      }

      visuals.updateRing(origin, placement.restHipsY, fadeStep.ringAlpha, fadeStep.ringVisible);
      artKit.tick(dt);

      // The loop leaves at a beat end the frame feed crosses, never mid-beat.
      if (activeClip === "tool_puzzled") {
        const commands = sequence.advance(currentClipFrame(activeClip));
        if (commands.length > 0) executeCommands(commands);
      }

      const postState = sequence.state();
      const postClip = postState.clip;
      const postFrame = postClip ? currentClipFrame(postClip) : null;
      const holding =
        presentation !== null &&
        presentation.kinds.length > 0 &&
        (reducedMotion ? presentation.held !== null : presentation.held === postState.inHand);
      reaction.step({
        clip: postClip,
        frame: postFrame,
        dt,
        reducedMotion,
        puzzle: presentation?.puzzle ?? "none",
        holding,
      });
      ownedMarks?.step(dt, camera);

      const heldKind = slotMotion.activeKind();
      const heldPanel = heldKind ? artKit.byKind(heldKind) : null;
      armDriver.step({
        vrm: ctx.vrm,
        dt,
        chain: chains[hand],
        reducedMotion,
        activeClip: postClip,
        clipMatchesCurrent: postClip !== null && motion.current()?.id === postClip,
        clipFrame: postFrame ?? 0,
        heldPanel,
        artKit,
        addRotation,
      });

      setGazeWorldTarget(
        selectPanelGazeTarget({
          reducedMotion,
          exiting: fadeState.isExiting(),
          lookAtListener: presentation?.lookAtListener ?? false,
          listener: camera.position,
          phase: postState.phase,
          clip: postClip,
          frame: postFrame ?? 0,
          heldPanel,
        }),
      );
    },

    isConverging() {
      return (
        fadeState.isFading() ||
        slotMotion.isMoving() ||
        armDriver.isReleasing() ||
        sequence.state().clip !== null ||
        (visuals.artKit()?.isAnimating() ?? false) ||
        reaction.isAnimating()
      );
    },

    dispose() {
      stopMotionWatch();
      reaction.cut();
      teardownVrm(false);
      ownedMarks?.dispose();
      visuals.dispose();
    },
  };
}
