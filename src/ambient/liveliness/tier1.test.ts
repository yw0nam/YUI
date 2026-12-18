import { Object3D, type Quaternion } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LivelinessKnobs } from "../../config/validators/avatar/types";
import type { BoneOffsetFn, Renderer, TickContext, TickFn } from "../../renderer";
import { createTier1Engine, type Tier1Engine } from "./tier1";

const KNOBS: LivelinessKnobs = {
  blink_median_s: 2.7,
  blink_sigma: 0.97,
  blink_min_s: 1.2,
  blink_max_s: 7.0,
  blink_close_ms: 80,
  blink_hold_ms: 40,
  blink_open_ms: 130,
  double_blink_chance: 0.15,
  double_blink_gap_min_ms: 180,
  double_blink_gap_max_ms: 260,
  gaze_shift_blink_cooldown_ms: 1500,
  breath_period_s: 4,
  breath_deg: 2.52,
  breath_spine_share: 0.4,
  sway_min_period_s: 5,
  sway_max_period_s: 14,
  sway_head_yaw_deg: 4.58,
  sway_head_pitch_deg: 2.86,
  sway_head_roll_deg: 2.86,
  sway_spine_pitch_deg: 2.01,
  sway_spine_roll_deg: 1.15,
  look_min_s: 15,
  look_max_s: 40,
  look_hold_min_s: 2,
  look_hold_max_s: 4,
  look_yaw_deg: 12,
  look_pitch_deg: 5,
  look_smooth: 1.8,
  accent_nod_min_deg: 3,
  accent_nod_max_deg: 4,
  accent_tilt_min_deg: 2.5,
  accent_tilt_max_deg: 3.5,
  accent_min_ms: 350,
  accent_max_ms: 450,
  accent_cooldown_ms: 600,
  clip_ramp_ms: 250,
  clip_breath_weight: 0.5,
};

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

/** Both frame hooks and the gaze-shift listener the engine registers, as captured from the fake renderer. */
interface Hooks {
  tick: TickFn | null;
  bones: BoneOffsetFn | null;
  gazeSaccades: boolean[];
  gazeShift: () => (() => void) | null;
  setMotion: (motion: ReturnType<Renderer["getCurrentMotion"]>) => void;
}

/** Minimal fake renderer that captures onTick(fn), onBoneOffsets(fn) and onGazeShift(fn). */
function makeRenderer(): { renderer: Renderer; hooks: () => Hooks } {
  let tick: TickFn | null = null;
  let bones: BoneOffsetFn | null = null;
  let gazeShift: (() => void) | null = null;
  let currentMotion: ReturnType<Renderer["getCurrentMotion"]> = null;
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
    onGazeShift: (fn: () => void) => {
      gazeShift = fn;
      return () => {
        if (gazeShift === fn) gazeShift = null;
      };
    },
    getCurrentMotion: () => currentMotion,
    setGazeSaccades: (enabled: boolean) => {
      gazeSaccades.push(enabled);
    },
    loadVRM: async () => {},
    applyDirective: () => null,
    playMotion: () => {},
    dispose: () => {},
  } as unknown as Renderer;
  return {
    renderer,
    hooks: () => ({
      tick,
      bones,
      gazeSaccades,
      gazeShift: () => gazeShift,
      setMotion: (motion) => {
        currentMotion = motion;
      },
    }),
  };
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
    spineZ: number;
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
      spineZ: m.bones.spine.rotation.z,
      chestX: m.bones.upperChest.rotation.x,
      blink: m.exprValues.blink ?? 0,
    });
  }
  return samples;
}

const range = (a: number[]) => Math.max(...a) - Math.min(...a);

/** Times (ms) a blink rises above zero after a frame at zero. */
const blinkOnsetTimes = (samples: Array<{ elapsed: number; blink: number }>): number[] => {
  const out: number[] = [];
  for (let i = 0; i < samples.length; i++) {
    if (samples[i]!.blink > 0 && (i === 0 || samples[i - 1]!.blink === 0)) {
      out.push(samples[i]!.elapsed * 1000);
    }
  }
  return out;
};

/** Blink timing far beyond any test window: only gaze shifts can start one. */
const GAZE_KNOBS: LivelinessKnobs = {
  ...KNOBS,
  blink_min_s: 60,
  blink_median_s: 60,
  blink_max_s: 60,
  blink_sigma: 0.01,
  double_blink_chance: 0,
};

