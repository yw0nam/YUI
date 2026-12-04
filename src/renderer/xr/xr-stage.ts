/** The XR viewer's stage: a WebXR three.js scene that renders the VRM over passthrough. */
import { type VRM, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { VRMAnimationLoaderPlugin } from "@pixiv/three-vrm-animation";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { ARButton } from "three/addons/webxr/ARButton.js";
import type { EmotionRegistry, MotionRegistry } from "../../contract";
import type { Logger } from "../../logger";
import { createEmotionCrossfade } from "../expression/emotion-crossfade";
import type { RenderEmotionSignal } from "../expression/emotion-resolver";
import { createMouthLipsync } from "../expression/mouth-lipsync";
import { SEAT_DROP_DEFAULT } from "../geometry/probe/perch-geometry";
import { createClipLibrary } from "../motion/clip/clip-library";
import { createGrounding } from "../motion/grounding/grounding";
import type { RenderMotionSignal } from "../motion/playback/motion-controller";
import { createMotionPlayback } from "../motion/playback/motion-playback";
import { prepareVrm } from "../vrm-loading";

/** The stroll pose `renderer` cannot import from `ambient`; structural twin of `StrollPose`. */
export interface XrPose {
  x: number;
  z: number;
  /** Rotation about +Y; yaw 0 faces +Z. */
  yaw: number;
}

export interface XrStage {
  loadVRM(url: string): Promise<void>;
  enterButton(): HTMLElement;
  onFrame(
    fn: (frame: XRFrame | null, refSpace: XRReferenceSpace | null, dtMs: number) => void,
  ): () => void;
  onSessionEnd(fn: () => void): () => void;
  setPose(pose: XrPose, y: number): void;
  sitOn(seatY: number | null): void;
  setVisible(visible: boolean): void;
  hipsWorldY(): number | null;
  playMotion(signal: RenderMotionSignal | null): void;
  setEmotion(signal: RenderEmotionSignal | null): void;
  easeEmotionToNeutral(durationMs?: number): void;
  setMouthOpen(value: number): void;
  stopMouth(): void;
  releaseKeptMotion(): void;
  currentMotionId(): string | null;
  headFloorPosition(): { x: number; z: number } | null;
  dispose(): void;
}

export function createXrStage(deps: {
  mount: HTMLElement;
  motionRegistry: MotionRegistry;
  emotionRegistry: EmotionRegistry;
  log: Logger;
}): XrStage {
  const { mount, log } = deps;

  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.xr.enabled = true;
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.01, 20);
  camera.position.set(0, 1.5, 2.5);

  const world = new THREE.Group();
  scene.add(world);

  const dir = new THREE.DirectionalLight(0xffffff, Math.PI);
  dir.position.set(1, 1, 1).normalize();
  scene.add(dir);
  scene.add(new THREE.AmbientLight(0xffffff, Math.PI * 0.3));

  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  loader.register((parser) => new VRMAnimationLoaderPlugin(parser));

  // As a reactive clip the stroll alone decides when she sits; a later fed clip cannot pin the pose.
  const viewerRegistry: MotionRegistry = {
    ...deps.motionRegistry,
    xr_sit: { ...deps.motionRegistry.window_sit, kind: "reactive" },
  };
  const clips = createClipLibrary({ loader, getRegistry: () => viewerRegistry, log });
  const motion = createMotionPlayback({
    clips,
    registry: viewerRegistry,
    heldPosture: () => null,
    log,
  });

  let currentVrm: VRM | undefined;
  let elapsedMs = 0;
  let floorY = 0;
  let seatY: number | null = null;
  let visible = false;

  const emotion = createEmotionCrossfade({
    getVrm: () => currentVrm,
    getElapsedMs: () => elapsedMs,
    registry: deps.emotionRegistry,
    log,
  });
  const mouth = createMouthLipsync();
  const grounding = createGrounding({
    groundedWeight: () => motion.groundedWeight(),
    perchOffsetY: () => 0,
    log,
  });

  const clock = new THREE.Clock();
  const hipsPosition = new THREE.Vector3();
  const eyePosition = new THREE.Vector3();
  const frameHooks = new Set<
    (frame: XRFrame | null, refSpace: XRReferenceSpace | null, dtMs: number) => void
  >();
  const sessionEndHooks = new Set<() => void>();
  const handleSessionEnd = (): void => {
    for (const fn of sessionEndHooks) fn();
  };
  renderer.xr.addEventListener("sessionend", handleSessionEnd);

  function resize(): void {
    const width = mount.clientWidth || 1;
    const height = mount.clientHeight || 1;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  resize();
  window.addEventListener("resize", resize);

  function hipsBone() {
    return currentVrm?.humanoid?.getNormalizedBoneNode("hips") ?? null;
  }

  function applySeat(): void {
    if (!currentVrm) return;
    if (seatY === null) {
      world.position.y = floorY;
      return;
    }
    const bone = hipsBone();
    if (!bone) return;
    world.updateMatrixWorld(true);
    bone.getWorldPosition(hipsPosition);
    world.position.y = seatY + SEAT_DROP_DEFAULT - (hipsPosition.y - world.position.y);
  }

  function loop(): void {
    const dt = clock.getDelta();
    const vrm = currentVrm;
    if (vrm) {
      elapsedMs += dt * 1000;
      vrm.scene.visible = visible;
      motion.step({ dt });
      grounding.step({ vrm, dt, elapsed: elapsedMs / 1000 });
      applySeat();
      emotion.step(dt);
      if (vrm.expressionManager) mouth.step(dt, vrm.expressionManager);
      vrm.update(dt);
    }
    renderer.render(scene, camera);
    // getFrame() reports null outside a session even though its type says otherwise.
    const frame = renderer.xr.getFrame() ?? null;
    const refSpace = renderer.xr.getReferenceSpace();
    for (const fn of frameHooks) fn(frame, refSpace, dt * 1000);
  }
  renderer.setAnimationLoop(loop);

  function disposeCurrent(): void {
    motion.onVrmDisposed();
    clips.onVrmDisposed();
    emotion.reset();
    grounding.onVrmDisposed?.();
    if (currentVrm) {
      world.remove(currentVrm.scene);
      VRMUtils.deepDispose(currentVrm.scene);
      currentVrm = undefined;
    }
  }

  async function loadVRM(url: string): Promise<void> {
    const gltf = await loader.loadAsync(url);
    const vrm = prepareVrm(gltf);
    disposeCurrent();
    currentVrm = vrm;
    vrm.scene.visible = visible;
    world.add(vrm.scene);
    grounding.onVrmLoaded?.(vrm);
    emotion.onVrmLoaded();
    clips.onVrmLoaded(vrm);
    motion.onVrmLoaded(vrm);
  }

  return {
    loadVRM,
    enterButton() {
      return ARButton.createButton(renderer, {
        requiredFeatures: ["plane-detection", "local-floor"],
      });
    },
    onFrame(fn) {
      frameHooks.add(fn);
      return () => {
        frameHooks.delete(fn);
      };
    },
    onSessionEnd(fn) {
      sessionEndHooks.add(fn);
      return () => {
        sessionEndHooks.delete(fn);
      };
    },
    setPose(pose, y) {
      floorY = y;
      world.position.set(pose.x, y, pose.z);
      world.rotation.y = pose.yaw;
    },
    sitOn(nextSeatY) {
      seatY = nextSeatY;
    },
    setVisible(nextVisible) {
      visible = nextVisible;
      if (currentVrm) currentVrm.scene.visible = visible;
    },
    hipsWorldY() {
      const bone = hipsBone();
      if (!bone) return null;
      world.updateMatrixWorld(true);
      bone.getWorldPosition(hipsPosition);
      return hipsPosition.y;
    },
    playMotion: motion.playMotion,
    setEmotion: emotion.setEmotion,
    easeEmotionToNeutral: emotion.easeToNeutral,
    setMouthOpen: mouth.setOpen,
    stopMouth: mouth.stop,
    releaseKeptMotion: motion.releaseKept,
    currentMotionId() {
      return motion.current()?.id ?? null;
    },
    headFloorPosition() {
      if (!renderer.xr.isPresenting) return null;
      renderer.xr.getCamera().getWorldPosition(eyePosition);
      return { x: eyePosition.x, z: eyePosition.z };
    },
    dispose() {
      renderer.setAnimationLoop(null);
      renderer.xr.removeEventListener("sessionend", handleSessionEnd);
      window.removeEventListener("resize", resize);
      disposeCurrent();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
