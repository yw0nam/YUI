/** VrmParticipant composing the 3D tool-panel ring, sequence, slot motion, arm IK driver, and panel gaze. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { TOOL_KINDS } from "../../contract";
import type { BoneOffsets } from "../motion/bone-offsets/bone-offsets";
import type { MotionPlayback } from "../motion/playback/motion-playback";
import type { VrmParticipant } from "../vrm-participant";
import { createArmDriver } from "./arm-driver";
import { type ArmChain, buildRightArmChain } from "./arm-ik";
import { createPanelFadeState } from "./fade-state";
import { createDocumentThemeSource, type ThemeSource, type ToolPanelPalette } from "./palette";
import type { ToolPanelArtKit } from "./panel-art";
import { selectPanelGazeTarget } from "./panel-gaze";
import { CLIP_FPS, TAP_FRAMES, type ToolClipId, type ToolPanelsPresentation } from "./presentation";
import { computeArmRelativePlacement, type PanelPlacement } from "./ring-layout";
import { createRingVisuals } from "./ring-visuals";
import { createToolPanelSequence, type SequenceCommand } from "./sequence";
import { createSlotMotion } from "./slot-motion";

const DEFAULT_REST_HIPS_Y = 1.0;

export interface ToolPanelsParticipant extends VrmParticipant {
  onVrmLoaded(vrm: VRM): void;
  onVrmDisposed(): void;
  isConverging(): boolean;
  setPresentation(presentation: ToolPanelsPresentation | null): void;
  dispose(): void;
}

interface ToolPanelsDeps {
  scene: THREE.Scene;
  camera: THREE.Camera;
  motion: Pick<
    MotionPlayback,
    "playMotion" | "finishMotion" | "onMotionChange" | "current" | "currentTime"
  >;
  addRotation: BoneOffsets["add"];
  setGazeWorldTarget(point: THREE.Vector3 | null): void;
  createArtKit?: (initialWidth: number, initialPalette: ToolPanelPalette) => ToolPanelArtKit;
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

  let presentation: ToolPanelsPresentation | null = null;
  let currentVrm: VRM | null = null;
  let chain: ArmChain | null = null;
  let placement: PanelPlacement | null = null;
  const vrmOrigin = new THREE.Vector3();

  function readOrigin(): THREE.Vector3 {
    return currentVrm ? vrmOrigin.copy(currentVrm.scene.position) : vrmOrigin.set(0, 0, 0);
  }

  function currentClipFrame(clip: ToolClipId): number {
    if (motion.current()?.id !== clip) return 0;
    const time = motion.currentTime();
    if (time === null) return 0;
    if (clip === "tool_tap") {
      return (((time * CLIP_FPS) % TAP_FRAMES) + TAP_FRAMES) % TAP_FRAMES;
    }
    return time * CLIP_FPS;
  }

  function executeCommands(commands: SequenceCommand[]): void {
    for (const cmd of commands) {
      if (cmd.type === "returnPanel") {
        armDriver.cancelRelease();
        slotMotion.returnKind(cmd.kind, placement, visuals.artKit(), readOrigin());
        continue;
      }

      if (cmd.type === "finish") {
        if (
          cmd.id === "tool_tap" &&
          sequence.state().phase === "holding" &&
          (cmd.fadeMs ?? 0) > 0
        ) {
          armDriver.startTapRelease(cmd.fadeMs ?? 0);
        } else {
          armDriver.cancelRelease();
        }
        motion.finishMotion(cmd.id, cmd.fadeMs);
        continue;
      }

      armDriver.cancelRelease();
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

      motion.playMotion({ id: cmd.id, fade_ms: cmd.fadeMs });
      if (motion.current()?.id !== cmd.id) {
        const followUp = sequence.onClipIgnored();
        if (followUp.length > 0) executeCommands(followUp);
        return;
      }
    }
  }

  function syncPresentation(next: ToolPanelsPresentation | null): void {
    if (next === null || next.kinds.length === 0) {
      armDriver.cancelRelease();
      slotMotion.clearActive();
      fadeState.syncPresentation(next);
      return;
    }

    const { resumedFromExit, droppedKinds } = fadeState.syncPresentation(next);
    if (resumedFromExit) slotMotion.resetAllToOrbit();
    for (const dropped of droppedKinds) slotMotion.resetKind(dropped);

    const artKit = visuals.artKit();
    if (!artKit) return;
    const failedSet = new Set(next.failed);
    for (const kind of TOOL_KINDS) {
      artKit.setFailed(kind, failedSet.has(kind));
      artKit.setMarked(kind, next.reducedMotion && next.held === kind);
    }
  }

  function teardownVrm(keepWaitingForStable: boolean): void {
    setGazeWorldTarget(null);
    visuals.clear();
    currentVrm = null;
    chain = null;
    placement = null;
    fadeState.reset();
    slotMotion.reset();
    armDriver.cancelRelease();
    armDriver.resetTapTracker();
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
    setPresentation(next) {
      presentation = next;
      if (!currentVrm) return;
      syncPresentation(next);
      const cmds = sequence.setPresentation(next);
      if (cmds.length > 0) executeCommands(cmds);
    },

    onVrmLoaded(vrm) {
      currentVrm = vrm;
      vrm.scene.updateMatrixWorld(true);
      chain = buildRightArmChain(vrm);
      const restHipsY =
        vrm.humanoid?.getNormalizedBoneNode("hips")?.getWorldPosition(new THREE.Vector3()).y ??
        DEFAULT_REST_HIPS_Y;
      placement = chain ? computeArmRelativePlacement(chain, restHipsY) : null;
      fadeState.reset();
      slotMotion.reset();
      armDriver.cancelRelease();
      armDriver.resetTapTracker();
      if (placement) visuals.build(placement);
      if (presentation) {
        syncPresentation(presentation);
        sequence.reset(true);
        sequence.setPresentation(presentation);
      }
    },

    onVrmDisposed() {
      teardownVrm(presentation !== null);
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
      const clipFrame = activeClip ? currentClipFrame(activeClip) : 0;
      const origin = readOrigin();

      const activeKind = slotMotion.activeKind();
      const anyMarked = artKit.anyMarked();
      const panelFades = new Map(
        TOOL_KINDS.map((kind) => [
          kind,
          fadeState.panelFade(kind, {
            active: kind === activeKind,
            marked: artKit.isMarked(kind),
            anyMarked,
            reducedMotion,
          }),
        ]),
      );

      slotMotion.step({
        dt,
        spinOrbit: !reducedMotion && fadeStep.anyVisible,
        activeClip,
        clipFrame,
        placement,
        artKit,
        origin,
        cameraPosition: camera.position,
        scaleFactorFor: (kind) => panelFades.get(kind)!.scaleFactor,
      });

      for (const kind of TOOL_KINDS) {
        const panel = artKit.byKind(kind);
        const fade = panelFades.get(kind)!;
        panel.material.opacity = fade.opacity;
        panel.group.visible = fade.visible;
      }

      visuals.updateRing(origin, placement.restHipsY, fadeStep.ringAlpha, fadeStep.ringVisible);
      artKit.tick(dt);

      const heldKind = slotMotion.activeKind();
      const heldPanel = heldKind ? artKit.byKind(heldKind) : null;
      const contacted = armDriver.step({
        vrm: ctx.vrm,
        dt,
        chain,
        reducedMotion,
        exiting: fadeState.isExiting(),
        activeClip,
        clipMatchesCurrent: activeClip !== null && motion.current()?.id === activeClip,
        clipFrame,
        heldPanel,
        artKit,
        addRotation,
      });
      if (contacted) {
        const cmds = sequence.onTapContact();
        if (cmds.length > 0) executeCommands(cmds);
      }

      setGazeWorldTarget(
        selectPanelGazeTarget({
          reducedMotion,
          exiting: fadeState.isExiting(),
          phase: sequence.state().phase,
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
        (visuals.artKit()?.hasActiveRipple() ?? false)
      );
    },

    dispose() {
      stopMotionWatch();
      teardownVrm(false);
      visuals.dispose();
    },
  };
}
