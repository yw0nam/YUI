/**
 * emotion-crossfade.test.ts — stateful VRM emotion application.
 *
 * Pins crossfade timing, multi-key retargeting, blended samples, and lifecycle behavior
 * against a fake expressionManager and controllable clock.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { VRM } from "@pixiv/three-vrm";
import { describe, expect, it, vi } from "vitest";
import type { EmotionRegistry } from "../../contract";
import { createEmotionCrossfade } from "./emotion-crossfade";

const realRegistry: EmotionRegistry = JSON.parse(
  readFileSync(resolve(process.cwd(), "configs/emotion_registry.json"), "utf-8"),
);

/** One base face, one suppress variant and one two-key floor face for exact blends. */
const blendRegistry: EmotionRegistry = {
  neutral: { candidates: [{ keys: { neutral: 1 }, blink: "allow" }] },
  happy: {
    candidates: [{ keys: { happy: 1 }, blink: "allow" }],
    variants: [{ keys: { blinkLeft: 1, happy: 0.5 }, blink: "suppress" }],
  },
  relaxed: { candidates: [{ keys: { relaxed: 0.5, blink: 0.5 }, blink: "floor" }] },
};

function createFixture(
  registry: EmotionRegistry | null = realRegistry,
  rng: () => number = () => 0,
) {
  let elapsedMs = 0;
  const setValue = vi.fn<(key: string, weight: number) => void>();
  const expressionManager = {
    setValue,
    getExpression: (_key: string) => ({}),
  };
  const vrm = { expressionManager } as unknown as VRM;
  const log = { warn: vi.fn(), error: vi.fn() };
  const crossfade = createEmotionCrossfade({
    getVrm: () => vrm,
    getElapsedMs: () => elapsedMs,
    registry: registry ?? undefined,
    rng,
    log,
  });
  crossfade.onVrmLoaded();

  return {
    crossfade,
    log,
    setTime(value: number) {
      elapsedMs = value;
    },
    setValue,
  };
}

function lastWeight(setValue: ReturnType<typeof vi.fn>, key: string): number | undefined {
  const calls = setValue.mock.calls.filter(([calledKey]) => calledKey === key);
  return calls.at(-1)?.[1] as number | undefined;
}

/** Reads a blended sample; asserts the method exists first so an absent seam fails on an assertion. */
function sampleAt(crossfade: ReturnType<typeof createEmotionCrossfade>, now: number) {
  expect(typeof crossfade.sampleAt).toBe("function");
  return crossfade.sampleAt(now);
}

describe("createEmotionCrossfade — setup and lifecycle", () => {
  it("warns and does nothing when no registry is available", () => {
    const { crossfade, log, setValue } = createFixture(null);

    crossfade.setEmotion({ id: "happy" });
    crossfade.step(0.016);

    expect(log.warn).toHaveBeenCalledWith("set_emotion_no_registry");
    expect(setValue).not.toHaveBeenCalled();
    expect(crossfade.isFading()).toBe(false);
  });

  it("reset clears an in-flight fade and makes step a no-op", () => {
    const { crossfade, setValue } = createFixture();
    crossfade.setEmotion({ id: "happy" });
    expect(crossfade.isFading()).toBe(true);

    crossfade.reset();
    crossfade.step(0.016);

    expect(crossfade.isFading()).toBe(false);
    expect(setValue).not.toHaveBeenCalled();
  });
});

describe("createEmotionCrossfade — timing and held target", () => {
  it("lerps from zero to the resolved intensity over the transition", () => {
    const { crossfade, setTime, setValue } = createFixture();
    crossfade.setEmotion({ id: "happy", intensity: 0.8, transition_ms: 200 });

    crossfade.step(0.016);
    expect(lastWeight(setValue, "happy")).toBeCloseTo(0);
    expect(crossfade.isFading()).toBe(true);

    setTime(100);
    crossfade.step(0.016);
    expect(lastWeight(setValue, "happy")).toBeCloseTo(0.4);

    setTime(200);
    crossfade.step(0.016);
    expect(lastWeight(setValue, "happy")).toBeCloseTo(0.8);
  });

  it("sets a zero-duration face at once with no dip to the face before it", () => {
    const { crossfade, setTime, setValue } = createFixture();
    crossfade.setEmotion({ id: "happy", transition_ms: 0 });
    expect(sampleAt(crossfade, 0)).toEqual({
      nonLid: { happy: 1 },
      lids: {},
      gate: 1,
      comp: 0,
    });
    expect(crossfade.isFading()).toBe(false);

    setTime(100);
    crossfade.setEmotion({ id: "sad", transition_ms: 0 });
    setValue.mockClear();
    crossfade.step(0.016);
    expect(lastWeight(setValue, "sad")).toBe(1);
    expect(lastWeight(setValue, "happy")).toBe(0);
    expect(crossfade.isFading()).toBe(false);
  });

  it("keeps reapplying the completed target and stops writing the previous key", () => {
    const { crossfade, setTime, setValue } = createFixture();
    crossfade.setEmotion({ id: "happy", transition_ms: 100 });
    setTime(100);
    crossfade.step(0.016);

    crossfade.setEmotion({ id: "sad", transition_ms: 100 });
    setTime(200);
    crossfade.step(0.016);
    const previousZeroCalls = setValue.mock.calls.filter(
      ([key, weight]) => key === "happy" && weight === 0,
    );
    expect(previousZeroCalls).toHaveLength(1);

    setValue.mockClear();
    setTime(300);
    crossfade.step(0.016);

    expect(setValue).toHaveBeenCalledTimes(1);
    expect(setValue).toHaveBeenCalledWith("sad", 1);
    expect(crossfade.isFading()).toBe(false);
  });
});

