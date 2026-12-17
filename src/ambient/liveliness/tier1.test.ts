import { Object3D, type Quaternion } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BoneOffsetFn, Renderer, TickContext, TickFn } from "../../renderer";
import { createTier1Engine, type Tier1Engine } from "./tier1";

/**
 * Drive Tier1 engine **headless deterministically** (without browser / rAF).
 * fake renderer captures onTick(fn) and onBoneOffsets(fn), flow synthetic frames through fake VRM.
 * → Stronger integration validation than cue-unit tests: does engine actually move bones, blink,
 *   and react to triggers? (preview environment throttles rAF, so can't validate there.)
 */

function makeVrm(opts: { blink?: boolean; metaVersion?: "0" | "1" } = {}) {
  const blink = opts.blink ?? true;
  const bones: Record<string, Object3D> = {
    head: new Object3D(),
    spine: new Object3D(),
    chest: new Object3D(),
    upperChest: new Object3D(),
  };
  const exprValues: Record<string, number> = {};
  const present = new Set(blink ? ["blink"] : []);
  const vrm = {
    meta: { metaVersion: opts.metaVersion ?? "1" },
    humanoid: {
      getNormalizedBoneNode: (name: string) => bones[name] ?? null,
    },
    expressionManager: {
      getExpression: (name: string) => (present.has(name) ? {} : null),
      setValue: (name: string, v: number) => {
        exprValues[name] = v;
      },
      getValue: (name: string) => exprValues[name] ?? 0,
    },
  };
  return { vrm, bones, exprValues, elapsed: 0 };
}

/** Both frame hooks the engine registers, as captured from the fake renderer. */
interface Hooks {
  tick: TickFn | null;
  bones: BoneOffsetFn | null;
  gazeSaccades: boolean[];
}

/** Minimal fake renderer that captures onTick(fn) and onBoneOffsets(fn). */
function makeRenderer(): { renderer: Renderer; hooks: () => Hooks } {
  let tick: TickFn | null = null;
  let bones: BoneOffsetFn | null = null;
  const gazeSaccades: boolean[] = [];
  const renderer = {
    onTick: (fn: TickFn) => {
      tick = fn;
      return () => {
        tick = null;
      };
    },
    onBoneOffsets: (fn: BoneOffsetFn) => {
      bones = fn;
      return () => {
        bones = null;
      };
    },
    setGazeSaccades: (enabled: boolean) => {
      gazeSaccades.push(enabled);
    },
    loadVRM: async () => {},
    applyDirective: () => null,
    playMotion: () => {},
    dispose: () => {},
  } as unknown as Renderer;
  return { renderer, hooks: () => ({ tick, bones, gazeSaccades }) };
}

/** Stands in for the frame's restore: the bone is back at rest before the turn lands on it. */
const addOnRest = (bone: Object3D, delta: Quaternion): void => {
  bone.quaternion.copy(delta);
};

/** Synthetic frame driver in the frame loop's order — onTick, then onBoneOffsets — at 60fps. elapsed accumulates between calls. */
function drive(hooks: Hooks, m: ReturnType<typeof makeVrm>, durationS: number, fps = 60) {
  const dt = 1 / fps;
  const n = Math.round(durationS * fps);
  const samples: Array<{
    elapsed: number;
    headY: number;
    headX: number;
    spineX: number;
    chestX: number;
    blink: number;
  }> = [];
  for (let i = 0; i < n; i++) {
    m.elapsed += dt;
    const ctx: TickContext = { vrm: m.vrm as never, dt, elapsed: m.elapsed };
    hooks.tick?.(ctx);
    hooks.bones?.(ctx, addOnRest);
    samples.push({
      elapsed: m.elapsed,
      headY: m.bones.head.rotation.y,
      headX: m.bones.head.rotation.x,
      spineX: m.bones.spine.rotation.x,
      chestX: m.bones.upperChest.rotation.x,
      blink: m.exprValues.blink ?? 0,
    });
  }
  return samples;
}

const range = (a: number[]) => Math.max(...a) - Math.min(...a);

