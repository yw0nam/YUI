// @vitest-environment jsdom
/** Tests for src/renderer/held-notepad/held-notepad.ts covering its clip sequence, fade, and placement. */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RenderMotionSignal, ResolvedMotion } from "../motion/playback/motion-controller";
import type { MotionChangeEvent, MotionClaim } from "../motion/playback/motion-playback";
import { createHeldNotepad, type HeldNotepadParticipant } from "./held-notepad";

function makeVrmRig(): {
  vrm: VRM;
  leftHand: THREE.Object3D;
  rightHand: THREE.Object3D;
} {
  const scene = new THREE.Group();
  const leftHand = new THREE.Object3D();
  leftHand.position.set(0.14, 0.92, 0.36);
  const rightHand = new THREE.Object3D();
  rightHand.position.set(-0.06, 0.88, 0.32);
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
    loop: id === "idle" || id === "note_hold",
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
  let ignoreRequests = false;
  let activeClaim: MotionClaim | null = null;
  const played: RenderMotionSignal[] = [];
  const released: string[] = [];

  const emit = (event: MotionChangeEvent): void => {
    for (const listener of [...listeners]) listener(event);
  };

  return {
    played,
    released,
    emit,
    setIgnoreRequests(ignore: boolean) {
      ignoreRequests = ignore;
    },
    replaceWith(id: string) {
      const prev = current?.id;
      current = resolvedOf(id);
      activeClaim = null;
      if (prev) emit({ type: "ended", id: prev, reason: "replaced" });
      emit({ type: "started", motion: current });
    },
    restartAmbient() {
      current = resolvedOf("idle");
      activeClaim = null;
      emit({ type: "started", motion: current });
    },
    finish(id: string) {
      if (current?.id !== id) return;
      current = resolvedOf("idle");
      activeClaim = null;
      emit({ type: "ended", id, reason: "finished" });
      if (current?.id === "idle") emit({ type: "started", motion: current });
    },
    port: {
      playMotion(signal: RenderMotionSignal | null): MotionClaim | null {
        if (!signal) return null;
        played.push({ ...signal });
        if (ignoreRequests) return null;
        const prev = current?.id;
        current = resolvedOf(signal.id);
        const claim: MotionClaim = {
          id: signal.id,
          isActive: () => activeClaim === claim,
          release: () => {
            if (activeClaim !== claim) return false;
            released.push(signal.id);
            current = resolvedOf("idle");
            activeClaim = null;
            emit({ type: "ended", id: signal.id, reason: "replaced" });
            emit({ type: "started", motion: current });
            return true;
          },
        };
        activeClaim = claim;
        if (prev) emit({ type: "ended", id: prev, reason: "replaced" });
        emit({ type: "started", motion: current });
        return activeClaim === claim ? claim : null;
      },
      onMotionChange(listener: (event: MotionChangeEvent) => void) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      current: () => current,
    },
  };
}

const opened: HeldNotepadParticipant[] = [];

function createHarness(options?: { durations?: Record<string, number | null> }) {
  const scene = new THREE.Scene();
  const motion = makeFakeMotion();
  const durations: Record<string, number | null> = {
    note_raise: 2.0,
    note_hold: 1.0,
    note_lower: 2.0,
    ...options?.durations,
  };
  const clips = {
    duration: vi.fn((id: string) => durations[id] ?? null),
  };
  const notepad: HeldNotepadParticipant = createHeldNotepad({
    scene,
    motion: motion.port,
    clips,
  });
  opened.push(notepad);
  const rig = makeVrmRig();
  const step = (dt: number): void => {
    notepad.step({ vrm: rig.vrm, dt, elapsed: 0 });
  };
  return { scene, motion, clips, notepad, rig, step };
}

function findNotepadMesh(scene: THREE.Scene): THREE.Mesh | undefined {
  let found: THREE.Mesh | undefined;
  scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) found = obj;
  });
  return found;
}

