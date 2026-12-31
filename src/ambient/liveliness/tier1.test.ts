import { Object3D, type Quaternion } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { avatarFixture } from "../../config/load-test-helpers";
import type { LivelinessKnobs } from "../../config/validators/avatar/types";
import type { BoneOffsetFn, Renderer, TickContext, TickFn } from "../../renderer";
import { createTier1Engine, type Tier1Engine } from "./tier1";

const KNOBS = avatarFixture().liveliness;

/** Deterministic rng sequence (for tests). */
const seq = (values: readonly number[]): (() => number) => {
  let i = 0;
  return () => values[i++ % values.length]!;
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
  setAttentionActive: (active: boolean) => void;
  attentionNod: () => void;
  ambientPulse: () => number;
}

/** Minimal fake renderer that captures onTick(fn), onBoneOffsets(fn), onGazeShift(fn) and onAttentionNod(fn). */
function makeRenderer(): { renderer: Renderer; hooks: () => Hooks } {
  let tick: TickFn | null = null;
  let bones: BoneOffsetFn | null = null;
  let gazeShift: (() => void) | null = null;
  let attentionNod: (() => void) | null = null;
  let attentionActive = false;
  let currentMotion: ReturnType<Renderer["getCurrentMotion"]> = null;
  let ambientPulse = 0;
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
    onAttentionNod: (fn: () => void) => {
      attentionNod = fn;
      return () => {
        if (attentionNod === fn) attentionNod = null;
      };
    },
    isAttentionActive: () => attentionActive,
    getCurrentMotion: () => currentMotion,
    setAmbientBlink: (weight: number) => {
      ambientPulse = weight;
    },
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
      setAttentionActive: (active) => {
        attentionActive = active;
      },
      attentionNod: () => attentionNod?.(),
      ambientPulse: () => ambientPulse,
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
    headZ: number;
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
      headZ: m.bones.head.rotation.z,
      spineX: m.bones.spine.rotation.x,
      spineZ: m.bones.spine.rotation.z,
      chestX: m.bones.upperChest.rotation.x,
      blink: hooks.ambientPulse(),
    });
  }
  return samples;
}

const range = (a: number[]) => Math.max(...a) - Math.min(...a);

/** First sample at or after the given elapsed seconds. */
const sampleAt = <T extends { elapsed: number }>(samples: T[], t: number): T =>
  samples.find((s) => s.elapsed >= t - 1e-9)!;

/** Number of separate head-accent pulses across the samples. */
const accentPulses = (samples: Array<{ headX: number; headZ: number }>): number => {
  let count = 0;
  let active = false;
  for (const s of samples) {
    const on = Math.abs(s.headX) > 1e-6 || Math.abs(s.headZ) > 1e-6;
    if (on && !active) count++;
    active = on;
  }
  return count;
};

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

/** No sway or look offset so the head rotation shows a sentence accent alone. */
const ACCENT_KNOBS: LivelinessKnobs = {
  ...KNOBS,
  sway_head_yaw_deg: 0,
  sway_head_pitch_deg: 0,
  sway_head_roll_deg: 0,
  sway_spine_pitch_deg: 0,
  sway_spine_roll_deg: 0,
  look_min_s: 60,
  look_max_s: 60,
};