describe("Tier1Engine — drives a VRM (headless)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("registers one onTick and one onBoneOffsets hook on start, unregisters both on stop", () => {
    const { renderer } = makeRenderer();
    const tickSpy = vi.spyOn(renderer, "onTick");
    const bonesSpy = vi.spyOn(renderer, "onBoneOffsets");
    const stopTick = vi.fn();
    const stopBones = vi.fn();
    tickSpy.mockReturnValue(stopTick);
    bonesSpy.mockReturnValue(stopBones);
    const engine: Tier1Engine = createTier1Engine(renderer);
    engine.start();
    expect([tickSpy.mock.calls.length, bonesSpy.mock.calls.length]).toEqual([1, 1]);
    engine.start(); // idempotent
    expect([tickSpy.mock.calls.length, bonesSpy.mock.calls.length]).toEqual([1, 1]);
    engine.stop();
    expect([stopTick.mock.calls.length, stopBones.mock.calls.length]).toEqual([1, 1]);
  });

  it("writes auto-blink before the mixer, so a clip's later expression write wins", () => {
    // Pin rng: blink at 4.5s, peak within a 5s window.
    const rand = vi.spyOn(Math, "random").mockReturnValue(0.5);
    const CLIP_WEIGHT = 0.42;
    try {
      const { renderer, hooks } = makeRenderer();
      const m = makeVrm();
      createTier1Engine(renderer).start();
      const { tick, bones } = hooks();
      const dt = 1 / 60;
      let blinkOnTick = 0;
      let blinkAfterBones = 0;
      for (let i = 0; i < 5 * 60; i++) {
        m.elapsed += dt;
        const ctx: TickContext = { vrm: m.vrm as never, dt, elapsed: m.elapsed };
        tick?.(ctx);
        blinkOnTick = Math.max(blinkOnTick, m.exprValues.blink ?? 0);
        m.exprValues.blink = CLIP_WEIGHT; // the mixer's clip write, between the two hooks
        bones?.(ctx, addOnRest);
        blinkAfterBones = m.exprValues.blink ?? 0;
      }
      expect(blinkOnTick).toBeGreaterThan(0.85);
      expect(blinkAfterBones).toBe(CLIP_WEIGHT);
    } finally {
      rand.mockRestore();
    }
  });

  it("idle_sway + breath continuously move head/spine/chest (alive, not frozen)", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    createTier1Engine(renderer).start();
    const samples = drive(hooks(), m, 6);

    expect(range(samples.map((s) => s.headY))).toBeGreaterThan(0.01); // yaw sways
    expect(range(samples.map((s) => s.headX))).toBeGreaterThan(0.01); // pitch sways
    expect(range(samples.map((s) => s.chestX))).toBeGreaterThan(0.005); // breath
  });

  it("blinks at least once within ~7s and reaches near-full closure", () => {
    // Pin rng: blink schedule is Math.random-based, and an unlucky second blink
    // can straddle the final frame. 0.5 → blink at 4.5s, next at ~9.15s (outside window).
    const rand = vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      const { renderer, hooks } = makeRenderer();
      const m = makeVrm();
      createTier1Engine(renderer).start();
      const samples = drive(hooks(), m, 7);
      const blinkMax = Math.max(...samples.map((s) => s.blink));
      // Sampling 150ms triangle pulse at 60fps, frame doesn't align exactly at peak (75ms),
      // so max per frame is ~0.89 limit — eyes effectively fully closed.
      expect(blinkMax).toBeGreaterThan(0.85);
      // and re-opens (not stuck shut)
      expect(samples[samples.length - 1].blink).toBeLessThan(0.1);
    } finally {
      rand.mockRestore();
    }
  });

  /** Head pitch at the idle_returned peak, minus the same moment without the cue. */
  function idleReturnedPitch(metaVersion: "0" | "1"): number {
    const headXAt = (withCue: boolean) => {
      const { renderer, hooks } = makeRenderer();
      const m = makeVrm({ metaVersion });
      const engine = createTier1Engine(renderer);
      engine.start();
      drive(hooks(), m, 2);
      if (withCue) engine.trigger("idle_returned");
      const peak = drive(hooks(), m, 0.45);
      return peak[peak.length - 1].headX;
    };
    return headXAt(true) - headXAt(false);
  }

  it("idle_returned tips the head upward on a VRM 1.0 model, which faces +Z", () => {
    expect(idleReturnedPitch("1")).toBeLessThan(-0.05);
  });

  it("idle_returned tips the head upward on a VRM 0.x model, whose native facing flips the pitch sign", () => {
    expect(idleReturnedPitch("0")).toBeGreaterThan(0.05);
  });

  it("gracefully no-ops on a VRM without a blink expression", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm({ blink: false });
    createTier1Engine(renderer).start();
    expect(() => drive(hooks(), m, 5)).not.toThrow();
    expect(m.exprValues.blink).toBeUndefined(); // never written
    // bones still move (sway independent of expressions)
    const samples = drive(hooks(), m, 3);
    expect(range(samples.map((s) => s.headY))).toBeGreaterThan(0.01);
  });

  it("under reduced motion she blinks and leaves the bones as the motion wrote them", () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const rand = vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      const { renderer, hooks } = makeRenderer();
      const m = makeVrm();
      m.bones.head.rotation.set(0.1, 0.2, 0.05);
      m.bones.spine.rotation.x = 0.07;
      m.bones.upperChest.rotation.x = 0.05;
      createTier1Engine(renderer).start();
      const samples = drive(hooks(), m, 7);

      expect(m.bones.head.rotation.x).toBeCloseTo(0.1, 5);
      expect(m.bones.head.rotation.y).toBeCloseTo(0.2, 5);
      expect(m.bones.head.rotation.z).toBeCloseTo(0.05, 5);
      expect(m.bones.spine.rotation.x).toBeCloseTo(0.07, 5);
      expect(m.bones.upperChest.rotation.x).toBeCloseTo(0.05, 5);
      expect(Math.max(...samples.map((s) => s.blink))).toBeGreaterThan(0.85);
    } finally {
      rand.mockRestore();
    }
  });

  it("start, reduced-motion change and stop switch the eye saccades in order", () => {
    const listeners: Array<(e: MediaQueryListEvent) => void> = [];
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: (_type: string, fn: (e: MediaQueryListEvent) => void) => {
        listeners.push(fn);
      },
      removeEventListener: () => {},
    }));
    const { renderer, hooks } = makeRenderer();
    const engine = createTier1Engine(renderer);
    engine.start();
    for (const fn of listeners) fn({ matches: true } as MediaQueryListEvent);
    for (const fn of listeners) fn({ matches: false } as MediaQueryListEvent);
    engine.stop();
    expect(hooks().gazeSaccades).toEqual([true, false, true, false]);
  });

  it("start under reduced motion leaves the eye saccades off", () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const { renderer, hooks } = makeRenderer();
    createTier1Engine(renderer).start();
    expect(hooks().gazeSaccades).toEqual([false]);
  });
});