describe("createHeldNotepad", () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => {
      const target: Record<string, unknown> = {};
      return new Proxy(target, {
        get(obj, prop: string) {
          if (prop in obj) return obj[prop];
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
    for (const notepad of opened.splice(0)) notepad.dispose();
    vi.restoreAllMocks();
  });

  it("plays note_raise on set(true), then note_hold with fade_ms 80 when the raise finishes", () => {
    const h = createHarness();
    h.notepad.onVrmLoaded?.(h.rig.vrm);

    h.notepad.set(true);
    expect(h.motion.played).toEqual([{ id: "note_raise" }]);

    h.motion.finish("note_raise");
    expect(h.motion.played).toEqual([{ id: "note_raise" }, { id: "note_hold", fade_ms: 80 }]);
  });

  it("set(false) while holding plays note_lower; the replaced hold is not a drop, and the lower hides it", () => {
    const h = createHarness();
    h.notepad.onVrmLoaded?.(h.rig.vrm);
    h.notepad.set(true);
    h.motion.finish("note_raise");
    h.step(1.14);

    h.notepad.set(false);
    expect(h.motion.played).toEqual([
      { id: "note_raise" },
      { id: "note_hold", fade_ms: 80 },
      { id: "note_lower", fade_ms: 80 },
    ]);
    expect(h.notepad.isHeld()).toBe(true);
    expect(findNotepadMesh(h.scene)?.visible).toBe(true);

    h.motion.finish("note_lower");
    expect(h.notepad.isHeld()).toBe(false);
    expect(findNotepadMesh(h.scene)?.visible).toBe(false);
  });

  it("set(false) before the Notepad shows in the raise gives the raise up without playing the lower", () => {
    const h = createHarness();
    h.notepad.onVrmLoaded?.(h.rig.vrm);
    h.notepad.set(true);
    h.step(0.5);

    h.notepad.set(false);

    expect(h.motion.played).toEqual([{ id: "note_raise" }]);
    expect(h.motion.released).toEqual(["note_raise"]);
    expect(h.notepad.isHeld()).toBe(false);

    h.notepad.set(true);
    expect(h.motion.played).toEqual([{ id: "note_raise" }, { id: "note_raise" }]);
  });

  it("set(true) while another clip plays plays nothing", () => {
    const h = createHarness();
    h.notepad.onVrmLoaded?.(h.rig.vrm);
    h.motion.replaceWith("happy");

    h.notepad.set(true);
    expect(h.motion.played).toEqual([]);
  });

  it("set(true) before the clips are loaded plays nothing", () => {
    const h = createHarness({
      durations: { note_raise: null, note_hold: null, note_lower: null },
    });
    h.notepad.onVrmLoaded?.(h.rig.vrm);

    h.notepad.set(true);
    expect(h.motion.played).toEqual([]);
  });

  it("the hold replaced by another clip hides at once and plays nothing by itself; the next set(true) raises", () => {
    const h = createHarness();
    h.notepad.onVrmLoaded?.(h.rig.vrm);
    h.notepad.set(true);
    h.motion.finish("note_raise");
    h.step(1.14);
    expect(h.notepad.isHeld()).toBe(true);

    h.motion.replaceWith("happy");
    expect(h.notepad.isHeld()).toBe(false);
    expect(findNotepadMesh(h.scene)?.visible).toBe(false);

    h.motion.finish("happy");
    expect(h.motion.played).toEqual([{ id: "note_raise" }, { id: "note_hold", fade_ms: 80 }]);

    h.notepad.set(true);
    expect(h.motion.played).toEqual([
      { id: "note_raise" },
      { id: "note_hold", fade_ms: 80 },
      { id: "note_raise" },
    ]);
  });

  it("set(true) while lowering plays nothing; after the lower finishes, the next set(true) raises", () => {
    const h = createHarness();
    h.notepad.onVrmLoaded?.(h.rig.vrm);
    h.notepad.set(true);
    h.motion.finish("note_raise");
    h.notepad.set(false);
    h.notepad.set(true);

    expect(h.motion.played).toEqual([
      { id: "note_raise" },
      { id: "note_hold", fade_ms: 80 },
      { id: "note_lower", fade_ms: 80 },
    ]);

    h.motion.finish("note_lower");
    expect(h.motion.played).toEqual([
      { id: "note_raise" },
      { id: "note_hold", fade_ms: 80 },
      { id: "note_lower", fade_ms: 80 },
    ]);
    expect(h.notepad.isHeld()).toBe(false);

    h.notepad.set(true);
    expect(h.motion.played).toEqual([
      { id: "note_raise" },
      { id: "note_hold", fade_ms: 80 },
      { id: "note_lower", fade_ms: 80 },
      { id: "note_raise" },
    ]);
  });

  it.each([
    ["raising", [{ id: "note_raise" }, { id: "note_raise" }]],
    ["holding", [{ id: "note_raise" }, { id: "note_hold", fade_ms: 80 }, { id: "note_raise" }]],
    [
      "lowering",
      [
        { id: "note_raise" },
        { id: "note_hold", fade_ms: 80 },
        { id: "note_lower", fade_ms: 80 },
        { id: "note_raise" },
      ],
    ],
  ])("a started of another motion with no ended before it in %s leaves her idle and hidden, and a later set(true) raises", (phase, expected) => {
    const h = createHarness();
    h.notepad.onVrmLoaded?.(h.rig.vrm);
    h.notepad.set(true);
    if (phase === "holding" || phase === "lowering") {
      h.motion.finish("note_raise");
      h.step(1.14);
    }
    if (phase === "lowering") h.notepad.set(false);

    h.motion.restartAmbient();

    expect(h.notepad.isHeld()).toBe(false);
    expect(findNotepadMesh(h.scene)?.visible).toBe(false);
    h.notepad.set(true);
    expect(h.motion.played).toEqual(expected);
  });

  it("a model swap while holding hides it", () => {
    const h = createHarness();
    h.notepad.onVrmLoaded?.(h.rig.vrm);
    h.notepad.set(true);
    h.motion.finish("note_raise");
    h.step(1.14);
    expect(h.notepad.isHeld()).toBe(true);

    const second = makeVrmRig();
    h.notepad.onVrmDisposed?.();
    h.notepad.onVrmLoaded?.(second.vrm);

    expect(h.notepad.isHeld()).toBe(false);
    expect(findNotepadMesh(h.scene)?.visible).toBe(false);
    expect(h.motion.played).toEqual([{ id: "note_raise" }, { id: "note_hold", fade_ms: 80 }]);
  });

  it("a raise whose playMotion returns null leaves it hidden and a later set(true) tries again", () => {
    const h = createHarness();
    h.notepad.onVrmLoaded?.(h.rig.vrm);
    h.motion.setIgnoreRequests(true);

    h.notepad.set(true);
    expect(h.notepad.isHeld()).toBe(false);
    expect(findNotepadMesh(h.scene)?.visible).toBe(false);

    h.motion.setIgnoreRequests(false);
    h.notepad.set(true);
    expect(h.motion.played).toEqual([{ id: "note_raise" }, { id: "note_raise" }]);
    h.step(1.14);
    expect(h.notepad.isHeld()).toBe(true);
  });

  it("fades opacity 0 to 1 over 0.14 s from half the raise, and holds at the wrist midpoint plus the offset", () => {
    const h = createHarness();
    h.notepad.onVrmLoaded?.(h.rig.vrm);
    h.notepad.set(true);
    const mesh = findNotepadMesh(h.scene)!;
    const material = mesh.material as THREE.MeshBasicMaterial;
    expect(material.opacity).toBe(0);
    expect(mesh.visible).toBe(false);

    h.step(0.9);
    expect(material.opacity).toBe(0);
    expect(mesh.visible).toBe(false);

    h.step(0.24);
    expect(material.opacity).toBe(1);

    h.motion.finish("note_raise");
    h.step(1 / 60);
    expect(mesh.visible).toBe(true);
    expect(mesh.position.x).toBeCloseTo(0.04, 6);
    expect(mesh.position.y).toBeCloseTo(0.947, 6);
    expect(mesh.position.z).toBeCloseTo(0.36, 6);
  });
});
