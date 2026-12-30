/**
 * Renderer — three.js + @pixiv/three-vrm output layer.
 *
 * VRM loading + hotswap:
 *  - three.js scene/camera/light + rAF loop (vrm.update).
 *  - Load VRM via VRMLoaderPlugin, optimize with VRMUtils, transparent background (pet window).
 *  - Re-call loadVRM = hotswap (deepDispose old model, then replace).
 *
 * applyDirective: routes ControlEnvelope emotion/motion channels to showFace/
 *   playMotion. Pure dispatch is ./apply-directive; the face it shows comes back as a lease.
 *
 * three-vrm 3.x official path (GLTFLoader.register(VRMLoaderPlugin) → gltf.userData.vrm,
 *   VRMUtils.removeUnnecessaryVertices/combineSkeletons/combineMorphs, deepDispose).
 */

import { type VRM, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { VRMAnimationLoaderPlugin } from "@pixiv/three-vrm-animation";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { MotionRegistry } from "../contract";
import { createLogger } from "../logger";
import { routeDirective } from "./apply-directive";
import { createArmchair } from "./armchair/armchair";
import { createCanvasSize } from "./camera/canvas-size";
import { clampPixelRatio, watchPixelRatio } from "./camera/pixel-ratio";
import { createCameraRig } from "./camera/rig";
import type { ViewWindow } from "./camera/view-window";
import { createEmotionCrossfade, type EmotionCrossfade } from "./expression/emotion-crossfade";
import { createFaceBlink } from "./expression/face-blink";
import { createFaceLeases } from "./expression/face-leases";
import { type CursorGaze, createCursorGaze } from "./expression/gaze/cursor-gaze";
import {
  createMouthLipsync,
  describeExpressions,
  MOUTH_EXPRESSION_KEY,
} from "./expression/mouth-lipsync";
import { createFrameLoop, type FrameLoop } from "./frame-loop";
import { type AlphaHitTest, createAlphaHitTest } from "./geometry/hit/alpha-hit-test";
import { clientToStage } from "./geometry/hit/stage-coords";
import { SEAT_DROP_DEFAULT } from "./geometry/probe/perch-geometry";
import { createScreenProbes } from "./geometry/probe/screen-probes";
import { createHeldNotepad } from "./held-notepad/held-notepad";
import { createHeldPill } from "./held-pill/held-pill";
import { createLanding } from "./landing";
import { createBoneOffsets } from "./motion/bone-offsets/bone-offsets";
import { createClipLibrary } from "./motion/clip/clip-library";
import { createGrounding } from "./motion/grounding/grounding";
import { createBottomEdgeIk } from "./motion/ik/bottom-edge-ik";
import { DEFAULT_FADE_MS } from "./motion/playback/motion-controller";
import { createMotionPlayback } from "./motion/playback/motion-playback";
import { pinnedPosture } from "./motion/playback/perch-hold";
import { createRootYaw } from "./motion/yaw/root-yaw";
import { createMouthTape } from "./mouth-tape/mouth-tape";
import { createPinController, type PinController } from "./pin-controller";
import { renderPortrait } from "./portrait/portrait";
import { cutPose } from "./pose-cut";
import { createReactionMarks } from "./reaction-marks/reaction-marks";
import { sceneLights } from "./scene-lights";
import { SEATED_TOOL_CLIP_IDS, TOOL_PANELS_LAYER } from "./tool-panels/presentation";
import { createDocumentThemeSource } from "./tool-panels/theme";
import { createToolPanelsParticipant } from "./tool-panels/tool-panels";
import type { BoneOffsetFn, Renderer, RendererOptions, TickFn, VrmLoadResult } from "./types";
import { prepareVrm, readVrmMetaName } from "./vrm-loading";
import { buildVrmParticipants, notifyVrmDisposed, notifyVrmLoaded } from "./vrm-participant";

const log = createLogger("renderer");

/**
 * Seat drop below the hip bone (world units) for the window-sit perch.
 * Tunable: the seat-contact point sits this far below the hip joint.
 */
const SEAT_DROP = SEAT_DROP_DEFAULT;

export type {
  ArmchairEvent,
  ArmchairPresentation,
  ArmchairRest,
} from "./armchair/presentation";
export type { RenderEmotionSignal } from "./expression/emotion-resolver";
export type { AttentionPhase } from "./expression/gaze/attention";
export { downPitchSign } from "./expression/gaze/bone-pitch";
export type { MouthLipsync } from "./expression/mouth-lipsync";
export { NOTEPAD_CLIP_IDS } from "./held-notepad/presentation";
export { HELD_PILL_CLIP_IDS } from "./held-pill/presentation";
export type { RenderMotionSignal } from "./motion/playback/motion-controller";
export type { MotionChangeEvent, MotionClaim } from "./motion/playback/motion-playback";
export type { Hand, ToolPanelOutcome, ToolPanelsPresentation } from "./tool-panels/presentation";
export type {
  BoneOffsetFn,
  FaceLease,
  HeldPillEvent,
  HeldPillPresentation,
  Renderer,
  RendererOptions,
  TickContext,
  TickFn,
  VrmLoadResult,
} from "./types";

export function createRenderer(options: RendererOptions): Renderer {
  const { mount } = options;

  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(clampPixelRatio(window.devicePixelRatio));
  renderer.setClearColor(0x000000, 0); // transparent background — character only in pet window.
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();

  // Placeholder pose held until the configured framing arrives and a model box exists;
  // rig.fit then overrides position and fov from that box.
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  camera.layers.enable(TOOL_PANELS_LAYER);
  camera.position.set(0, 1.3, 1.6);
  camera.lookAt(new THREE.Vector3(0, 1.3, 0));

  // Fit-to-bounds state: full-body framing recomputed on load/swap/resize.
  let modelBox: THREE.Box3 | undefined;

  // Owns both pin state machines, the scene x/z apply, and the perch offset the grounding writes.
  const pins: PinController = createPinController({
    log,
    mountWidth: () => mount.clientWidth || 1,
    mountHeight: () => mount.clientHeight || 1,
    viewWindow: () => rig.viewWindow(),
  });
  const probes = createScreenProbes({
    camera,
    getVrm: () => currentVrm,
    getModelBox: () => modelBox,
    mountWidth: () => mount.clientWidth || 1,
    mountHeight: () => mount.clientHeight || 1,
    hipsBone: () => pins.hipsBone(),
    seatDrop: SEAT_DROP,
    cameraAt: (aspect, k) => rig.cameraAt(aspect, k),
  });
  const rig = createCameraRig({
    camera,
    framing: options.framing ?? null,
    getModelBox: () => modelBox,
    isPerched: () => pins.isPerched(),
  });

  for (const light of sceneLights()) scene.add(light);

  // GLTFLoader loads both VRM/VRMA (three-vrm-animation official example).
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  loader.register((parser) => new VRMAnimationLoaderPlugin(parser));
  let currentVrm: VRM | undefined;

  // ── Motion playback state ──────────────────────────────────────────────
  // Live motion registry — the clip library reads it through getRegistry.
  let motionRegistry: MotionRegistry | undefined = options.motionRegistry;
  const clips = createClipLibrary({ loader, getRegistry: () => motionRegistry, log });
  const heldPosture = () => pinnedPosture(pins, SEATED_TOOL_CLIP_IDS) ?? armchair.heldPosture();
  const motion = createMotionPlayback({
    clips,
    registry: motionRegistry,
    heldPosture,
    log,
  });

  // ── Lipsync state ──────────────────────────────────────────────────────
  // Mouth (`aa`) is lipsync-only — separate from ambient/emotion. Applied each frame via lerp in same
  // update path as emotion crossfade (before vrm.update).
  const mouth = createMouthLipsync();

  // ── Per-pixel alpha hit-test ──────────────────────────────────────────
  // Owns its own low-res silhouette grab + sampling; re-rendered in the rAF loop.
  const alphaHitTest: AlphaHitTest = createAlphaHitTest({
    renderer,
    scene,
    camera,
    isVrmLoaded: () => currentVrm != null,
    mountWidth: () => mount.clientWidth || 1,
    mountHeight: () => mount.clientHeight || 1,
    threshold: options.hitTestThreshold ?? null,
    excludeLayers: [TOOL_PANELS_LAYER],
    log,
  });

  const boneOffsets = createBoneOffsets();

  // ── Cursor gaze (head/eye tracking) ───────────────────────────────────
  // Owns the damped gaze state + head/neck/lookAt apply; steps each frame in the rAF loop.
  const gazeShiftHooks = new Set<() => void>();
  const attentionNodHooks = new Set<() => void>();
  const gaze: CursorGaze = createCursorGaze({
    camera,
    getVrm: () => currentVrm,
    gaze: options.gaze ?? null,
    attention: null,
    addRotation: boneOffsets.add,
    log,
    mountWidth: () => mount.clientWidth || 1,
    mountHeight: () => mount.clientHeight || 1,
    onGazeShift: () => {
      for (const fn of gazeShiftHooks) {
        try {
          fn();
        } catch (err) {
          log.error("gaze_shift_hook_error", { error: String(err) });
        }
      }
    },
    onAttentionNod: () => {
      for (const fn of attentionNodHooks) {
        try {
          fn();
        } catch (err) {
          log.error("attention_nod_hook_error", { error: String(err) });
        }
      }
    },
  });

  const canvasSize = createCanvasSize({
    mount,
    setSize: (w, h) => renderer.setSize(w, h, false),
    resizeRig: rig.resize,
    draw: () => renderer.render(scene, camera),
  });
  // setPixelRatio resizes the drawing buffer itself.
  const stopPixelRatio = watchPixelRatio((ratio) => {
    const next = clampPixelRatio(ratio);
    if (next !== renderer.getPixelRatio()) {
      renderer.setPixelRatio(next);
      canvasSize.redraw();
    }
  });

  const tickHooks = new Set<TickFn>();
  const offsetHooks = new Set<BoneOffsetFn>();

  // ── Root yaw (ambient stroll facing) ──────────────────────────────────
  const rootYaw = createRootYaw({ getElapsedMs: () => frameLoop.elapsedMs() });

  // ── Emotion crossfade ─────────────────────────────────────────────────
  // Owns the in-flight crossfade + resolver + per-model has-expression predicate.
  const emotion: EmotionCrossfade = createEmotionCrossfade({
    getVrm: () => currentVrm,
    getElapsedMs: () => frameLoop.elapsedMs(),
    registry: options.emotionRegistry,
    log,
  });
  // Owns which face is held, the rest beneath it, and the face hold; the crossfade blends.
  const faces = createFaceLeases({ crossfade: emotion });
  // Sole writer of the lid expressions: blends the face's lids with Tier 1's ambient pulse.
  const faceBlink = createFaceBlink({
    getVrm: () => currentVrm,
    getElapsedMs: () => frameLoop.elapsedMs(),
    sampleFace: (now) => emotion.sampleAt(now),
  });

  // ── VrmParticipant unification ──────────────────────────────────────────
  // pins/grounding/gaze/emotion/mouth share the same per-frame lifecycle (adopt on load,
  // step before vrm.update, drop on dispose, report convergence) under mismatched
  // vocabularies (onVrmLoaded/onVrmDisposed/reset; step; isConverging/isFading/
  // openValue). buildVrmParticipants adapts each once here (not per frame, so the
  // per-frame step loop stays monomorphic) into the fixed order animate() already
  // ran them in: scene and bones (pins/grounding/gaze) before expression weights (emotion/mouth), all
  // before vrm.update. Order + adapter wiring is unit-tested in vrm-participant.test.ts.
  const grounding = createGrounding({
    groundedWeight: () => motion.groundedWeight(),
    perchOffsetY: () => pins.perchOffsetY(),
    log,
  });
  const theme = createDocumentThemeSource();
  const reactionMarks = createReactionMarks({
    scene,
    theme,
    mountWidth: () => mount.clientWidth || 1,
    mountHeight: () => mount.clientHeight || 1,
  });
  const toolPanels = createToolPanelsParticipant({
    scene,
    camera,
    motion,
    addRotation: boneOffsets.add,
    setGazeWorldTarget: gaze.setWorldTarget,
    expression: { showIfResting: faces.showIfResting },
    marks: reactionMarks.forToolPanels(),
    isSeated: () => heldPosture()?.posture === "sitting",
    theme,
    mountWidth: () => mount.clientWidth || 1,
    mountHeight: () => mount.clientHeight || 1,
  });
  const heldPill = createHeldPill({
    scene,
    camera,
    motion,
    clips,
    mountWidth: () => mount.clientWidth || 1,
    mountHeight: () => mount.clientHeight || 1,
    log,
  });
  const heldNotepad = createHeldNotepad({ scene, motion, clips });
  const armchair = createArmchair({
    scene,
    loader,
    motion,
    clips,
    marks: reactionMarks,
    addRotation: boneOffsets.add,
    expression: { showIfResting: faces.showIfResting },
    log,
  });
  const mouthTape = createMouthTape();
  const bottomEdgeIk = createBottomEdgeIk({
    camera,
    addRotation: boneOffsets.add,
    getMotionId: () => motion.current()?.id ?? null,
    getMotionTime: motion.currentTime,
  });
  const participants = buildVrmParticipants({
    pins,
    grounding,
    toolPanels,
    reactionMarks: reactionMarks.participant(camera),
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
  });

  const frameLoop: FrameLoop = createFrameLoop({
    participants,
    faceBlink,
    motion,
    rig,
    rootYaw,
    tickHooks,
    offsetHooks,
    boneOffsets,
    getVrm: () => currentVrm,
    render: () => {
      renderer.render(scene, camera);
      // Refresh the low-res alpha grab (offscreen render-target readback) for the
      // hit-test. Frame-gated; runs in the rAF turn right after the main render.
      alphaHitTest.refresh();
    },
    log,
  });
  frameLoop.start();

  function disposeCurrent(): void {
    motion.onVrmDisposed();
    clips.onVrmDisposed();
    faceBlink.reset();
    // Drop each participant's VRM-bound state (reset in-flight fade/bone refs/damped
    // state) so nothing carries to the next VRM or writes to the disposed one.
    notifyVrmDisposed(participants);
    if (currentVrm) {
      scene.remove(currentVrm.scene);
      VRMUtils.deepDispose(currentVrm.scene);
      currentVrm = undefined;
    }
    modelBox = undefined; // drop stale bounds so rig.fit no-ops until next load.
    alphaHitTest.clearGrab(); // stale silhouette can't outlive its VRM.
  }

  async function loadVRM(url: string, opts?: { portrait?: boolean }): Promise<VrmLoadResult> {
    const gltf = await loader.loadAsync(url);
    const vrm = prepareVrm(gltf);
    const portrait = opts?.portrait
      ? renderPortrait({ renderer, vrm, lights: sceneLights, log })
      : undefined;

    disposeCurrent(); // Hotswap: prepare new model fully, then release prior.
    rootYaw.onVrmLoaded(vrm);
    currentVrm = vrm;
    scene.add(vrm.scene);

    // Adopt the VRM: cache bones, claim lookAt, recompute the per-model emotion
    // predicate/resolver — each participant's own onVrmLoaded, in fixed order.
    notifyVrmLoaded(participants, vrm);
    clips.onVrmLoaded(vrm);

    // Full-body fit-to-bounds: measure in rest pose, before idle animates the arms.
    vrm.scene.updateWorldMatrix(true, true);
    modelBox = new THREE.Box3().setFromObject(vrm.scene);
    rig.fit();

    // observability: surface available expressions + whether the lipsync mouth key exists.
    const exprInfo = describeExpressions(currentVrm.expressionManager);
    log.info("vrm_loaded", {
      expressions: exprInfo.expressions,
      has_mouth: exprInfo.hasMouth,
    });
    if (!exprInfo.hasMouth) {
      log.warn("mouth_expression_missing", {
        key: MOUTH_EXPRESSION_KEY,
        expressions: exprInfo.expressions,
      });
    }

    motion.onVrmLoaded(vrm); // New mixer for this VRM; if a registry exists, auto-play idle ambient.

    const metaName = readVrmMetaName(vrm);
    return portrait === undefined ? { metaName } : { metaName, portrait };
  }

  function setViewWindow(next: ViewWindow | null): void {
    rig.setViewWindow(next);
    canvasSize.resize();
  }

  function resizeWith(
    framing: { viewWindow: ViewWindow | null; stageFraming?: number },
    resizeWindow: () => Promise<void>,
  ): Promise<void> {
    return canvasSize.resizeWith(() => {
      rig.setViewWindow(framing.viewWindow);
      if (framing.stageFraming !== undefined) rig.setStageFraming(framing.stageFraming);
    }, resizeWindow);
  }

  return {
    loadVRM,
    onTick(fn) {
      tickHooks.add(fn);
      return () => {
        tickHooks.delete(fn);
      };
    },
    onGazeShift(fn) {
      gazeShiftHooks.add(fn);
      return () => {
        gazeShiftHooks.delete(fn);
      };
    },
    onAttentionNod(fn) {
      attentionNodHooks.add(fn);
      return () => {
        attentionNodHooks.delete(fn);
      };
    },
    onBoneOffsets(fn) {
      offsetHooks.add(fn);
      return () => {
        offsetHooks.delete(fn);
      };
    },
    applyDirective(env) {
      return routeDirective(env, {
        showFace: faces.show,
        playMotion: motion.playMotion,
        showReactionMark: reactionMarks.showCue,
      });
    },
    showFace: faces.show,
    showFaceIfResting: faces.showIfResting,
    showFaceBeneath: faces.showBeneath,
    setRestingEmotion: faces.setRest,
    setFaceHoldMs: faces.setHoldMs,
    setMouthOpen(value) {
      mouth.setOpen(value);
    },
    stopMouth() {
      mouth.stop();
    },
    setAmbientBlink: faceBlink.setAmbient,
    playMotion: motion.playMotion,
    releaseKeptMotion: motion.releaseKept,
    endStateMotion: motion.endStateMotion,
    onMotionChange: motion.onMotionChange,
    getCurrentMotion() {
      const cur = motion.current();
      return cur
        ? { id: cur.id, vrma_path: cur.vrma_path, kind: cur.kind, transient: cur.transient }
        : null;
    },
    setMotionRegistry(registry) {
      motionRegistry = registry;
      motion.setRegistry(registry);
    },
    setIdleVariants: motion.setIdleVariants,
    setEmotionRegistry: faces.setRegistry,
    canResolveEmotion: emotion.canResolveEmotion,
    setFraming: rig.setFraming,
    setViewWindow,
    resizeWith,
    setFloorClipY(y) {
      renderer.clippingPlanes =
        y === null || !Number.isFinite(y) ? [] : [new THREE.Plane(new THREE.Vector3(0, 1, 0), -y)];
    },
    setZoom: rig.setZoom,
    setOrbit: rig.setOrbit,
    getCharacterAnchor: probes.getCharacterAnchor,
    getFrameFit: probes.getFrameFit,
    getFloorSeamShare: probes.getFloorSeamShare,
    setBottomEdgeGrip: bottomEdgeIk.setEnabled,
    setStageFraming: rig.setStageFraming,
    getCharacterWidthPx: probes.getCharacterWidthPx,
    hitTest(x, y) {
      const stage = clientToStage(x, y, canvasSize.rect());
      return alphaHitTest.hitTest(stage.x, stage.y);
    },
    getSilhouetteBounds() {
      const box = alphaHitTest.bounds();
      if (!box) return null;
      const rect = canvasSize.rect();
      return {
        left: box.left + rect.left,
        right: box.right + rect.left,
        top: box.top + rect.top,
        bottom: box.bottom + rect.top,
      };
    },
    setHitTestThreshold(threshold) {
      alphaHitTest.setThreshold(threshold);
    },
    getPerchProbe: probes.getPerchProbe,
    ...createLanding(renderer.domElement, () => probes.getPerchProbe()?.seatPx ?? null),
    getTapPoints: probes.getTapPoints,
    getHandAnchors: probes.getHandAnchors,
    setPerchTarget(target) {
      const changed = pins.setPerchTarget(target, { easeMs: DEFAULT_FADE_MS });
      if (!changed) return;
      if (target === null) {
        rig.startEase(); // ease the polar back to the stored free angle.
        motion.playMotion(null); // perch cleared — explicit return to idle baseline.
        return;
      }
      rig.startEase(); // ease the polar into the perched [60°,120°] band.
    },
    isPerched() {
      return pins.isPerched();
    },
    isSeated() {
      return heldPosture()?.posture === "sitting";
    },
    setPeekTarget(target, release) {
      const wasPeeking = pins.isPeeking();
      const accepted = pins.setPeekTarget(target, release);
      if (target === null && wasPeeking) motion.playMotion(null);
      return accepted;
    },
    cutPose() {
      return cutPose({ pins, armchair, rig, rootYaw, motion, frameLoop });
    },
    setBodyYaw(rad, easeMs) {
      rootYaw.setTarget(rad, easeMs);
    },
    getPxPerMetre: probes.getPxPerMetre,
    getMotionDuration: clips.duration,
    getMotionTravelY: clips.travelY,
    getMotionTravelAt: clips.travelAt,
    getCurrentMotionTime: motion.currentTime,
    preloadMotion: clips.preload,
    setIdleThrottleEnabled(enabled) {
      frameLoop.setIdleThrottleEnabled(enabled);
    },
    suspend() {
      frameLoop.suspend();
    },
    resume() {
      frameLoop.resume();
    },
    setGaze(next) {
      gaze.setConfig(next);
    },
    setGazeAversion(turn) {
      gaze.setAversion(turn);
    },
    setAttentionPhase(phase, held) {
      gaze.setAttentionPhase(phase, held);
    },
    setAttention(knobs) {
      gaze.setAttentionConfig(knobs);
    },
    setReducedMotion(reduced) {
      gaze.setReducedMotion(reduced);
      reactionMarks.setReducedMotion(reduced);
    },
    isAttentionActive() {
      return gaze.isAttentionActive();
    },
    setGazeEnabled(enabled) {
      gaze.setEnabled(enabled);
    },
    setGazeSaccades(enabled) {
      gaze.setSaccadesEnabled(enabled);
    },
    setGazeCursor(pos) {
      gaze.setCursorCss(pos && clientToStage(pos.x, pos.y, canvasSize.rect()));
    },
    setToolPanels: toolPanels.setPresentation,
    markToolPanelOutcome: toolPanels.markOutcome,
    showReactionMark: reactionMarks.showCue,
    setReactionMarksEnabled: reactionMarks.setEnabled,
    setReactionMarksHand: reactionMarks.setHand,
    setHeldPill: heldPill.set,
    onHeldPill: heldPill.on,
    setMouthTape: mouthTape.set,
    isMouthTaped: mouthTape.isOn,
    setArmchair: armchair.set,
    cutArmchair: armchair.cut,
    onArmchair: armchair.on,
    setNotepad: heldNotepad.set,
    isNotepadHeld: heldNotepad.isHeld,
    dispose() {
      frameLoop.dispose();
      stopPixelRatio();
      canvasSize.dispose();
      faces.dispose();
      disposeCurrent();
      toolPanels.dispose();
      reactionMarks.dispose();
      heldPill.dispose();
      heldNotepad.dispose();
      armchair.dispose();
      mouthTape.dispose();
      alphaHitTest.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