describe("createEmotionCrossfade — retargeting", () => {
  it("uses the current blended target as the previous weight for a different key", () => {
    const { crossfade, setTime, setValue } = createFixture();
    crossfade.setEmotion({ id: "happy", transition_ms: 100 });
    setTime(40);
    crossfade.step(0.016);
    expect(lastWeight(setValue, "happy")).toBeCloseTo(0.4);

    crossfade.setEmotion({ id: "sad", transition_ms: 100 });
    crossfade.step(0.016);
    expect(lastWeight(setValue, "sad")).toBeCloseTo(0);
    expect(lastWeight(setValue, "happy")).toBeCloseTo(0.4);

    setTime(90);
    crossfade.step(0.016);
    expect(lastWeight(setValue, "sad")).toBeCloseTo(0.5);
    expect(lastWeight(setValue, "happy")).toBeCloseTo(0.2);
  });

  it("continues the previous fade when retargeting the same key", () => {
    const { crossfade, setTime, setValue } = createFixture();
    crossfade.setEmotion({ id: "happy", transition_ms: 100 });
    setTime(40);
    crossfade.step(0.016);
    crossfade.setEmotion({ id: "sad", transition_ms: 100 });
    setTime(60);
    crossfade.step(0.016);
    expect(lastWeight(setValue, "sad")).toBeCloseTo(0.2);
    expect(lastWeight(setValue, "happy")).toBeCloseTo(0.32);

    crossfade.setEmotion({ id: "sad", intensity: 0.6, transition_ms: 100 });
    crossfade.step(0.016);
    expect(lastWeight(setValue, "sad")).toBeCloseTo(0.2);
    expect(lastWeight(setValue, "happy")).toBeCloseTo(0.32);

    setTime(110);
    crossfade.step(0.016);
    expect(lastWeight(setValue, "sad")).toBeCloseTo(0.4);
    expect(lastWeight(setValue, "happy")).toBeCloseTo(0.16);
  });
});

describe("createEmotionCrossfade — the end of a fade", () => {
  it("stops reporting a fade once the transition ends, still holding the target", () => {
    const { crossfade, setTime, setValue } = createFixture();
    crossfade.setEmotion({ id: "happy", transition_ms: 100 });
    setTime(100);
    crossfade.step(0.016);

    expect(crossfade.isFading()).toBe(false);

    setValue.mockClear();
    setTime(200);
    crossfade.step(0.016);
    expect(setValue).toHaveBeenCalledWith("happy", 1);
  });

  it("retargets from the current blend so every departing key keeps decaying", () => {
    const { crossfade, setTime, setValue } = createFixture();
    crossfade.setEmotion({ id: "happy", transition_ms: 1000 });
    setTime(100);
    crossfade.step(0.016);
    crossfade.setEmotion({ id: "sad", transition_ms: 1000 });
    setTime(200);
    crossfade.step(0.016);
    crossfade.setEmotion({ id: "angry", transition_ms: 1000 });
    setTime(300);
    crossfade.step(0.016);
    crossfade.setEmotion({ id: "relaxed", transition_ms: 1000 });
    setTime(400);
    crossfade.step(0.016);

    expect(lastWeight(setValue, "relaxed")).toBeCloseTo(0.1);
    expect(lastWeight(setValue, "angry")).toBeCloseTo(0.09);
    expect(lastWeight(setValue, "sad")).toBeCloseTo(0.081);
    expect(lastWeight(setValue, "happy")).toBeCloseTo(0.0729);
  });
});

