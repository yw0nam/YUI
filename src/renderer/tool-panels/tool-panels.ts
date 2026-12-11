/** VrmParticipant owning the 3D tool-panel ring, panel art, arm IK offsets, and panel gaze target. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { BoneOffsets } from "../motion/bone-offsets/bone-offsets";
import type { MotionPlayback } from "../motion/playback/motion-playback";
import type { VrmParticipant } from "../vrm-participant";
import {
  type ArmChain,
  armIkWeight,
  buildRightArmChain,
  correctArmToTip,
  fingertipWorld,
  planeProjectionWeight,
} from "./arm-ik";
import {
  createToolPanelArtKit,
  type PanelTheme,
  type ToolPanelArtKit,
  type ToolPanelMesh,
} from "./panel-art";
import {
  CLIP_FPS,
  PULL_FRONT_FRAME,
  PULL_SIDE_FRAME,
  PUSH_DRAG_START_FRAME,
  PUSH_RELEASE_FRAME,
  TAP_CONTACT_FRAMES,
  TAP_FRAMES,
  TOOL_PANELS_LAYER,
  type ToolClipId,
  type ToolKind,
  type ToolPanelsPresentation,
} from "./presentation";
import {
  clamp01,
  computeArmRelativePlacement,
  crossedFrame,
  easeInOut,
  easeOut,
  outwardQuat,
  type PanelPlacement,
  REST_ORBIT_ANGLE,
  RING_ANGULAR_SPEED,
  ringPoint,
  SLOT_OFFSET,
  SURFACE_FADE_S,
  surfaceEase,
  wrapAngle,
} from "./ring-layout";
import { createToolPanelSequence, type SequenceCommand } from "./sequence";

type SlotMode = "orbit" | "pull-approach" | "pull-drag" | "front" | "push-drag" | "flight";

interface ReturnFlight {
  startAngle: number;
  delta0: number;
  orbit0: number;
  from: THREE.Vector3;
  fromQ: THREE.Quaternion;
  fromW: number;
  t: number;
  dur: number;
}

interface PullSlide {
  startAngle: number;
  deltaAngle: number;
  startLift: THREE.Vector3;
  fromQ: THREE.Quaternion;
  fromW: number;
}

interface OrbitSlot {
  readonly kind: ToolKind;
  readonly slotOffset: number;
  joined: boolean;
  joinProgress: number;
  mode: SlotMode;
  pullSlide: PullSlide | null;
  flight: ReturnFlight | null;
}

export interface ToolPanelsParticipant extends VrmParticipant {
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
  /** Panel art factory; defaults to the 2D canvas kit. */
  createArtKit?: (initialWidth: number, initialTheme: PanelTheme) => ToolPanelArtKit;
  /** Reads the active window theme; defaults to documentElement's data-theme attribute. */
  readTheme?: () => PanelTheme;
  /** Subscribes to window theme changes; defaults to a MutationObserver on data-theme. */
  watchTheme?: (onChange: () => void) => () => void;
}

function defaultReadTheme(): PanelTheme {
  return document.documentElement.dataset.theme === "hearth" ? "hearth" : "dawn";
}

function defaultWatchTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  return () => observer.disconnect();
}

function ringColors(theme: PanelTheme): { under: number; main: number } {
  return theme === "dawn"
    ? { under: 0x32281f, main: 0xd8933c }
    : { under: 0x16120e, main: 0xeab66a };
}