/** A known slow sway so a ramp's head yaw can be compared against an ambient run. */
const RAMP_KNOBS: LivelinessKnobs = {
  ...ACCENT_KNOBS,
  sway_min_period_s: 5,
  sway_max_period_s: 5,
  sway_head_yaw_deg: 4.58,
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

  it("publishes the auto-blink pulse on the renderer without writing expressions itself", () => {
    // Pin rng: 0.5 clamps to the 1.2 s interval; peak within a 5 s window.
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.5);
    engine.setConfig(KNOBS);
    engine.start();
    const h = hooks();
    const dt = 1 / 60;
    let maxPulse = 0;
    for (let i = 0; i < 5 * 60; i++) {
      m.elapsed += dt;
      const ctx: TickContext = { vrm: m.vrm as never, dt, elapsed: m.elapsed };
      h.tick?.(ctx);
      maxPulse = Math.max(maxPulse, h.ambientPulse());
      h.bones?.(ctx, addOnRest);
    }
    expect(maxPulse).toBeGreaterThan(0.85);
    expect(m.exprValues.blink).toBeUndefined();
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
    // Pin rng: 0.5 clamps to the 1.2 s interval.
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.5);
    engine.setConfig(KNOBS);
    engine.start();
    const samples = drive(hooks(), m, 7);
    const blinkMax = Math.max(...samples.map((s) => s.blink));
    // Sampling the 80/40/130 ms envelope at 60 fps; frames land in the 40 ms hold, so closure reaches 1.
    expect(blinkMax).toBeGreaterThan(0.85);
    // and re-opens (not stuck shut)
    expect(samples[samples.length - 1].blink).toBeLessThan(0.1);
  });

  /** Head pitch at the attention nod peak, minus the same moment without the cue. */
  function attentionNodPitch(metaVersion: "0" | "1"): number {
    const headXAt = (withCue: boolean) => {
      const { renderer, hooks } = makeRenderer();
      const m = makeVrm({ metaVersion });
      const engine = createTier1Engine(renderer, () => 0.5);
      engine.setConfig(KNOBS);
      engine.start();
      const h = hooks();
      drive(h, m, 2);
      if (withCue) h.attentionNod();
      const peak = drive(h, m, 0.2);
      return peak[peak.length - 1].headX;
    };
    return headXAt(true) - headXAt(false);
  }

  it("the attention nod tips the head downward on a VRM 1.0 model, which faces +Z", () => {
    expect(attentionNodPitch("1")).toBeGreaterThan(0.05);
  });

  it("the attention nod tips the head downward on a VRM 0.x model, whose native facing flips the pitch sign", () => {
    expect(attentionNodPitch("0")).toBeLessThan(-0.05);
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
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    m.bones.head.rotation.set(0.1, 0.2, 0.05);
    m.bones.spine.rotation.x = 0.07;
    m.bones.upperChest.rotation.x = 0.05;
    const engine = createTier1Engine(renderer, () => 0.5);
    engine.setConfig(KNOBS);
    engine.start();
    const samples = drive(hooks(), m, 7);

    expect(m.bones.head.rotation.x).toBeCloseTo(0.1, 5);
    expect(m.bones.head.rotation.y).toBeCloseTo(0.2, 5);
    expect(m.bones.head.rotation.z).toBeCloseTo(0.05, 5);
    expect(m.bones.spine.rotation.x).toBeCloseTo(0.07, 5);
    expect(m.bones.upperChest.rotation.x).toBeCloseTo(0.05, 5);
    expect(Math.max(...samples.map((s) => s.blink))).toBeGreaterThan(0.85);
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

  it("setConfig reschedules the next blink from the new interval", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer);
    engine.setConfig({
      ...KNOBS,
      blink_min_s: 60,
      blink_median_s: 60,
      blink_max_s: 60,
      blink_sigma: 0.01,
      double_blink_chance: 0,
      look_min_s: 60,
      look_max_s: 60,
    });
    engine.start();
    const h = hooks();
    expect(Math.max(...drive(h, m, 0.2).map((s) => s.blink))).toBe(0);
    engine.setConfig({
      ...KNOBS,
      blink_min_s: 0.5,
      blink_median_s: 0.5,
      blink_max_s: 0.5,
      blink_sigma: 0.01,
      double_blink_chance: 0,
      look_min_s: 60,
      look_max_s: 60,
    });
    const onsets = blinkOnsetTimes(drive(h, m, 1));
    expect(onsets).toHaveLength(1);
    expect(onsets[0]!).toBeGreaterThan(700);
    expect(onsets[0]!).toBeLessThan(800);
  });

  it("stop resets blink and look state so a restart begins at rest", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.999999);
    engine.setConfig({
      ...LOOK_KNOBS,
      blink_min_s: 0.5,
      blink_median_s: 0.5,
      blink_max_s: 0.5,
      blink_sigma: 0.01,
      double_blink_chance: 0,
    });
    engine.start();
    const before = drive(hooks(), m, 3.6);
    expect(Math.max(...before.map((s) => s.blink))).toBeGreaterThan(0.85);
    expect(Math.abs(before.at(-1)!.headY)).toBeGreaterThan(0.01);
    engine.stop();
    engine.start();
    const after = drive(hooks(), m, 0.1);
    expect(Math.max(...after.map((s) => s.blink))).toBe(0);
    expect(
      Math.max(
        ...after.map((s) => Math.max(Math.abs(s.headX), Math.abs(s.headY), Math.abs(s.headZ))),
      ),
    ).toBe(0);
  });

  it("a double-blink chance of 1 gives two blinks, then a periodic gap and no third", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.5);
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
  });

  it("a gaze shift before a pending double-blink echo gives two blinks, not three", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.5);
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
    const h = hooks();
    const before = drive(h, m, 2.3);
    expect(blinkOnsetTimes(before)).toHaveLength(1);
    h.gazeShift()?.();
    const after = drive(h, m, 1);
    const onsets = blinkOnsetTimes([...before, ...after]);
    expect(onsets).toHaveLength(2);
    expect(onsets[1]! - onsets[0]!).toBeGreaterThan(430);
    expect(onsets[1]! - onsets[0]!).toBeLessThan(510);
  });

  it("a gaze shift starts a blink on the next tick", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.5);
    engine.setConfig(GAZE_KNOBS);
    engine.start();
    const h = hooks();
    expect(Math.max(...drive(h, m, 1).map((s) => s.blink))).toBe(0);
    h.gazeShift()?.();
    expect(Math.max(...drive(h, m, 0.1).map((s) => s.blink))).toBeGreaterThan(0.5);
  });

  it("a gaze-shift blink waits out its cooldown", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.5);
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
  });

  it("under reduced motion a gaze shift fires no blink", () => {
    const blinkAfterShift = (reduced: boolean): number => {
      vi.stubGlobal("matchMedia", () => ({
        matches: reduced,
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
      const { renderer, hooks } = makeRenderer();
      const m = makeVrm();
      const engine = createTier1Engine(renderer, () => 0.5);
      engine.setConfig(GAZE_KNOBS);
      engine.start();
      const h = hooks();
      drive(h, m, 0.5);
      h.gazeShift()?.();
      return Math.max(...drive(h, m, 0.1).map((s) => s.blink));
    };
    expect(blinkAfterShift(false)).toBeGreaterThan(0.5);
    expect(blinkAfterShift(true)).toBe(0);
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
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.999999);
    engine.setConfig(LOOK_KNOBS);
    engine.start();
    const samples = drive(hooks(), m, 8.2);
    expect(Math.abs(sampleAt(samples, 4.9).headY - 0.2094)).toBeLessThan(0.01);
    expect(Math.abs(sampleAt(samples, 7.9).headY)).toBeLessThan(0.01);
  });

  it.each([
    ["nod", [0.5, 0.25, 0.5], 0.0611, 0],
    ["tilt", [0.5, 0.75, 0.5, 0.75], 0, -0.0524],
  ] as const)("a sentence_start accent draws a %s and ends by its drawn duration", (_kind, draws, expectedPitch, expectedRoll) => {
    let draw: () => number = () => 0.5;
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => draw());
    engine.setConfig({
      ...ACCENT_KNOBS,
      blink_min_s: 60,
      blink_median_s: 60,
      blink_max_s: 60,
      blink_sigma: 0.01,
      double_blink_chance: 0,
    });
    engine.start();
    const h = hooks();
    drive(h, m, 1);
    draw = seq(draws);
    engine.trigger("sentence_start");
    const samples = drive(h, m, 0.45);
    const pitchPeak = samples.reduce(
      (peak, s) => (Math.abs(s.headX) > Math.abs(peak) ? s.headX : peak),
      0,
    );
    const rollPeak = samples.reduce(
      (peak, s) => (Math.abs(s.headZ) > Math.abs(peak) ? s.headZ : peak),
      0,
    );
    expect(Math.abs(pitchPeak - expectedPitch)).toBeLessThan(0.001);
    expect(Math.abs(rollPeak - expectedRoll)).toBeLessThan(0.001);
    const last = samples.at(-1)!;
    expect(Math.abs(last.headX)).toBeLessThan(0.001);
    expect(Math.abs(last.headZ)).toBeLessThan(0.001);
  });

  it("a sentence_start accent under a oneshot clip stays attenuated", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.5);
    engine.setConfig(ACCENT_KNOBS);
    engine.start();
    const h = hooks();
    h.setMotion({ id: "clip", vrma_path: "/motions/clip.vrma", kind: "oneshot", transient: false });
    drive(h, m, 0.3);
    engine.trigger("sentence_start");
    const samples = drive(h, m, 0.5);
    expect(Math.max(...samples.map((s) => Math.max(Math.abs(s.headX), Math.abs(s.headZ))))).toBe(0);
  });

  it("two sentence_start triggers 100 ms apart give one accent", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.5);
    engine.setConfig(ACCENT_KNOBS);
    engine.start();
    const h = hooks();
    drive(h, m, 1);
    engine.trigger("sentence_start");
    const first = drive(h, m, 0.1);
    engine.trigger("sentence_start");
    const second = drive(h, m, 0.5);
    expect(accentPulses([...first, ...second])).toBe(1);
  });

  it("two sentence_start triggers 700 ms apart give two accents", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.5);
    engine.setConfig(ACCENT_KNOBS);
    engine.start();
    const h = hooks();
    drive(h, m, 1);
    engine.trigger("sentence_start");
    const first = drive(h, m, 0.7);
    engine.trigger("sentence_start");
    const second = drive(h, m, 0.5);
    expect(accentPulses([...first, ...second])).toBe(2);
  });

  it.each([
    "oneshot",
    "reactive",
  ] as const)("a %s clip attenuates sway and breath, and leaves blink unchanged", (kind) => {
    const run = (motion: "oneshot" | "reactive" | null) => {
      const { renderer, hooks } = makeRenderer();
      const m = makeVrm();
      const engine = createTier1Engine(renderer, () => 0.5);
      engine.setConfig(KNOBS);
      engine.start();
      const h = hooks();
      if (motion)
        h.setMotion({
          id: "clip",
          vrma_path: "/motions/clip.vrma",
          kind: motion,
          transient: false,
        });
      return drive(h, m, 3);
    };
    const ambient = run(null);
    const clipped = run(kind);
    const settled = clipped.filter((s) => s.elapsed > 0.25);
    expect(range(ambient.map((s) => s.headY))).toBeGreaterThan(0.01);
    expect(
      Math.max(...settled.map((s) => Math.max(Math.abs(s.headX), Math.abs(s.headY)))),
    ).toBeLessThan(0.001);
    const chestRatio = sampleAt(clipped, 3).chestX / sampleAt(ambient, 3).chestX;
    expect(Math.abs(chestRatio - 0.5)).toBeLessThan(0.01);
    expect(clipped.map((s) => s.blink)).toEqual(ambient.map((s) => s.blink));
  });

  it("a return to state ramps sway back to full in 250 ms", () => {
    const ambient = makeRenderer();
    const ambientVrm = makeVrm();
    const ambientEngine = createTier1Engine(ambient.renderer);
    ambientEngine.setConfig(RAMP_KNOBS);
    ambientEngine.start();
    const ambientSamples = drive(ambient.hooks(), ambientVrm, 2.25);

    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer);
    engine.setConfig(RAMP_KNOBS);
    engine.start();
    const h = hooks();
    h.setMotion({ id: "clip", vrma_path: "/motions/clip.vrma", kind: "oneshot", transient: false });
    const before = drive(h, m, 2);
    expect(Math.abs(before.at(-1)!.headY)).toBeLessThan(0.001);
    h.setMotion({ id: "clip", vrma_path: "/motions/clip.vrma", kind: "state", transient: false });
    const after = drive(h, m, 0.25);
    const ambientEnd = sampleAt(ambientSamples, 2.25);
    expect(Math.abs(ambientEnd.headY)).toBeGreaterThan(0.001);
    expect(Math.abs(after.at(-1)!.headY - ambientEnd.headY)).toBeLessThan(0.001);
  });

  it("a sentence_start trigger during reduced motion does not fire when motion returns", () => {
    const listeners: Array<(e: MediaQueryListEvent) => void> = [];
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: (_type: string, fn: (e: MediaQueryListEvent) => void) => {
        listeners.push(fn);
      },
      removeEventListener: () => {},
    }));
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer);
    engine.setConfig(ACCENT_KNOBS);
    engine.start();
    engine.trigger("sentence_start");
    for (const fn of listeners) fn({ matches: false } as MediaQueryListEvent);
    const samples = drive(hooks(), m, 0.5);
    expect(Math.max(...samples.map((s) => Math.max(Math.abs(s.headX), Math.abs(s.headZ))))).toBe(0);
  });
});

