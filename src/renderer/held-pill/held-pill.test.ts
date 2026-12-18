// @vitest-environment jsdom
/** Tests for src/renderer/held-pill/held-pill.ts covering beats, rects, re-entry, fade, yaw, drop and clear. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RenderMotionSignal, ResolvedMotion } from "../motion/playback/motion-controller";
import type { MotionChangeEvent, MotionClaim } from "../motion/playback/motion-playback";
import { createHeldPill, type HeldPillParticipant } from "./held-pill";
import type { HeldPillEvent, HeldPillRect } from "./presentation";

function makeVrmRig(): {
  vrm: VRM;
  leftHand: THREE.Object3D;
  rightHand: THREE.Object3D;
} {
  const scene = new THREE.Group();
  const leftHand = new THREE.Object3D();
  leftHand.position.set(0.1, 1.0, 0.538);
  const rightHand = new THREE.Object3D();
  rightHand.position.set(-0.1, 1.0, 0.538);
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
  let activeClaim: MotionClaim | null = null;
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
      activeClaim = null;
      if (prev) emit({ type: "ended", id: prev, reason: "replaced" });
      emit({ type: "started", motion: current });
    },
    finishCurrent() {
      const prev = current?.id;
      if (!prev) return;
      current = resolvedOf("idle");
      timeS = 0;
      activeClaim = null;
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
        const claim: MotionClaim = {
          id: signal.id,
          isActive: () => activeClaim === claim,
          release: () => false,
        };
        activeClaim = claim;
        if (prev) emit({ type: "ended", id: prev, reason: "replaced" });
        emit({ type: "started", motion: current });
        return activeClaim === claim ? claim : null;
      },
      finishMotion(id: string) {
        finished.push(id);
        if (current?.id !== id) return;
        current = resolvedOf("idle");
        timeS = 0;
        activeClaim = null;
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

function createHarness(opts?: {
  takeDuration?: number | null;
  returnDuration?: number | null;
  mountWidth?: () => number;
  mountHeight?: () => number;
}) {
  const scene = new THREE.Scene();
  // fov = 90 deg gives tan(45) = 1 so 1 m depth projects at exactly 300 px/m on a 400x600 mount.
  const camera = new THREE.PerspectiveCamera(90, 400 / 600, 0.05, 25);
  camera.position.set(0, 1.0, 1.5);
  camera.lookAt(0, 1.0, 0);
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
  const errors: Array<[string, Record<string, unknown> | undefined]> = [];
  const log = {
    error(event: string, fields?: Record<string, unknown>) {
      errors.push([event, fields]);
    },
  };

  const deps = {
    scene,
    camera,
    motion: motion.port,
    clips,
    mountWidth: opts?.mountWidth ?? (() => 400),
    mountHeight: opts?.mountHeight ?? (() => 600),
    log,
  };
  const pill: HeldPillParticipant = createHeldPill(deps);

  const events: HeldPillEvent[] = [];
  pill.on((event) => events.push(event));

  const rig = makeVrmRig();
  let elapsed = 0;
  const stepAt = (timeS: number, dt = 1 / 60): void => {
    motion.setTime(timeS);
    elapsed += dt;
    pill.step({ vrm: rig.vrm, dt, elapsed });
  };

  return { scene, camera, motion, clips, preloaded, errors, pill, events, rig, stepAt };
}

function findPillMeshes(scene: THREE.Scene): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) meshes.push(obj);
  });
  return meshes;
}

function nearRect(expected: HeldPillRect) {
  return {
    x: expect.closeTo(expected.x, 0),
    y: expect.closeTo(expected.y, 0),
    width: expect.closeTo(expected.width, 0),
    height: expect.closeTo(expected.height, 0),
  };
}

describe("createHeldPill", () => {
  const drawnLabels: string[] = [];

  beforeEach(() => {
    drawnLabels.length = 0;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => {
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
      });
    }) as never);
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

    expect(h.events).toEqual([
      { beat: "contact", rect: nearRect({ x: 158, y: 283.5, width: 84, height: 33 }) },
      { beat: "at_chest", rect: nearRect({ x: 154.89, y: 250.08, width: 90.16, height: 63.45 }) },
    ]);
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
    h.stepAt(10 / 30, 10 / 30);
    h.stepAt(33 / 30, 23 / 30);
    h.stepAt(34 / 30, 1 / 30);
    h.stepAt(38 / 30, 4 / 30);
    h.motion.finishCurrent();

    expect(h.events).toEqual([
      { beat: "contact", rect: nearRect({ x: 158, y: 283.5, width: 84, height: 33 }) },
      { beat: "at_chest", rect: nearRect({ x: 154.89, y: 250.08, width: 90.16, height: 63.45 }) },
      { beat: "release", rect: nearRect({ x: 156.34, y: 282.85, width: 87.32, height: 34.3 }) },
      { beat: "done", rect: null },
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
    [
      "no VRM is loaded",
      { loadVrm: false, takeDuration: 2.97, returnDuration: 2.77, ignoreMotion: false },
    ],
    [
      "quit_take duration is unknown",
      { loadVrm: true, takeDuration: null, returnDuration: 2.77, ignoreMotion: false },
    ],
    [
      "quit_return duration is unknown",
      { loadVrm: true, takeDuration: 2.97, returnDuration: null, ignoreMotion: false },
    ],
    [
      "playMotion returns null",
      { loadVrm: true, takeDuration: 2.97, returnDuration: 2.77, ignoreMotion: true },
    ],
  ])("returns false and starts no clip when %s", (_label, cfg) => {
    const h = createHarness({
      takeDuration: cfg.takeDuration,
      returnDuration: cfg.returnDuration,
    });
    if (cfg.loadVrm) h.pill.onVrmLoaded?.(h.rig.vrm);
    if (cfg.ignoreMotion) h.motion.setIgnoreRequests(true);

    const started = h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });

    expect(started).toBe(false);
    expect(h.pill.isConverging?.()).toBe(false);
    if (!cfg.ignoreMotion) expect(h.motion.played).toEqual([]);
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

    expect(unmirrored).toBeGreaterThan(0);
    expect(mirrored).toBeLessThan(0);
    expect(mirrored).toBeCloseTo(-unmirrored, 4);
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
      "quit_take finishing without a replace",
      (h: ReturnType<typeof createHarness>) => {
        h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
        h.stepAt(33 / 30);
        h.stepAt(56 / 30);
        h.motion.finishCurrent();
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

  it("ends quit_return through finishMotion and emits nothing when cleared with null during return", () => {
    const h = createHarness();
    h.pill.onVrmLoaded?.(h.rig.vrm);
    h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
    h.stepAt(33 / 30);
    h.stepAt(56 / 30);
    h.pill.set({ phase: "return", mirror: false, label: "Quit", heldLabel: "Quit?" });
    h.stepAt(10 / 30, 10 / 30);

    h.pill.set(null);

    expect(h.motion.finished).toEqual(["quit_return"]);
    expect(h.events.map((e) => e.beat)).toEqual(["contact", "at_chest"]);
    expect(findPillMeshes(h.scene)[0]!.visible).toBe(false);
    h.pill.dispose();
  });

  it("refuses a second set(take) while a take is active before or after contact", () => {
    const h = createHarness();
    h.pill.onVrmLoaded?.(h.rig.vrm);
    h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
    h.stepAt(10 / 30);

    expect(h.pill.set({ phase: "take", mirror: true, label: "Quit", heldLabel: "Quit?" })).toBe(
      false,
    );

    h.stepAt(33 / 30);
    expect(h.pill.set({ phase: "take", mirror: true, label: "Quit", heldLabel: "Quit?" })).toBe(
      false,
    );

    expect(h.motion.played).toEqual([{ id: "quit_take", keep: true, mirror: false }]);
    expect(h.events.map((e) => e.beat)).toEqual(["contact"]);
    h.pill.dispose();
  });

  it("refuses set(take) during return before release, and allows it after release without emitting dropped", () => {
    const h = createHarness();
    h.pill.onVrmLoaded?.(h.rig.vrm);
    h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
    h.stepAt(33 / 30);
    h.stepAt(56 / 30);
    h.pill.set({ phase: "return", mirror: false, label: "Quit", heldLabel: "Quit?" });
    h.stepAt(20 / 30, 20 / 30);

    expect(h.pill.set({ phase: "take", mirror: true, label: "Quit", heldLabel: "Quit?" })).toBe(
      false,
    );

    h.stepAt(34 / 30, 14 / 30);
    expect(h.pill.set({ phase: "take", mirror: true, label: "Quit", heldLabel: "Quit?" })).toBe(
      true,
    );

    expect(h.events.map((e) => e.beat)).toEqual(["contact", "at_chest", "release"]);
    expect(h.motion.played).toEqual([
      { id: "quit_take", keep: true, mirror: false },
      { id: "quit_return", mirror: false },
      { id: "quit_take", keep: true, mirror: true },
    ]);
    h.pill.dispose();
  });

  it("ignores set(return) before contact and ignores a second set(return) while already returning", () => {
    const h = createHarness();
    h.pill.onVrmLoaded?.(h.rig.vrm);
    h.pill.set({ phase: "take", mirror: true, label: "Quit", heldLabel: "Quit?" });
    h.stepAt(20 / 30);

    expect(h.pill.set({ phase: "return", mirror: false, label: "Quit", heldLabel: "Quit?" })).toBe(
      false,
    );

    h.stepAt(33 / 30);
    h.stepAt(56 / 30);
    expect(h.pill.set({ phase: "return", mirror: false, label: "Quit", heldLabel: "Quit?" })).toBe(
      true,
    );
    h.stepAt(34 / 30, 34 / 30);
    expect(h.pill.set({ phase: "return", mirror: false, label: "Quit", heldLabel: "Quit?" })).toBe(
      false,
    );
    h.stepAt(35 / 30, 1 / 30);

    expect(h.events.map((e) => e.beat)).toEqual(["contact", "at_chest", "release"]);
    expect(h.motion.played).toEqual([
      { id: "quit_take", keep: true, mirror: true },
      { id: "quit_return", mirror: true },
    ]);
    h.pill.dispose();
  });

  it("returns false and clears converging state when a listener replaces quit_take inside playMotion", () => {
    const h = createHarness();
    h.pill.onVrmLoaded?.(h.rig.vrm);
    h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
    h.stepAt(33 / 30);
    h.stepAt(56 / 30);
    h.pill.set({ phase: "return", mirror: false, label: "Quit", heldLabel: "Quit?" });
    h.stepAt(34 / 30, 34 / 30);

    const stop = h.motion.port.onMotionChange((ev) => {
      if (ev.type === "started" && ev.motion.id === "quit_take") h.motion.replaceWith("happy");
    });
    const started = h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
    stop();

    expect(started).toBe(false);
    expect(h.pill.isConverging?.()).toBe(false);
    h.pill.dispose();
  });

  it("drops the pill and hides the mesh when a beat rectangle cannot be projected", () => {
    let width = 400;
    const h = createHarness({ mountWidth: () => width });
    h.pill.onVrmLoaded?.(h.rig.vrm);
    h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });

    width = Number.NaN;
    h.stepAt(33 / 30);

    expect(h.events).toEqual([{ beat: "dropped", rect: null }]);
    expect(findPillMeshes(h.scene)[0]!.visible).toBe(false);
    expect(h.motion.finished).toEqual(["quit_take"]);
    expect(h.pill.isConverging?.()).toBe(false);
    h.pill.dispose();
  });

  it("blends from the current pose over 0.18 s when return starts mid-clip", () => {
    const h = createHarness();
    h.pill.onVrmLoaded?.(h.rig.vrm);
    h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
    h.stepAt(33 / 30);
    h.stepAt(56 / 30);
    const mesh = findPillMeshes(h.scene)[0]!;
    const beforeReturn = mesh.position.clone();

    // Move hands away from the pocket before starting a mid-clip return past frame 34.
    h.rig.leftHand.position.set(0.35, 0.7, 0.8);
    h.rig.rightHand.position.set(0.15, 0.7, 0.8);
    h.pill.set({ phase: "return", mirror: false, label: "Quit", heldLabel: "Quit?" });
    h.stepAt(50 / 30, 1 / 60);

    expect(mesh.position.distanceTo(beforeReturn)).toBeLessThan(0.02);
    h.pill.dispose();
  });

  it("catches and logs a throwing listener without aborting step, onVrmDisposed or subsequent listeners", () => {
    const h = createHarness();
    const after: string[] = [];
    h.pill.on(() => {
      throw new Error("boom");
    });
    h.pill.on((ev) => after.push(ev.beat));
    h.pill.onVrmLoaded?.(h.rig.vrm);
    h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });

    expect(() => h.stepAt(33 / 30)).not.toThrow();
    expect(() => h.pill.onVrmDisposed?.()).not.toThrow();
    expect(after).toEqual(["contact", "dropped"]);
    expect(h.errors).toEqual([
      ["held_pill_listener_error", { error: "Error: boom" }],
      ["held_pill_listener_error", { error: "Error: boom" }],
    ]);
    h.pill.dispose();
  });

  it("does not preload clips on VRM load", () => {
    const h = createHarness();
    h.pill.onVrmLoaded?.(h.rig.vrm);

    expect(h.preloaded).toEqual([]);
    h.pill.dispose();
  });

  it.each([
    [
      "reach",
      (h: ReturnType<typeof createHarness>) => {
        h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
        h.stepAt(10 / 30);
      },
      ["dropped"],
    ],
    [
      "carry",
      (h: ReturnType<typeof createHarness>) => {
        h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
        h.stepAt(33 / 30);
        h.stepAt(40 / 30);
      },
      ["contact", "dropped"],
    ],
    [
      "return",
      (h: ReturnType<typeof createHarness>) => {
        h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
        h.stepAt(33 / 30);
        h.stepAt(56 / 30);
        h.pill.set({ phase: "return", mirror: false, label: "Quit", heldLabel: "Quit?" });
        h.stepAt(10 / 30, 10 / 30);
      },
      ["contact", "at_chest", "dropped"],
    ],
  ])("emits dropped once on dispose during %s and never on a second dispose", (_phase, drive, expected) => {
    const h = createHarness();
    h.pill.onVrmLoaded?.(h.rig.vrm);
    drive(h);

    h.pill.onVrmDisposed?.();
    h.pill.onVrmDisposed?.();

    expect(h.events.map((e) => e.beat)).toEqual(expected);
    h.pill.dispose();
  });

  it("emits contact then at_chest once each when one step crosses both frames", () => {
    const h = createHarness();
    h.pill.onVrmLoaded?.(h.rig.vrm);
    h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });

    h.stepAt(20 / 30);
    h.stepAt(60 / 30);
    h.stepAt(70 / 30);

    expect(h.events.map((e) => e.beat)).toEqual(["contact", "at_chest"]);
    h.pill.dispose();
  });

  it("fades in over the last 0.08 s of the 0.18 s hand-over and fades out over 0.08 s after release", () => {
    const h = createHarness();
    h.pill.onVrmLoaded?.(h.rig.vrm);
    h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
    const mesh = findPillMeshes(h.scene)[0]!;
    const mat = mesh.material as THREE.MeshBasicMaterial;

    const contactT = 33 / 30;
    const handOverSamples = [0, 0.1, 0.12, 0.14, 0.16, 0.18].map((offset) => {
      h.stepAt(contactT + offset);
      return Number(mat.opacity.toFixed(2));
    });
    expect(handOverSamples).toEqual([0, 0, 0.25, 0.5, 0.75, 1]);

    h.stepAt(56 / 30);
    h.pill.set({ phase: "return", mirror: false, label: "Quit", heldLabel: "Quit?" });
    h.stepAt(30 / 30, 30 / 30);

    const releaseT = 34 / 30;
    const releaseSamples = [0, 0.02, 0.04, 0.06, 0.08].map((offset) => {
      h.stepAt(releaseT + offset, 0.02);
      return Number(mat.opacity.toFixed(2));
    });
    expect(releaseSamples).toEqual([1, 0.75, 0.5, 0.25, 0]);
    h.pill.dispose();
  });

  it("keeps the pill between chest and forearms when the root is yawed by 90 degrees", () => {
    const h = createHarness();
    h.pill.onVrmLoaded?.(h.rig.vrm);
    h.rig.vrm.scene.rotation.y = Math.PI / 2;
    h.rig.vrm.scene.updateMatrixWorld(true);

    h.pill.set({ phase: "take", mirror: false, label: "Quit", heldLabel: "Quit?" });
    h.stepAt(33 / 30);
    h.stepAt(56 / 30);

    const mesh = findPillMeshes(h.scene)[0]!;
    const leftWorld = h.rig.leftHand.getWorldPosition(new THREE.Vector3());
    const rightWorld = h.rig.rightHand.getWorldPosition(new THREE.Vector3());
    const wristFrontX = Math.min(leftWorld.x, rightWorld.x);
    // At +90 deg yaw her facing +Z points along world +X, so behind the forearms is smaller world X.
    expect(mesh.position.x).toBeCloseTo(wristFrontX - 0.038, 4);
    expect(mesh.position.y).toBeCloseTo(1.062, 4);
    expect(mesh.position.z).toBeCloseTo(0, 4);
    h.pill.dispose();
  });
});