export function createToolPanelsParticipant(deps: ToolPanelsDeps): ToolPanelsParticipant {
  const { scene, camera, motion, addRotation, setGazeWorldTarget } = deps;
  const makeArtKit = deps.createArtKit ?? createToolPanelArtKit;
  const readTheme = deps.readTheme ?? defaultReadTheme;
  const watchTheme = deps.watchTheme ?? defaultWatchTheme;
  const sequence = createToolPanelSequence();

  let presentation: ToolPanelsPresentation | null = null;
  let currentVrm: VRM | null = null;
  let chain: ArmChain | null = null;
  let placement: PanelPlacement | null = null;
  let artKit: ToolPanelArtKit | null = null;
  let theme: PanelTheme = readTheme();

  const root = new THREE.Group();
  root.layers.set(TOOL_PANELS_LAYER);
  const ringGroup = new THREE.Group();
  ringGroup.layers.set(TOOL_PANELS_LAYER);
  ringGroup.visible = false;
  root.add(ringGroup);

  let ringUnderMat: THREE.MeshBasicMaterial | null = null;
  let ringMainMat: THREE.MeshBasicMaterial | null = null;
  let ringUnderMesh: THREE.Mesh | null = null;
  let ringMainMesh: THREE.Mesh | null = null;

  const slots: OrbitSlot[] = (["web", "terminal", "files"] as const).map((kind) => ({
    kind,
    slotOffset: SLOT_OFFSET[kind],
    joined: false,
    joinProgress: 0,
    mode: "orbit",
    pullSlide: null,
    flight: null,
  }));
  const slotByKind = new Map<ToolKind, OrbitSlot>(slots.map((s) => [s.kind, s]));

  let orbitAngle = REST_ORBIT_ANGLE;
  let ringFade = 0;
  let exiting = false;
  let exitProgress = 0;
  let activeSlot: OrbitSlot | null = null;
  let prevTapFrame = -1;
  let tapReleaseRemainingS = 0;
  let tapReleaseDurationS = 0.3;

  // Scratch vectors reused each frame to avoid per-frame allocations.
  const vrmOrigin = new THREE.Vector3();
  const frontWorld = new THREE.Vector3();
  const sideWorld = new THREE.Vector3();
  const sideRingPos = new THREE.Vector3();
  const sideLift = new THREE.Vector3();
  const panelNormal = new THREE.Vector3();
  const clipTip = new THREE.Vector3();
  const projectedTip = new THREE.Vector3();
  const targetTip = new THREE.Vector3();
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();

  function disposeVisuals(): void {
    if (ringUnderMesh) {
      ringGroup.remove(ringUnderMesh);
      ringUnderMesh.geometry.dispose();
      ringUnderMesh = null;
    }
    if (ringMainMesh) {
      ringGroup.remove(ringMainMesh);
      ringMainMesh.geometry.dispose();
      ringMainMesh = null;
    }
    ringUnderMat?.dispose();
    ringUnderMat = null;
    ringMainMat?.dispose();
    ringMainMat = null;
    if (artKit) {
      for (const panel of artKit.panels) root.remove(panel.group);
      artKit.dispose();
      artKit = null;
    }
    if (root.parent) scene.remove(root);
  }

  function buildVisuals(nextPlacement: PanelPlacement): void {
    disposeVisuals();

    artKit = makeArtKit(nextPlacement.orbitPanelW, theme);
    for (const panel of artKit.panels) root.add(panel.group);

    const colors = ringColors(theme);
    ringUnderMat = new THREE.MeshBasicMaterial({
      color: colors.under,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    ringMainMat = new THREE.MeshBasicMaterial({
      color: colors.main,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

    ringUnderMesh = new THREE.Mesh(
      new THREE.TorusGeometry(nextPlacement.orbitRadius, 0.0068, 10, 160),
      ringUnderMat,
    );
    ringUnderMesh.rotation.x = -Math.PI / 2;
    ringUnderMesh.layers.set(TOOL_PANELS_LAYER);
    ringUnderMesh.renderOrder = 1;

    ringMainMesh = new THREE.Mesh(
      new THREE.TorusGeometry(nextPlacement.orbitRadius, 0.0028, 8, 160),
      ringMainMat,
    );
    ringMainMesh.rotation.x = -Math.PI / 2;
    ringMainMesh.layers.set(TOOL_PANELS_LAYER);
    ringMainMesh.renderOrder = 2;

    ringGroup.add(ringUnderMesh, ringMainMesh);
    ringGroup.visible = false;
    scene.add(root);
  }

  function applyTheme(next: PanelTheme): void {
    if (next === theme) return;
    theme = next;
    artKit?.setTheme(theme);
    const colors = ringColors(theme);
    ringUnderMat?.color.setHex(colors.under);
    ringMainMat?.color.setHex(colors.main);
  }

  const stopThemeWatch = watchTheme(() => applyTheme(readTheme()));

  function panelOf(slot: OrbitSlot): ToolPanelMesh | null {
    return artKit ? artKit.byKind(slot.kind) : null;
  }

  function startReturnFlight(slot: OrbitSlot): void {
    if (!placement) {
      slot.mode = "orbit";
      slot.flight = null;
      return;
    }
    const panel = panelOf(slot);
    if (!panel) {
      slot.mode = "orbit";
      slot.flight = null;
      return;
    }
    const orbit0 = orbitAngle;
    const landAngle = wrapAngle(orbit0 + slot.slotOffset);
    const fromPos = panel.group.position;
    const startAngle = Math.atan2(fromPos.x - vrmOrigin.x, fromPos.z - vrmOrigin.z);
    const delta0 = wrapAngle(landAngle - startAngle);
    const dur = 0.45 + 0.5 * (Math.abs(delta0) / Math.PI);
    slot.mode = "flight";
    slot.pullSlide = null;
    slot.flight = {
      startAngle,
      delta0,
      orbit0,
      from: fromPos.clone(),
      fromQ: panel.group.quaternion.clone(),
      fromW: panel.width,
      t: 0,
      dur,
    };
  }

  function beginPullSlide(kind: ToolKind): void {
    const slot = slotByKind.get(kind);
    if (!slot || !placement) return;
    const panel = panelOf(slot);
    slot.flight = null;
    activeSlot = slot;

    if (currentVrm) vrmOrigin.copy(currentVrm.scene.position);
    else vrmOrigin.set(0, 0, 0);
    sideWorld.copy(placement.sideCatch).add(vrmOrigin);

    const startPos = new THREE.Vector3();
    const fromQ = new THREE.Quaternion();
    let fromW = placement.orbitPanelW;

    if (slot.mode === "orbit" || !panel) {
      ringPoint(
        placement.orbitRadius,
        placement.restHipsY,
        orbitAngle + slot.slotOffset,
        vrmOrigin,
        startPos,
      );
      outwardQuat(startPos, vrmOrigin, camera.position, fromQ);
    } else {
      startPos.copy(panel.group.position);
      fromQ.copy(panel.group.quaternion);
      fromW = panel.width;
    }

    const startAngle = Math.atan2(startPos.x - vrmOrigin.x, startPos.z - vrmOrigin.z);
    const sideAngle = Math.atan2(sideWorld.x - vrmOrigin.x, sideWorld.z - vrmOrigin.z);
    const startRingPos = ringPoint(
      placement.orbitRadius,
      placement.restHipsY,
      startAngle,
      vrmOrigin,
      new THREE.Vector3(),
    );
    slot.pullSlide = {
      startAngle,
      deltaAngle: wrapAngle(sideAngle - startAngle),
      startLift: startPos.clone().sub(startRingPos),
      fromQ,
      fromW,
    };
    slot.mode = "pull-approach";
  }

  function executeCommands(commands: SequenceCommand[]): void {
    for (const cmd of commands) {
      if (cmd.type === "returnPanel") {
        tapReleaseRemainingS = 0;
        const slot = slotByKind.get(cmd.kind);
        if (slot) {
          if (activeSlot === slot) activeSlot = null;
          if (slot.mode !== "orbit") startReturnFlight(slot);
        }
        continue;
      }

      if (cmd.type === "finish") {
        // Ramp arm IK down over the release fade when transitioning from tap to holding; otherwise release at once.
        if (
          cmd.id === "tool_tap" &&
          sequence.state().phase === "holding" &&
          (cmd.fadeMs ?? 0) > 0
        ) {
          tapReleaseDurationS = (cmd.fadeMs ?? 300) / 1000;
          tapReleaseRemainingS = tapReleaseDurationS;
        } else {
          tapReleaseRemainingS = 0;
        }
        motion.finishMotion(cmd.id, cmd.fadeMs);
        continue;
      }

      // cmd.type === "play"
      tapReleaseRemainingS = 0;
      if (cmd.id === "tool_pull") {
        const targetKind = sequence.state().inHand;
        if (targetKind) beginPullSlide(targetKind);
      } else if (cmd.id === "tool_push" && activeSlot) {
        activeSlot.mode = "front";
      }
      if (cmd.id !== "tool_tap") prevTapFrame = -1;

      motion.playMotion({ id: cmd.id, fade_ms: cmd.fadeMs });
      // Controller ignored or held posture suppressed the tool clip: release immediately and wait for stable.
      if (motion.current()?.id !== cmd.id) {
        const followUp = sequence.onClipIgnored();
        if (followUp.length > 0) executeCommands(followUp);
        return;
      }
    }
  }

  function syncPresentationVisuals(next: ToolPanelsPresentation | null): void {
    if (next === null || next.kinds.length === 0) {
      tapReleaseRemainingS = 0;
      const anyVisible = slots.some((s) => s.joined && s.joinProgress > 0);
      if (anyVisible && !exiting) {
        exiting = true;
        exitProgress = 1;
      } else if (!anyVisible) {
        exiting = false;
        exitProgress = 0;
        ringFade = 0;
        for (const s of slots) {
          s.joined = false;
          s.joinProgress = 0;
          s.mode = "orbit";
          s.pullSlide = null;
          s.flight = null;
        }
      }
      activeSlot = null;
      return;
    }

    const kindSet = new Set(next.kinds);
    if (exiting) {
      // Resume smoothly from each fading panel's current opacity instead of cutting to zero.
      const carryProgress = exitProgress;
      exiting = false;
      exitProgress = 0;
      ringFade = carryProgress;
      for (const s of slots) {
        if (s.joined && kindSet.has(s.kind)) {
          s.joinProgress = Math.min(s.joinProgress, carryProgress);
          if (s.mode !== "orbit") {
            s.mode = "orbit";
            s.pullSlide = null;
            s.flight = null;
          }
        } else {
          s.joined = false;
          s.joinProgress = 0;
          s.mode = "orbit";
          s.pullSlide = null;
          s.flight = null;
        }
      }
      activeSlot = null;
    }

    const failedSet = new Set(next.failed);
    for (const slot of slots) {
      const wantJoined = kindSet.has(slot.kind);
      if (wantJoined && !slot.joined) {
        slot.joined = true;
        slot.joinProgress = 0;
        slot.mode = "orbit";
        slot.pullSlide = null;
        slot.flight = null;
      } else if (!wantJoined && slot.joined) {
        slot.joined = false;
        slot.joinProgress = 0;
        slot.mode = "orbit";
        slot.pullSlide = null;
        slot.flight = null;
        if (activeSlot === slot) activeSlot = null;
      }
      const panel = panelOf(slot);
      if (panel && artKit) {
        artKit.setFailed(panel, failedSet.has(slot.kind));
        artKit.setMarked(panel, next.reducedMotion && next.held === slot.kind);
      }
    }
  }

  const stopMotionWatch = motion.onMotionChange((event) => {
    if (!currentVrm) return;
    // A frame hitch can skip past PULL_FRONT_FRAME; lock the pulled panel to front on pull finish.
    if (
      event.type === "ended" &&
      event.id === "tool_pull" &&
      event.reason === "finished" &&
      activeSlot
    ) {
      activeSlot.mode = "front";
      activeSlot.pullSlide = null;
    }
    const cmds = sequence.onMotionEvent(event);
    if (cmds.length > 0) executeCommands(cmds);
  });

  function currentClipFrame(clip: ToolClipId): number {
    if (motion.current()?.id !== clip) return 0;
    const time = motion.currentTime();
    if (time === null) return 0;
    if (clip === "tool_tap") {
      return (((time * CLIP_FPS) % TAP_FRAMES) + TAP_FRAMES) % TAP_FRAMES;
    }
    return time * CLIP_FPS;
  }

  function resetAllSlots(): void {
    exiting = false;
    exitProgress = 0;
    ringFade = 0;
    activeSlot = null;
    prevTapFrame = -1;
    tapReleaseRemainingS = 0;
    orbitAngle = REST_ORBIT_ANGLE;
    for (const s of slots) {
      s.joined = false;
      s.joinProgress = 0;
      s.mode = "orbit";
      s.pullSlide = null;
      s.flight = null;
    }
  }

  return {
    setPresentation(next) {
      presentation = next;
      if (!currentVrm) return;
      syncPresentationVisuals(next);
      const cmds = sequence.setPresentation(next);
      if (cmds.length > 0) executeCommands(cmds);
    },

    onVrmLoaded(vrm) {
      currentVrm = vrm;
      vrm.scene.updateMatrixWorld(true);
      chain = buildRightArmChain(vrm);
      const restHipsY =
        vrm.humanoid?.getNormalizedBoneNode("hips")?.getWorldPosition(new THREE.Vector3()).y ?? 1.0;
      placement = chain ? computeArmRelativePlacement(chain, restHipsY) : null;
      resetAllSlots();
      if (placement) buildVisuals(placement);
      if (presentation) {
        syncPresentationVisuals(presentation);
        // Wait for motion.onVrmLoaded to start the baseline motion before pulling.
        sequence.reset(true);
        sequence.setPresentation(presentation);
      }
    },

    onVrmDisposed() {
      setGazeWorldTarget(null);
      disposeVisuals();
      currentVrm = null;
      chain = null;
      placement = null;
      resetAllSlots();
      sequence.reset(presentation !== null);
    },

    step(ctx) {
      if (!currentVrm || !placement || !artKit) {
        setGazeWorldTarget(null);
        return;
      }

      const { dt } = ctx;
      const reduced = presentation?.reducedMotion ?? false;
      const seqState = sequence.state();

      // Advance ring cruise angle unless reduced motion; ring keeps turning while a panel is held.
      const anyJoined = slots.some((s) => s.joined);
      if (!reduced && (anyJoined || exiting)) {
        orbitAngle += RING_ANGULAR_SPEED * dt;
      }

      // Advance 200 ms leave and ring-open fades on cubic-bezier(0.22, 1, 0.36, 1).
      if (exiting) {
        exitProgress = Math.max(0, exitProgress - dt / SURFACE_FADE_S);
        if (exitProgress === 0) {
          exiting = false;
          ringFade = 0;
          for (const s of slots) {
            s.joined = false;
            s.joinProgress = 0;
            s.mode = "orbit";
            s.pullSlide = null;
            s.flight = null;
            const p = panelOf(s);
            if (p) {
              p.ripple = null;
              artKit.setFailed(p, false);
              artKit.setMarked(p, false);
            }
          }
        }
      } else if (anyJoined) {
        ringFade = Math.min(1, ringFade + dt / SURFACE_FADE_S);
      } else {
        ringFade = 0;
      }

      const globalAlpha = exiting ? surfaceEase(exitProgress) : 1;
      const ringAlpha = exiting ? surfaceEase(exitProgress) : surfaceEase(ringFade);

      vrmOrigin.copy(ctx.vrm.scene.position);
      frontWorld.copy(placement.frontSpot).add(vrmOrigin);
      sideWorld.copy(placement.sideCatch).add(vrmOrigin);

      const activeClip = seqState.clip;
      const frame = activeClip ? currentClipFrame(activeClip) : 0;

      // Advance active panel phases along pull / push keyframes.
      if (activeSlot && activeClip === "tool_pull") {
        if (activeSlot.mode === "pull-approach" && frame >= PULL_SIDE_FRAME) {
          activeSlot.mode = "pull-drag";
        }
        if (activeSlot.mode === "pull-drag" && frame >= PULL_FRONT_FRAME) {
          activeSlot.mode = "front";
        }
      } else if (activeSlot && activeClip === "tool_push") {
        if (activeSlot.mode === "front" && frame >= PUSH_DRAG_START_FRAME) {
          activeSlot.mode = "push-drag";
        }
        if (activeSlot.mode === "push-drag" && frame >= PUSH_RELEASE_FRAME) {
          const returning = activeSlot;
          activeSlot = null;
          startReturnFlight(returning);
        }
      }

      // Place each panel and update join opacity + scale (0.95 -> 1 unless reduced motion).
      const anyMarked = artKit.panels.some((p) => p.marked);
      for (const slot of slots) {
        const panel = artKit.byKind(slot.kind);
        const g = panel.group;

        if (slot.joined && !exiting && slot.joinProgress < 1) {
          slot.joinProgress = Math.min(1, slot.joinProgress + dt / SURFACE_FADE_S);
        }

        const easedJoin = surfaceEase(slot.joinProgress);
        const joinScale = reduced ? 1 : 0.95 + 0.05 * easedJoin;

        if (slot.mode === "flight" && slot.flight) {
          const fl = slot.flight;
          fl.t += dt;
          const k = clamp01(fl.t / fl.dur);
          const e = easeOut(k);
          const delta = fl.delta0 + (orbitAngle - fl.orbit0);
          ringPoint(placement.orbitRadius, placement.restHipsY, fl.startAngle, vrmOrigin, tmpPos);
          const lift = fl.from.clone().sub(tmpPos);
          ringPoint(
            placement.orbitRadius,
            placement.restHipsY,
            fl.startAngle + delta * e,
            vrmOrigin,
            g.position,
          ).addScaledVector(lift, 1 - e);
          outwardQuat(g.position, vrmOrigin, camera.position, tmpQuat);
          g.quaternion.copy(fl.fromQ).slerp(tmpQuat, e);
          artKit.setPanelWidth(
            panel,
            THREE.MathUtils.lerp(fl.fromW, placement.orbitPanelW, e),
            joinScale,
          );
          if (k >= 1) {
            slot.flight = null;
            slot.mode = "orbit";
          }
        } else if (slot.mode === "pull-approach" && slot.pullSlide) {
          // Only the pulled panel slides along the ring to her side; the ring keeps its own cruise speed.
          const sl = slot.pullSlide;
          const u = easeInOut(clamp01(frame / PULL_SIDE_FRAME));
          const angle = sl.startAngle + sl.deltaAngle * u;
          const sideAngle = sl.startAngle + sl.deltaAngle;
          ringPoint(placement.orbitRadius, placement.restHipsY, sideAngle, vrmOrigin, sideRingPos);
          sideLift.copy(sideWorld).sub(sideRingPos);
          ringPoint(placement.orbitRadius, placement.restHipsY, angle, vrmOrigin, g.position)
            .addScaledVector(sl.startLift, 1 - u)
            .addScaledVector(sideLift, u);
          g.quaternion.copy(sl.fromQ).slerp(placement.sidePanelQuat, u);
          artKit.setPanelWidth(
            panel,
            THREE.MathUtils.lerp(sl.fromW, placement.orbitPanelW, u),
            joinScale,
          );
        } else if (slot.mode === "pull-drag") {
          const u = easeInOut(
            clamp01((frame - PULL_SIDE_FRAME) / (PULL_FRONT_FRAME - PULL_SIDE_FRAME)),
          );
          g.position.lerpVectors(sideWorld, frontWorld, u);
          g.quaternion.copy(placement.sidePanelQuat).slerp(placement.frontPanelQuat, u);
          artKit.setPanelWidth(
            panel,
            THREE.MathUtils.lerp(placement.orbitPanelW, placement.activePanelW, u),
            joinScale,
          );
        } else if (slot.mode === "front") {
          g.position.copy(frontWorld);
          g.quaternion.copy(placement.frontPanelQuat);
          artKit.setPanelWidth(panel, placement.activePanelW, joinScale);
        } else if (slot.mode === "push-drag") {
          const u = easeInOut(
            clamp01((frame - PUSH_DRAG_START_FRAME) / (PUSH_RELEASE_FRAME - PUSH_DRAG_START_FRAME)),
          );
          g.position.lerpVectors(frontWorld, sideWorld, u);
          g.quaternion.copy(placement.frontPanelQuat).slerp(placement.sidePanelQuat, u);
          artKit.setPanelWidth(
            panel,
            THREE.MathUtils.lerp(placement.activePanelW, placement.orbitPanelW, u),
            joinScale,
          );
        } else {
          ringPoint(
            placement.orbitRadius,
            placement.restHipsY,
            orbitAngle + slot.slotOffset,
            vrmOrigin,
            g.position,
          );
          outwardQuat(g.position, vrmOrigin, camera.position, g.quaternion);
          const w = panel.marked ? placement.orbitPanelW * 1.18 : placement.orbitPanelW;
          artKit.setPanelWidth(panel, w, joinScale);
        }

        g.updateMatrixWorld(true);

        const isActive = slot === activeSlot;
        let baseAlpha = isActive ? 0.96 : 0.9;
        if (panel.marked) baseAlpha = 0.99;
        else if (anyMarked) baseAlpha = 0.72;
        const alpha = slot.joined ? baseAlpha * globalAlpha * easedJoin : 0;
        panel.material.opacity = alpha;
        g.visible = alpha > 0.012;
      }

      // Position and fade the under-stroke ring line.
      ringGroup.position.set(vrmOrigin.x, vrmOrigin.y + placement.restHipsY, vrmOrigin.z);
      const showRing = ringAlpha > 0.012 && (anyJoined || exiting);
      ringGroup.visible = showRing;
      if (ringUnderMat && ringMainMat) {
        ringUnderMat.opacity = 0.62 * ringAlpha;
        ringMainMat.opacity = 0.78 * ringAlpha;
      }

      // Tick active tap ripples.
      artKit.tick(dt);

      // Apply right-arm two-bone IK correction through boneOffsets so it restores after the frame.
      const heldPanel = activeSlot ? artKit.byKind(activeSlot.kind) : null;
      if (chain && !reduced && activeClip && motion.current()?.id === activeClip) {
        const ikW = armIkWeight(activeClip, frame);
        const projW = heldPanel ? planeProjectionWeight(activeClip, frame) : 0;
        if (ikW > 1e-4) {
          ctx.vrm.scene.updateMatrixWorld(true);
          fingertipWorld(chain, clipTip);
          targetTip.copy(clipTip);
          if (heldPanel && projW > 1e-4) {
            panelNormal.set(0, 0, 1).applyQuaternion(heldPanel.group.quaternion).normalize();
            const signed = tmpPos.copy(clipTip).sub(heldPanel.group.position).dot(panelNormal);
            projectedTip.copy(clipTip).addScaledVector(panelNormal, -signed);
            targetTip.lerp(projectedTip, projW);
          }
          const deltas = correctArmToTip(chain, targetTip, ikW);
          addRotation(chain.upper, deltas.upper);
          addRotation(chain.lower, deltas.lower);
          addRotation(chain.hand, deltas.hand);
          chain.upper.updateWorldMatrix(false, true);
        }

        // Fire tap ripple and notify sequence when tool_tap crosses a contact frame.
        if (activeClip === "tool_tap" && heldPanel) {
          const curr = frame;
          if (prevTapFrame >= 0) {
            let contacted = false;
            for (const cf of TAP_CONTACT_FRAMES) {
              if (crossedFrame(prevTapFrame, curr, cf, TAP_FRAMES)) {
                const tipW = fingertipWorld(chain, tmpPos);
                const local = heldPanel.group.worldToLocal(tipW.clone());
                artKit.tap(heldPanel, local.x, local.y);
                contacted = true;
              }
            }
            if (contacted) {
              const cmds = sequence.onTapContact();
              if (cmds.length > 0) executeCommands(cmds);
            }
          }
          prevTapFrame = curr;
        } else {
          prevTapFrame = -1;
        }
      } else if (chain && !reduced && !exiting && heldPanel && tapReleaseRemainingS > 0) {
        tapReleaseRemainingS = Math.max(0, tapReleaseRemainingS - dt);
        const releaseWeight = easeInOut(clamp01(tapReleaseRemainingS / tapReleaseDurationS));
        if (releaseWeight > 1e-4) {
          ctx.vrm.scene.updateMatrixWorld(true);
          fingertipWorld(chain, clipTip);
          panelNormal.set(0, 0, 1).applyQuaternion(heldPanel.group.quaternion).normalize();
          const signed = tmpPos.copy(clipTip).sub(heldPanel.group.position).dot(panelNormal);
          projectedTip.copy(clipTip).addScaledVector(panelNormal, -signed);
          targetTip.copy(clipTip).lerp(projectedTip, releaseWeight);
          const deltas = correctArmToTip(chain, targetTip, releaseWeight);
          addRotation(chain.upper, deltas.upper);
          addRotation(chain.lower, deltas.lower);
          addRotation(chain.hand, deltas.hand);
          chain.upper.updateWorldMatrix(false, true);
        }
        prevTapFrame = -1;
      } else {
        prevTapFrame = -1;
      }

      // Panel gaze runs right after this participant: look at the held panel's centre while held.
      const latestSeq = sequence.state();
      const gazeAtPanel =
        !reduced &&
        !exiting &&
        heldPanel?.group.visible === true &&
        (latestSeq.phase === "pulling" ||
          latestSeq.phase === "tapping" ||
          latestSeq.phase === "holding");
      setGazeWorldTarget(gazeAtPanel && heldPanel ? heldPanel.group.position : null);
    },

    isConverging() {
      // A steady turning ring stays at IDLE_FPS; only joins, leaves, slides, clips and ripples wake full rate.
      if (exiting && exitProgress > 0) return true;
      if (tapReleaseRemainingS > 0) return true;
      if (sequence.state().clip !== null) return true;
      if (artKit?.hasActiveRipple()) return true;
      for (const s of slots) {
        if (s.joined && s.joinProgress < 1) return true;
        if (
          s.mode === "pull-approach" ||
          s.mode === "pull-drag" ||
          s.mode === "push-drag" ||
          s.mode === "flight"
        ) {
          return true;
        }
      }
      return false;
    },

    dispose() {
      stopMotionWatch();
      stopThemeWatch();
      setGazeWorldTarget(null);
      disposeVisuals();
      currentVrm = null;
      chain = null;
      placement = null;
    },
  };
}