describe("Tier1Engine — attention", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** A long hold so a look-around target stays put until attention yields it. */
  const HOLD_KNOBS: LivelinessKnobs = {
    ...LOOK_KNOBS,
    look_min_s: 2,
    look_max_s: 2,
    look_hold_min_s: 60,
    look_hold_max_s: 60,
  };

  it("registers onAttentionNod on start and unregisters it on stop", () => {
    const { renderer } = makeRenderer();
    const nodSpy = vi.spyOn(renderer, "onAttentionNod");
    const stopNod = vi.fn();
    nodSpy.mockReturnValue(stopNod);
    const engine = createTier1Engine(renderer);
    engine.start();
    expect(nodSpy).toHaveBeenCalledTimes(1);
    engine.start();
    expect(nodSpy).toHaveBeenCalledTimes(1);
    engine.stop();
    expect(stopNod).toHaveBeenCalledTimes(1);
  });

  it("yields look-around to attention: mid-hold she returns to centre and waits a fresh delay", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.999999);
    engine.setConfig(HOLD_KNOBS);
    engine.start();
    const h = hooks();

    const holding = drive(h, m, 5);
    expect(holding.at(-1)!.headY).toBeGreaterThan(0.2);

    h.setAttentionActive(true);
    const easing = drive(h, m, 0.5);
    expect(easing.at(-1)!.headY).toBeGreaterThan(0.05);
    expect(easing.at(-1)!.headY).toBeLessThan(0.15);
    const centred = drive(h, m, 3);
    expect(Math.abs(centred.at(-1)!.headY)).toBeLessThan(0.01);
    const stillCentred = drive(h, m, 2);
    expect(Math.abs(stillCentred.at(-1)!.headY)).toBeLessThan(0.01);

    h.setAttentionActive(false);
    const waiting = drive(h, m, 1.9);
    expect(Math.abs(waiting.at(-1)!.headY)).toBeLessThan(0.01);
    const started = drive(h, m, 0.2);
    expect(started.at(-1)!.headY).toBeGreaterThan(0.01);
    const turned = drive(h, m, 0.5);
    expect(turned.at(-1)!.headY).toBeGreaterThan(0.05);
  });

  it("an attention nod gives one pitch accent with the accent knobs", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.5);
    engine.setConfig(ACCENT_KNOBS);
    engine.start();
    const h = hooks();
    drive(h, m, 1);
    h.attentionNod();
    const samples = drive(h, m, 0.45);
    const pitchPeak = samples.reduce(
      (peak, s) => (Math.abs(s.headX) > Math.abs(peak) ? s.headX : peak),
      0,
    );
    const rollPeak = samples.reduce(
      (peak, s) => (Math.abs(s.headZ) > Math.abs(peak) ? s.headZ : peak),
      0,
    );
    expect(Math.abs(pitchPeak - 0.0611)).toBeLessThan(0.001);
    expect(Math.abs(rollPeak)).toBeLessThan(0.001);
    expect(Math.abs(samples.at(-1)!.headX)).toBeLessThan(0.001);
    expect(accentPulses(samples)).toBe(1);
  });

  it("drops an attention nod while an accent is already in flight", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.5);
    engine.setConfig(ACCENT_KNOBS);
    engine.start();
    const h = hooks();
    drive(h, m, 1);
    engine.trigger("sentence_start");
    const first = drive(h, m, 0.1);
    h.attentionNod();
    const after = drive(h, m, 0.5);
    expect(accentPulses([...first, ...after])).toBe(1);

    h.attentionNod();
    const second = drive(h, m, 0.5);
    expect(accentPulses([...first, ...after, ...second])).toBe(2);
  });

  it("plays a nod within the sentence cooldown once the previous accent is over", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.5);
    engine.setConfig(ACCENT_KNOBS);
    engine.start();
    const h = hooks();
    drive(h, m, 1);
    engine.trigger("sentence_start");
    const first = drive(h, m, 0.45);
    h.attentionNod();
    const second = drive(h, m, 0.5);
    expect(accentPulses([...first, ...second])).toBe(2);
  });

  it("stamps the sentence-accent cooldown on an attention nod", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.5);
    engine.setConfig(ACCENT_KNOBS);
    engine.start();
    const h = hooks();
    drive(h, m, 1);
    h.attentionNod();
    const nod = drive(h, m, 0.1);
    expect(accentPulses(nod)).toBe(1);
    engine.trigger("sentence_start");
    const after = drive(h, m, 0.5);
    expect(accentPulses([...nod, ...after])).toBe(1);
  });

  it("drops an attention nod under reduced motion", () => {
    const listeners: Array<(e: MediaQueryListEvent) => void> = [];
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: (_type: string, fn: (e: MediaQueryListEvent) => void) => {
        listeners.push(fn);
      },
      removeEventListener: () => {},
    }));
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.5);
    engine.setConfig(ACCENT_KNOBS);
    engine.start();
    const h = hooks();
    h.attentionNod();
    for (const fn of listeners) fn({ matches: false } as MediaQueryListEvent);
    const samples = drive(h, m, 0.5);
    expect(Math.max(...samples.map((s) => Math.max(Math.abs(s.headX), Math.abs(s.headZ))))).toBe(0);

    h.attentionNod();
    const moving = drive(h, m, 0.5);
    expect(accentPulses(moving)).toBe(1);
  });

  it("resets a pending nod on stop", () => {
    const { renderer, hooks } = makeRenderer();
    const m = makeVrm();
    const engine = createTier1Engine(renderer, () => 0.5);
    engine.setConfig(ACCENT_KNOBS);
    engine.start();
    const h = hooks();
    drive(h, m, 1);
    h.attentionNod();
    engine.stop();
    engine.start();
    const h2 = hooks();
    const after = drive(h2, m, 0.5);
    expect(accentPulses(after)).toBe(0);

    h2.attentionNod();
    const nod = drive(h2, m, 0.5);
    expect(accentPulses(nod)).toBe(1);
  });
});