/** No sway so head yaw shows the look offset alone; short wait and hold for a fast cycle. */
const LOOK_KNOBS: LivelinessKnobs = {
  ...KNOBS,
  sway_head_yaw_deg: 0,
  sway_head_pitch_deg: 0,
  sway_head_roll_deg: 0,
  sway_spine_pitch_deg: 0,
  sway_spine_roll_deg: 0,
  look_min_s: 3,
  look_max_s: 3,
  look_hold_min_s: 2,
  look_hold_max_s: 2,
};

describe("Tier1Engine — drives a VRM (headless)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("registers onTick, onBoneOffsets and onGazeShift on start, unregisters all on stop", () => {
    const { renderer } = makeRenderer();
    const tickSpy = vi.spyOn(renderer, "onTick");
    const bonesSpy = vi.spyOn(renderer, "onBoneOffsets");
    const gazeSpy = vi.spyOn(renderer, "onGazeShift");
    const stopTick = vi.fn();
    const stopBones = vi.fn();
    const stopGaze = vi.fn();
    tickSpy.mockReturnValue(stopTick);
    bonesSpy.mockReturnValue(stopBones);
    gazeSpy.mockReturnValue(stopGaze);
    const engine: Tier1Engine = createTier1Engine(renderer);
    engine.start();
    expect([
      tickSpy.mock.calls.length,
      bonesSpy.mock.calls.length,
      gazeSpy.mock.calls.length,
    ]).toEqual([1, 1, 1]);
    engine.start(); // idempotent
    expect([
      tickSpy.mock.calls.length,
      bonesSpy.mock.calls.length,
      gazeSpy.mock.calls.length,
    ]).toEqual([1, 1, 1]);
    engine.stop();
    expect([
      stopTick.mock.calls.length,
      stopBones.mock.calls.length,
      stopGaze.mock.calls.length,
    ]).toEqual([1, 1, 1]);
  });

  it("writes auto-blink before the mixer, so a clip's later expression write wins", () => {
    // Pin rng: 0.5 clamps to the 1.2 s interval; peak within a 5 s window.
    const rand = vi.spyOn(Math, "random").mockReturnValue(0.5);
    const CLIP_WEIGHT = 0.42;
    try {
      const { renderer, hooks } = makeRenderer();
      const m = makeVrm();
      const engine = createTier1Engine(renderer);
      engine.setConfig(KNOBS);
      engine.start();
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
    const engine = createTier1Engine(renderer);
    engine.setConfig(KNOBS);
    engine.start();
    const samples = drive(hooks(), m, 6);

    expect(range(samples.map((s) => s.headY))).toBeGreaterThan(0.01); // yaw sways
    expect(range(samples.map((s) => s.headX))).toBeGreaterThan(0.01); // pitch sways
    expect(range(samples.map((s) => s.chestX))).toBeGreaterThan(0.005); // breath
  });

  it("blinks at least once within ~7s and reaches near-full closure", () => {
    // Pin rng: blink schedule is Math.random-based, and an unlucky second blink
    // can straddle the final frame. 0.5 clamps to the 1.2 s interval.
    const rand = vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      const { renderer, hooks } = makeRenderer();
      const m = makeVrm();
      const engine = createTier1Engine(renderer);
      engine.setConfig(KNOBS);
      engine.start();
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
      engine.setConfig(KNOBS);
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
    const engine = createTier1Engine(renderer);
    engine.setConfig(KNOBS);
    engine.start();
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
      const engine = createTier1Engine(renderer);
      engine.setConfig(KNOBS);
      engine.start();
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

  it("draws no blink and no bone offset before setConfig", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    createTier1Engine(renderer).start();
    const samples = drive(hooks(), m, 5);
    expect(Math.max(...samples.map((s) => s.blink))).toBe(0);
    expect(range(samples.map((s) => s.headY))).toBe(0);
    expect(range(samples.map((s) => s.headX))).toBe(0);
    expect(range(samples.map((s) => s.spineX))).toBe(0);
    expect(range(samples.map((s) => s.chestX))).toBe(0);
  });

  it("a second setConfig with zero sway amplitudes stops the head yaw sway", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer);
    engine.setConfig(KNOBS);
    engine.start();
    const before = drive(hooks(), m, 3);
    expect(range(before.map((s) => s.headY))).toBeGreaterThan(0.01);
    engine.setConfig({
      ...KNOBS,
      sway_head_yaw_deg: 0,
      sway_head_pitch_deg: 0,
      sway_head_roll_deg: 0,
      sway_spine_pitch_deg: 0,
      sway_spine_roll_deg: 0,
    });
    const after = drive(hooks(), m, 2);
    expect(range(after.map((s) => s.headY))).toBeLessThan(0.001);
  });

  it("a double-blink chance of 1 gives two blinks, then a periodic gap and no third", () => {
    const rand = vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      const { renderer, hooks } = makeRenderer();
      const m = makeVrm();
      const engine = createTier1Engine(renderer);
      engine.setConfig({
        ...KNOBS,
        blink_min_s: 2,
        blink_median_s: 2,
        blink_max_s: 2,
        blink_sigma: 0.01,
        double_blink_chance: 1,
        look_min_s: 60,
        look_max_s: 60,
      });
      engine.start();
      const samples = drive(hooks(), m, 5.2);
      const onsets = blinkOnsetTimes(samples);
      expect(onsets).toHaveLength(3);
      expect(onsets[1]! - onsets[0]!).toBeGreaterThan(430);
      expect(onsets[1]! - onsets[0]!).toBeLessThan(510);
      expect(onsets[2]! - onsets[1]!).toBeGreaterThan(2000);
    } finally {
      rand.mockRestore();
    }
  });

  it("a gaze shift starts a blink on the next tick", () => {
    const rand = vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      const { renderer, hooks } = makeRenderer();
      const m = makeVrm();
      const engine = createTier1Engine(renderer);
      engine.setConfig(GAZE_KNOBS);
      engine.start();
      const h = hooks();
      expect(Math.max(...drive(h, m, 1).map((s) => s.blink))).toBe(0);
      h.gazeShift()?.();
      expect(Math.max(...drive(h, m, 0.1).map((s) => s.blink))).toBeGreaterThan(0.5);
    } finally {
      rand.mockRestore();
    }
  });

  it("a gaze-shift blink waits out its cooldown", () => {
    const rand = vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      const { renderer, hooks } = makeRenderer();
      const m = makeVrm();
      const engine = createTier1Engine(renderer);
      engine.setConfig(GAZE_KNOBS);
      engine.start();
      const h = hooks();
      drive(h, m, 0.5);
      h.gazeShift()?.();
      const first = drive(h, m, 0.05);
      expect(Math.max(...first.map((s) => s.blink))).toBeGreaterThan(0.3);
      drive(h, m, 0.95);
      h.gazeShift()?.();
      const second = drive(h, m, 0.1);
      expect(Math.max(...second.map((s) => s.blink))).toBe(0);
      drive(h, m, 0.5);
      h.gazeShift()?.();
      const third = drive(h, m, 0.1);
      expect(Math.max(...third.map((s) => s.blink))).toBeGreaterThan(0.3);
    } finally {
      rand.mockRestore();
    }
  });

  it("under reduced motion a gaze shift fires no blink", () => {
    const rand = vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      const blinkAfterShift = (reduced: boolean): number => {
        vi.stubGlobal("matchMedia", () => ({
          matches: reduced,
          addEventListener: () => {},
          removeEventListener: () => {},
        }));
        const { renderer, hooks } = makeRenderer();
        const m = makeVrm();
        const engine = createTier1Engine(renderer);
        engine.setConfig(GAZE_KNOBS);
        engine.start();
        const h = hooks();
        drive(h, m, 0.5);
        h.gazeShift()?.();
        return Math.max(...drive(h, m, 0.1).map((s) => s.blink));
      };
      expect(blinkAfterShift(false)).toBeGreaterThan(0.5);
      expect(blinkAfterShift(true)).toBe(0);
    } finally {
      rand.mockRestore();
    }
  });

  it("spine roll turns the spine bone", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer);
    engine.setConfig(KNOBS);
    engine.start();
    const samples = drive(hooks(), m, 8);
    expect(range(samples.map((s) => s.spineZ))).toBeGreaterThan(0.005);
  });

  it("look_around reaches its target, holds it, and returns to centre", () => {
    const rand = vi.spyOn(Math, "random").mockReturnValue(0.999999);
    try {
      const { renderer, hooks } = makeRenderer();
      const m = makeVrm();
      const engine = createTier1Engine(renderer);
      engine.setConfig(LOOK_KNOBS);
      engine.start();
      const samples = drive(hooks(), m, 8.2);
      const sampleAt = (t: number) => samples.find((s) => s.elapsed >= t - 1e-9)!;
      expect(Math.abs(sampleAt(4.9).headY - 0.2094)).toBeLessThan(0.01);
      expect(Math.abs(sampleAt(7.9).headY)).toBeLessThan(0.01);
    } finally {
      rand.mockRestore();
    }
  });
});