describe("createEmotionCrossfade — multi-key faces, lids and samples", () => {
  it("samples blended non-lid keys, lids and blink gate/comp at a time", () => {
    const { crossfade, setTime } = createFixture(blendRegistry);
    crossfade.setEmotion({ id: "happy", variant: 0, transition_ms: 100 });

    expect(sampleAt(crossfade, 0)).toEqual({
      nonLid: { happy: 0 },
      lids: { blinkLeft: 0 },
      gate: 1,
      comp: 0,
    });
    setTime(50);
    expect(sampleAt(crossfade, 50)).toEqual({
      nonLid: { happy: 0.25 },
      lids: { blinkLeft: 0.5 },
      gate: 0.5,
      comp: 0.5,
    });
    setTime(100);
    expect(sampleAt(crossfade, 100)).toEqual({
      nonLid: { happy: 0.5 },
      lids: { blinkLeft: 1 },
      gate: 0,
      comp: 1,
    });
  });

  it("samples floor as gate 1 and comp 1", () => {
    const { crossfade } = createFixture(blendRegistry);
    crossfade.setEmotion({ id: "relaxed", transition_ms: 100 });
    const sample = sampleAt(crossfade, 100);
    expect(sample).toEqual({
      nonLid: { relaxed: 0.5 },
      lids: { blink: 0.5 },
      gate: 1,
      comp: 1,
    });
  });

  it("holds a variant's lid weight after its transition ends", () => {
    const { crossfade, setTime } = createFixture(blendRegistry);
    crossfade.setEmotion({ id: "happy", variant: 0, transition_ms: 100 });
    setTime(100);
    expect(sampleAt(crossfade, 100).lids).toEqual({ blinkLeft: 1 });
    setTime(5000);
    expect(sampleAt(crossfade, 5000).lids).toEqual({ blinkLeft: 1 });
  });

  it("retargets mid-fade from the sampled weight with no jump", () => {
    const { crossfade, setTime, setValue } = createFixture(blendRegistry);
    crossfade.setEmotion({ id: "happy", variant: 0, transition_ms: 100 });
    setTime(50);
    crossfade.step(0.016);
    expect(lastWeight(setValue, "happy")).toBeCloseTo(0.25);

    crossfade.setEmotion({ id: "neutral", transition_ms: 100 });
    crossfade.step(0.016);
    expect(lastWeight(setValue, "happy")).toBeCloseTo(0.25);
    expect(lastWeight(setValue, "neutral")).toBeCloseTo(0);

    setTime(100);
    crossfade.step(0.016);
    expect(lastWeight(setValue, "happy")).toBeCloseTo(0.125);
    expect(lastWeight(setValue, "neutral")).toBeCloseTo(0.5);
  });

  it("writes departing non-lid keys to zero once and then drops them", () => {
    const { crossfade, setTime, setValue } = createFixture();
    crossfade.setEmotion({ id: "happy", transition_ms: 100 });
    setTime(100);
    crossfade.step(0.016);

    crossfade.setEmotion({ id: "sad", transition_ms: 100 });
    setTime(200);
    crossfade.step(0.016);
    const happyZeroWrites = setValue.mock.calls.filter(
      ([key, weight]) => key === "happy" && weight === 0,
    );
    expect(happyZeroWrites).toHaveLength(1);
    expect(lastWeight(setValue, "sad")).toBe(1);

    setValue.mockClear();
    setTime(300);
    crossfade.step(0.016);
    expect(setValue).toHaveBeenCalledTimes(1);
    expect(setValue).toHaveBeenCalledWith("sad", 1);
  });

  it("never writes lid keys, though it blends them", () => {
    const { crossfade, setTime, setValue } = createFixture(blendRegistry);
    crossfade.setEmotion({ id: "happy", variant: 0, transition_ms: 100 });
    setTime(100);
    crossfade.step(0.016);

    expect(lastWeight(setValue, "happy")).toBeCloseTo(0.5);
    expect(
      setValue.mock.calls.some(
        ([key]) => key === "blink" || key === "blinkLeft" || key === "blinkRight",
      ),
    ).toBe(false);
  });
});

describe("createEmotionCrossfade — resolvable emotion ids", () => {
  it("treats every registry id as resolvable before a body loads, then filters by the body's expressions", () => {
    let vrm: VRM | undefined;
    const crossfade = createEmotionCrossfade({
      getVrm: () => vrm,
      getElapsedMs: () => 0,
      registry: blendRegistry,
      log: { warn: vi.fn(), error: vi.fn() },
    });

    expect(crossfade.canResolveEmotion("neutral")).toBe(true);
    expect(crossfade.canResolveEmotion("happy")).toBe(true);
    expect(crossfade.canResolveEmotion("missing")).toBe(false);

    const expressionManager = {
      setValue: vi.fn(),
      getExpression: (key: string) => (key === "relaxed" || key === "blink" ? {} : null),
    };
    vrm = { expressionManager } as unknown as VRM;
    crossfade.onVrmLoaded();

    expect(crossfade.canResolveEmotion("neutral")).toBe(true);
    expect(crossfade.canResolveEmotion("happy")).toBe(false);
    expect(crossfade.canResolveEmotion("relaxed")).toBe(true);
  });
});
