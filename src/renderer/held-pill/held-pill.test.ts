// @vitest-environment jsdom
/** Tests for src/renderer/held-pill/held-pill.ts covering beats, labels, mirror roll, drop and clear. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RenderMotionSignal, ResolvedMotion } from "../motion/playback/motion-controller";
import type { MotionChangeEvent, MotionClaim } from "../motion/playback/motion-playback";
import { createHeldPill, type HeldPillParticipant } from "./held-pill";
import type { HeldPillEvent } from "./presentation";

function makeVrmRig(): {
  vrm: VRM;
  leftHand: THREE.Object3D;
  rightHand: THREE.Object3D;
} {
  const scene = new THREE.Group();
  const leftHand = new THREE.Object3D();
  leftHand.position.set(0.12, 1.15, 0.24);
  const rightHand = new THREE.Object3D();
  rightHand.position.set(-0.1, 1.12, 0.22);
  scene.add(leftHand, rightHand);
  scene.updateMatrixWorld(true);

  const bones: Record<string, THREE.Object3D> = { leftHand, rightHand };
  const vrm = {
    scene,
    humanoid: { getNormalizedBoneNode: (name: string) => bones[name] ?? null },
  } as unknown as VRM;
  return { vrm, leftHand, rightHand };
}

function resolvedOf(id: string): ResolvedMotion {
  return {
    id,
    vrma_path: `/motions/${id}.vrma`,
    loop: id === "idle",
    cycle: false,
    pingpong: false,
    loop_reps: 0,
    speed: 1,
    fade_ms: 200,
    kind: id === "idle" ? "ambient" : "oneshot",
    priority: id === "idle" ? 0 : 70,
    interrupt_policy: "replace",
    root_lock_y: false,
    root_keep_xz: true,
    grounded: true,
    mirror: false,
    transient: false,
  };
}

function makeFakeMotion() {
  const listeners = new Set<(event: MotionChangeEvent) => void>();
  let current: ResolvedMotion | null = resolvedOf("idle");
  let timeS: number | null = 0;
  let ignoreRequests = false;
  const played: RenderMotionSignal[] = [];
  const finished: string[] = [];

  const emit = (event: MotionChangeEvent): void => {
    for (const listener of [...listeners]) listener(event);
  };

  return {
    played,
    finished,
    setTime(nextTimeS: number | null) {
      timeS = nextTimeS;
    },
    setIgnoreRequests(ignore: boolean) {
      ignoreRequests = ignore;
    },
    replaceWith(id: string) {
      const prev = current?.id;
      current = resolvedOf(id);
      timeS = 0;
      if (prev) emit({ type: "ended", id: prev, reason: "replaced" });
      emit({ type: "started", motion: current });
    },
    finishCurrent() {
      const prev = current?.id;
      if (!prev) return;
      current = resolvedOf("idle");
      timeS = 0;
      emit({ type: "ended", id: prev, reason: "finished" });
      emit({ type: "started", motion: current });
    },
    port: {
      playMotion(signal: RenderMotionSignal | null): MotionClaim | null {
        if (!signal) return null;
        played.push({ ...signal });
        if (ignoreRequests) return null;
        const prev = current?.id;
        current = resolvedOf(signal.id);
        timeS = 0;
        if (prev) emit({ type: "ended", id: prev, reason: "replaced" });
        emit({ type: "started", motion: current });
        return { id: signal.id, isActive: () => current?.id === signal.id, release: () => false };
      },
      finishMotion(id: string) {
        finished.push(id);
        if (current?.id !== id) return;
        current = resolvedOf("idle");
        timeS = 0;
        emit({ type: "ended", id, reason: "finished" });
        emit({ type: "started", motion: current });
      },
      onMotionChange(listener: (event: MotionChangeEvent) => void) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      current: () => current,
      currentTime: () => timeS,
    },
  };
}

function createHarness(opts?: { takeDuration?: number | null; returnDuration?: number | null }) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 400 / 600, 0.05, 25);
  camera.position.set(0, 1.15, 2.5);
  camera.lookAt(0, 1.15, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);

  const motion = makeFakeMotion();
  const durations: Record<string, number | null> = {
    quit_take: opts?.takeDuration === undefined ? 2.97 : opts.takeDuration,
    quit_return: opts?.returnDuration === undefined ? 2.77 : opts.returnDuration,
  };
  const preloaded: string[] = [];
  const clips = {
    preload: vi.fn(async (id: string) => {
      preloaded.push(id);
    }),
    duration: vi.fn((id: string) => durations[id] ?? null),
  };

  const pill: HeldPillParticipant = createHeldPill({
    scene,
    camera,
    motion: motion.port,
    clips,
    mountWidth: () => 400,
    mountHeight: () => 600,
  });

  const events: HeldPillEvent[] = [];
  pill.on((event) => events.push(event));

  const rig = makeVrmRig();
  let elapsed = 0;
  const stepAt = (timeS: number, dt = 1 / 60): void => {
    motion.setTime(timeS);
    elapsed += dt;
    pill.step({ vrm: rig.vrm, dt, elapsed });
  };

  return { scene, camera, motion, clips, preloaded, pill, events, rig, stepAt };
}

function findPillMeshes(scene: THREE.Scene): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) meshes.push(obj);
  });
  return meshes;
}

describe("createHeldPill", () => {
  const drawnLabels: string[] = [];

  beforeEach(() => {
    drawnLabels.length = 0;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
      const target: Record<string, unknown> = {};
      return new Proxy(target, {
        get(obj, prop: string) {
          if (prop in obj) return obj[prop];
          if (prop === "fillText") {
            return (text: string) => {
              drawnLabels.push(text);
            };
          }
          if (prop === "measureText") {
            return (text: string) => ({ width: text.length * 40 });
          }
          return () => undefined;
        },
        set(obj, prop: string, value) {
          obj[prop] = value;
          return true;
        },
      }) as unknown as CanvasRenderingContext2D;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("emits contact at 33/30 s, at_chest at 56/30 s with screen bounds, and switches the pill label", () => {
    const h = createHarness();
    h.pill.onVrmLoaded?.(h.rig.vrm);

    expect(h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" })).toBe(
      true,
    );
    h.stepAt(32 / 30);
    h.stepAt(33 / 30);
    h.stepAt(45 / 30);
    h.stepAt(56 / 30);
    h.stepAt(70 / 30);

    expect(h.events.map((e) => e.beat)).toEqual(["contact", "at_chest"]);
    for (const event of h.events) {
      expect(event.rect).not.toBeNull();
      expect(event.rect!.width).toBeGreaterThan(10);
      expect(event.rect!.height).toBeGreaterThan(5);
      expect(event.rect!.x).toBeGreaterThan(0);
      expect(event.rect!.y).toBeGreaterThan(0);
    }
    expect(h.motion.played).toEqual([{ id: "quit_take", keep: true, mirror: false }]);
    expect(drawnLabels).toEqual(["Quit", "Quit?"]);
    h.pill.dispose();
  });

  it("emits release at 34/30 s, done on quit_return finished, and restores the label on put-back", () => {
    const h = createHarness();
    h.pill.onVrmLoaded?.(h.rig.vrm);
    h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
    h.stepAt(33 / 30);
    h.stepAt(56 / 30);

    expect(h.pill.set({ phase: "return", mirror: false, label: "Quit", heldLabel: "Quit?" })).toBe(
      true,
    );
    h.stepAt(33 / 30);
    h.stepAt(34 / 30);
    h.stepAt(38 / 30);
    h.motion.finishCurrent();

    expect(h.events.map((e) => ({ beat: e.beat, hasRect: e.rect !== null }))).toEqual([
      { beat: "contact", hasRect: true },
      { beat: "at_chest", hasRect: true },
      { beat: "release", hasRect: true },
      { beat: "done", hasRect: false },
    ]);
    expect(h.motion.played).toEqual([
      { id: "quit_take", keep: true, mirror: false },
      { id: "quit_return", mirror: false },
    ]);
    expect(drawnLabels).toEqual(["Quit", "Quit?", "Quit"]);
    const meshes = findPillMeshes(h.scene);
    expect(meshes).toHaveLength(1);
    expect(meshes[0]!.visible).toBe(false);
    h.pill.dispose();
  });

  it.each([
    ["no VRM is loaded", { loadVrm: false, takeDuration: 2.97, returnDuration: 2.77 }],
    ["quit_take duration is unknown", { loadVrm: true, takeDuration: null, returnDuration: 2.77 }],
    [
      "quit_return duration is unknown",
      { loadVrm: true, takeDuration: 2.97, returnDuration: null },
    ],
  ])("returns false and starts no clip when %s", (_label, cfg) => {
    const h = createHarness({
      takeDuration: cfg.takeDuration,
      returnDuration: cfg.returnDuration,
    });
    if (cfg.loadVrm) h.pill.onVrmLoaded?.(h.rig.vrm);

    const started = h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });

    expect(started).toBe(false);
    expect(h.motion.played).toEqual([]);
    h.pill.dispose();
  });

  it("flips the held pill roll sign when mirrored", () => {
    const holdRoll = (mirror: boolean): number => {
      const h = createHarness();
      h.pill.onVrmLoaded?.(h.rig.vrm);
      h.pill.set({ phase: "take", mirror, label: "Quit", heldLabel: "Quit?" });
      h.stepAt(33 / 30);
      h.stepAt(56 / 30);
      const meshes = findPillMeshes(h.scene);
      expect(meshes).toHaveLength(1);
      const roll = meshes[0]!.rotation.z;
      h.pill.dispose();
      return roll;
    };

    const unmirrored = holdRoll(false);
    const mirrored = holdRoll(true);

    expect(unmirrored).toBeCloseTo(0.42, 4);
    expect(mirrored).toBeCloseTo(-0.42, 4);
  });

  it.each([
    [
      "a foreign motion replacing quit_take",
      (h: ReturnType<typeof createHarness>) => {
        h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
        h.stepAt(33 / 30);
        h.stepAt(56 / 30);
        h.motion.replaceWith("happy");
      },
      ["contact", "at_chest", "dropped"],
    ],
    [
      "a foreign motion replacing quit_return",
      (h: ReturnType<typeof createHarness>) => {
        h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
        h.stepAt(33 / 30);
        h.stepAt(56 / 30);
        h.pill.set({ phase: "return", mirror: false, label: "Quit", heldLabel: "Quit?" });
        h.stepAt(10 / 30);
        h.motion.replaceWith("happy");
      },
      ["contact", "at_chest", "dropped"],
    ],
    [
      "VRM disposal while held",
      (h: ReturnType<typeof createHarness>) => {
        h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
        h.stepAt(33 / 30);
        h.stepAt(56 / 30);
        h.pill.onVrmDisposed?.();
      },
      ["contact", "at_chest", "dropped"],
    ],
  ])("hides the mesh and emits dropped on %s", (_label, drive, expectedBeats) => {
    const h = createHarness();
    h.pill.onVrmLoaded?.(h.rig.vrm);

    drive(h);

    expect(h.events.map((e) => e.beat)).toEqual(expectedBeats);
    expect(h.events.at(-1)?.rect).toBeNull();
    const meshes = findPillMeshes(h.scene);
    expect(meshes).toHaveLength(1);
    expect(meshes[0]!.visible).toBe(false);
    h.pill.dispose();
  });

  it("hides the mesh and emits nothing when cleared with null", () => {
    const h = createHarness();
    h.pill.onVrmLoaded?.(h.rig.vrm);
    h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
    h.stepAt(33 / 30);
    h.stepAt(56 / 30);

    const mesh = findPillMeshes(h.scene)[0];
    expect(mesh?.visible).toBe(true);

    h.pill.set(null);

    expect(mesh!.visible).toBe(false);
    expect(h.events.map((e) => e.beat)).toEqual(["contact", "at_chest"]);
    h.pill.dispose();
  });

  it("ends quit_take through finishMotion when cleared with null mid-take", () => {
    const h = createHarness();
    h.pill.onVrmLoaded?.(h.rig.vrm);
    h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
    h.stepAt(20 / 30);

    h.pill.set(null);

    expect(h.motion.finished).toEqual(["quit_take"]);
    expect(h.events).toEqual([]);
    h.pill.dispose();
  });
});
