/**
 * face-leases.test.ts — her face owner: the held-face stack, the rest beneath, and the hold.
 *
 * Runs the real crossfade against a fake VRM expressionManager and a manual clock, and
 * reads the expression weights the fake records after a step past the transition.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { VRM } from "@pixiv/three-vrm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EmotionId, EmotionRegistry } from "../../contract";
import { createEmotionCrossfade } from "./emotion-crossfade";
import { createFaceLeases } from "./face-leases";

const realRegistry: EmotionRegistry = JSON.parse(
  readFileSync(resolve(process.cwd(), "configs/emotion_registry.json"), "utf-8"),
);

type WrittenWeight = [key: string, weight: number];

function makeManager(unavailable: readonly string[] = []) {
  const calls: WrittenWeight[] = [];
  const missing = new Set(unavailable);
  return {
    calls,
    setValue: (key: string, weight: number) => calls.push([key, weight]),
    getExpression: (key: string) => (missing.has(key) ? null : {}),
  };
}

function createFixture(
  registry: EmotionRegistry | null = realRegistry,
  rng: () => number = () => 0,
) {
  let elapsedMs = 0;
  let manager = makeManager();
  const vrm = {
    get expressionManager() {
      return manager;
    },
  } as unknown as VRM;
  const log = { warn: vi.fn(), error: vi.fn() };
  const crossfade = createEmotionCrossfade({
    getVrm: () => vrm,
    getElapsedMs: () => elapsedMs,
    registry: registry ?? undefined,
    rng,
    log,
  });
  const faces = createFaceLeases({ crossfade });
  faces.onVrmLoaded();

  return {
    faces,
    log,
    /** The last weight the current model's expressionManager recorded for `key`. */
    lastWeight(key: string): number | undefined {
      return manager.calls.filter(([written]) => written === key).at(-1)?.[1];
    },
    setTime(value: number) {
      elapsedMs = value;
    },
    step() {
      crossfade.step(0.016);
    },
    loadNewModel(unavailable: readonly string[] = []) {
      manager = makeManager(unavailable);
      faces.onVrmLoaded();
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("createFaceLeases — the stack", () => {
  it("shows the newest face on top", () => {
    const { faces, setTime, step, lastWeight } = createFixture();
    faces.show({ id: "happy", transition_ms: 100 });
    setTime(100);
    step();

    faces.show({ id: "sad", transition_ms: 100 });
    setTime(150);
    step();
    expect(lastWeight("sad")).toBeCloseTo(0.5);
    expect(lastWeight("happy")).toBeCloseTo(0.5);

    setTime(200);
    step();
    expect(lastWeight("sad")).toBeCloseTo(1);
    expect(lastWeight("happy")).toBe(0);
  });

  it("reveals the face beneath when the top face is given back", () => {
    const { faces, setTime, step, lastWeight } = createFixture();
    faces.show({ id: "sad", transition_ms: 100 });
    setTime(100);
    step();
    const happy = faces.show({ id: "happy", transition_ms: 100 });
    setTime(200);
    step();

    happy.release();
    setTime(700);
    step();
    expect(lastWeight("sad")).toBeCloseTo(0.5);
    expect(lastWeight("happy")).toBeCloseTo(0.5);

    setTime(1200);
    step();
    expect(lastWeight("sad")).toBeCloseTo(1);
    expect(lastWeight("happy")).toBe(0);
  });

  it("shows a face only while no face is held", () => {
    const { faces, setTime, step, lastWeight } = createFixture();

    const own = faces.showIfResting({ id: "happy", transition_ms: 100 });
    expect(own).not.toBeNull();
    setTime(100);
    step();
    expect(lastWeight("happy")).toBeCloseTo(1);

    const blocked = faces.showIfResting({ id: "sad", transition_ms: 100 });
    expect(blocked).toBeNull();
    setTime(200);
    step();
    expect(lastWeight("sad")).toBeUndefined();
    expect(lastWeight("happy")).toBeCloseTo(1);
  });

  it("keeps a face shown beneath covered by a held face, and reveals it when that face is given back", () => {
    const { faces, setTime, step, lastWeight } = createFixture();
    expect(typeof faces.showBeneath).toBe("function");
    const happy = faces.show({ id: "happy", transition_ms: 100 });
    setTime(100);
    step();

    faces.showBeneath({ id: "sad", transition_ms: 100 });
    setTime(300);
    step();
    expect(lastWeight("happy")).toBeCloseTo(1);
    expect(lastWeight("sad")).toBeUndefined();

    happy.release();
    setTime(1300);
    step();
    expect(lastWeight("sad")).toBeCloseTo(1);
    expect(lastWeight("happy")).toBe(0);
  });

  it("gives back a covered face shown beneath without touching the face on top, leaving her rest under it", () => {
    const { faces, setTime, step, lastWeight } = createFixture();
    expect(typeof faces.showBeneath).toBe("function");
    const happy = faces.show({ id: "happy", transition_ms: 100 });
    setTime(100);
    step();
    const beneath = faces.showBeneath({ id: "sad" });

    beneath.release();
    setTime(1200);
    step();
    expect(lastWeight("happy")).toBeCloseTo(1);

    happy.release();
    setTime(2200);
    step();
    expect(lastWeight("neutral")).toBeCloseTo(1);
    expect(lastWeight("sad")).toBeUndefined();
  });

  it("lets showIfResting show over a face shown beneath, and not over a held face", () => {
    const { faces, setTime, step, lastWeight } = createFixture();
    expect(typeof faces.showBeneath).toBe("function");
    faces.showBeneath({ id: "sad", transition_ms: 100 });
    setTime(100);
    step();
    expect(lastWeight("sad")).toBeCloseTo(1);

    expect(faces.showIfResting({ id: "surprised", transition_ms: 100 })).not.toBeNull();
    setTime(200);
    step();
    expect(lastWeight("surprised")).toBeCloseTo(1);
    expect(faces.showIfResting({ id: "happy" })).toBeNull();
  });

  it("gives a face back at the pace it is given", () => {
    const { faces, setTime, step, lastWeight } = createFixture();
    faces.show({ id: "sad", transition_ms: 100 });
    setTime(100);
    step();
    const happy = faces.show({ id: "happy", transition_ms: 100 });
    setTime(200);
    step();

    happy.release(250);
    setTime(325);
    step();
    expect(lastWeight("sad")).toBeCloseTo(0.5);

    setTime(450);
    step();
    expect(lastWeight("sad")).toBeCloseTo(1);
    expect(lastWeight("happy")).toBe(0);
  });

  it("changes nothing when a face that is not on top is given back", () => {
    const { faces, setTime, step, lastWeight } = createFixture();
    const sad = faces.show({ id: "sad", transition_ms: 100 });
    setTime(100);
    step();
    faces.show({ id: "happy", transition_ms: 1000 });
    setTime(600);
    step();
    expect(lastWeight("happy")).toBeCloseTo(0.5);

    sad.release();
    setTime(700);
    step();
    expect(lastWeight("happy")).toBeCloseTo(0.6);
    expect(lastWeight("sad")).toBeCloseTo(0.4);
  });

  it.each([
    {
      rest: { id: "relaxed" as EmotionId, weight: 0.35 },
      label: "her rest",
      revealed: "relaxed",
      weight: 0.35,
    },
    { rest: null, label: "neutral when nothing rests", revealed: "neutral", weight: 1 },
  ])("reveals $label when the last face is given back", ({ rest, revealed, weight }) => {
    const { faces, setTime, step, lastWeight } = createFixture();
    faces.setRest(rest);
    setTime(1000);
    step();
    const sad = faces.show({ id: "sad", transition_ms: 100 });
    setTime(1100);
    step();

    sad.release();
    setTime(2100);
    step();
    expect(lastWeight(revealed)).toBeCloseTo(weight);
    expect(lastWeight("sad")).toBe(0);
  });

  it("gives the face back after the face hold, and not before", () => {
    vi.useFakeTimers();
    const { faces, setTime, step, lastWeight } = createFixture();
    faces.setHoldMs(4000);
    const sad = faces.show({ id: "sad", transition_ms: 100 });
    sad.releaseAfterHold();
    setTime(100);
    step();

    vi.advanceTimersByTime(3999);
    setTime(200);
    step();
    expect(lastWeight("sad")).toBeCloseTo(1);
    expect(lastWeight("neutral")).toBeUndefined();

    vi.advanceTimersByTime(1);
    setTime(1300);
    step();
    expect(lastWeight("sad")).toBe(0);
    expect(lastWeight("neutral")).toBeCloseTo(1);
  });

  it("does not extend the hold when releaseAfterHold is called again while it is pending", () => {
    vi.useFakeTimers();
    const { faces, setTime, step, lastWeight } = createFixture();
    faces.setHoldMs(4000);
    const sad = faces.show({ id: "sad" });
    sad.releaseAfterHold();
    vi.advanceTimersByTime(2000);
    sad.releaseAfterHold();

    vi.advanceTimersByTime(2000);
    setTime(1300);
    step();
    expect(lastWeight("neutral")).toBeCloseTo(1);
  });

  it("does nothing when a lease is given back twice", () => {
    vi.useFakeTimers();
    const { faces, setTime, step, lastWeight } = createFixture();
    faces.setHoldMs(4000);
    faces.show({ id: "sad", transition_ms: 100 });
    setTime(100);
    step();
    const happy = faces.show({ id: "happy", transition_ms: 100 });
    setTime(200);
    step();

    happy.release();
    happy.release();
    happy.releaseAfterHold();
    vi.advanceTimersByTime(4000);
    setTime(1300);
    step();
    expect(lastWeight("sad")).toBeCloseTo(1);
    expect(lastWeight("neutral")).toBeUndefined();
  });
});

describe("createFaceLeases — after dispose", () => {
  it("gives nothing back and never fires a pending hold", () => {
    vi.useFakeTimers();
    const { faces, setTime, step, lastWeight } = createFixture();
    faces.setHoldMs(4000);
    const sad = faces.show({ id: "sad", transition_ms: 100 });
    sad.releaseAfterHold();
    setTime(100);
    step();
    expect(lastWeight("sad")).toBeCloseTo(1);
    const calm = faces.show({ id: "relaxed" });

    faces.dispose();
    sad.release();
    sad.releaseAfterHold();
    calm.releaseAfterHold();
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(4000);
    setTime(1200);
    step();
    expect(lastWeight("relaxed")).toBeCloseTo(1);
    expect(lastWeight("neutral")).toBeUndefined();
  });
});

describe("createFaceLeases — her rest", () => {
  it("shows the rest at once when no face is held, and waits while one is held", () => {
    const { faces, setTime, step, lastWeight } = createFixture();
    faces.setRest({ id: "relaxed", weight: 0.35 });
    setTime(1000);
    step();
    expect(lastWeight("relaxed")).toBeCloseTo(0.35);

    const sad = faces.show({ id: "sad", transition_ms: 100 });
    setTime(1100);
    step();
    faces.setRest({ id: "happy", weight: 0.5 });
    setTime(2100);
    step();
    expect(lastWeight("sad")).toBeCloseTo(1);
    expect(lastWeight("happy")).toBeUndefined();

    sad.release();
    setTime(2200);
    step();
    setTime(3200);
    step();
    expect(lastWeight("happy")).toBeCloseTo(0.5);
    expect(lastWeight("sad")).toBe(0);
  });

  it("reveals the rest on the same expression with no jump", () => {
    const { faces, setTime, step, lastWeight } = createFixture();
    faces.setRest({ id: "happy", weight: 0.35 });
    const happy = faces.show({ id: "happy", transition_ms: 100 });
    setTime(100);
    step();

    happy.release();
    setTime(600);
    step();
    expect(lastWeight("happy")).toBeCloseTo(0.675);

    setTime(1100);
    step();
    expect(lastWeight("happy")).toBeCloseTo(0.35);
  });
});

describe("createFaceLeases — model reload and a late registry", () => {
  it("shows the face that was showing on a model reload, not the rest", () => {
    const { faces, setTime, step, lastWeight, loadNewModel } = createFixture();
    faces.setRest({ id: "relaxed", weight: 0.35 });
    setTime(1000);
    step();
    faces.show({ id: "sad", transition_ms: 100 });
    setTime(1100);
    step();

    loadNewModel();
    setTime(1200);
    step();
    expect(lastWeight("sad")).toBeCloseTo(1);
    expect(lastWeight("relaxed")).toBeUndefined();
  });

  it("shows the rest on a model reload when no face is held", () => {
    const { faces, setTime, step, lastWeight, loadNewModel } = createFixture();
    faces.setRest({ id: "happy", weight: 0.35 });
    setTime(1000);
    step();

    loadNewModel();
    setTime(2000);
    step();
    expect(lastWeight("happy")).toBeCloseTo(0.35);
  });

  it("shows the rest when the registry arrives late and no face is held", () => {
    const { faces, setTime, step, lastWeight } = createFixture(null);
    faces.setRest({ id: "happy", weight: 0.35 });
    setTime(1000);

    faces.setRegistry(realRegistry);
    setTime(2000);
    step();
    expect(lastWeight("happy")).toBeCloseTo(0.35);
  });
});

describe("createFaceLeases — variants", () => {
  const variantRegistry: EmotionRegistry = {
    happy: {
      candidates: [{ keys: { happy: 1 }, blink: "allow" }],
      variants: [{ keys: { happy: 0.5, blinkLeft: 1 }, blink: "suppress" }],
    },
  };

  it("keeps a held face's chosen variant on a reveal", () => {
    const draws = [0.5, 0]; // first pick: happy variant 1 (wink); a re-roll would pick the base
    const { faces, setTime, step, lastWeight } = createFixture(
      realRegistry,
      () => draws.shift() ?? 0,
    );
    faces.show({ id: "happy", transition_ms: 100 });
    setTime(100);
    step();
    expect(lastWeight("happy")).toBeCloseTo(0.45);

    const sad = faces.show({ id: "sad", transition_ms: 100 });
    setTime(200);
    step();
    sad.release();
    setTime(1200);
    step();
    expect(lastWeight("happy")).toBeCloseTo(0.45);
    expect(lastWeight("sad")).toBe(0);
  });

  it("rests on the base face even when rng would pick a variant", () => {
    const { faces, setTime, step, lastWeight } = createFixture(variantRegistry, () => 0.9);
    faces.setRest({ id: "happy", weight: 1 });
    setTime(1000);
    step();
    expect(lastWeight("happy")).toBeCloseTo(1);
  });

  it("keeps a pinned variant across a model that lacks it and restores it on the next reload", () => {
    const { faces, setTime, step, lastWeight, loadNewModel } = createFixture(
      realRegistry,
      () => 0.5,
    );
    faces.show({ id: "happy", transition_ms: 100 });
    setTime(100);
    step();
    expect(lastWeight("happy")).toBeCloseTo(0.45);

    loadNewModel(["blinkLeft"]);
    setTime(400);
    step();
    expect(lastWeight("happy")).toBeCloseTo(1);

    loadNewModel();
    setTime(700);
    step();
    expect(lastWeight("happy")).toBeCloseTo(0.45);
  });

  it("holds a selected variant until the face hold ends", () => {
    vi.useFakeTimers();
    const { faces, setTime, step, lastWeight } = createFixture(variantRegistry, () => 0.9);
    faces.setHoldMs(4000);
    faces.setRest({ id: "happy", weight: 1 });
    const lease = faces.show({ id: "happy", transition_ms: 100 });
    lease.releaseAfterHold();
    setTime(100);
    step();
    expect(lastWeight("happy")).toBeCloseTo(0.5);

    vi.advanceTimersByTime(3999);
    setTime(3900);
    step();
    expect(lastWeight("happy")).toBeCloseTo(0.5);

    vi.advanceTimersByTime(1);
    setTime(5000);
    step();
    expect(lastWeight("happy")).toBeCloseTo(1);
  });
});
