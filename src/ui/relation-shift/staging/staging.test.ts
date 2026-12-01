// @vitest-environment jsdom
/** staging.test.ts — the staging player: which staging a shift mounts, a newer shift cutting it, and reduced motion. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createShiftStaging } from "./staging";

interface Call {
  target: Element;
  frames: Keyframe[];
}

let calls: Call[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  Element.prototype.animate = vi.fn(function (this: Element, frames: Keyframe[] | null) {
    calls.push({ target: this, frames: frames ?? [] });
    return {
      currentTime: 0,
      finished: new Promise(() => {}),
      cancel() {},
      pause() {},
      finish() {},
    } as unknown as Animation;
  }) as never;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function petWindow() {
  const root = document.createElement("div");
  const stage = document.createElement("div");
  const behind = document.createElement("div");
  const front = document.createElement("div");
  stage.append(behind, document.createElement("canvas"));
  root.append(stage, front);
  document.body.append(root);
  const staging = createShiftStaging({
    root,
    stage,
    behind,
    front,
    points: () => ({ head: { x: 200, y: 56 }, chest: { x: 200, y: 182 } }),
  });
  const stagingsOf = (layer: HTMLElement) => [
    ...new Set(
      [...layer.querySelectorAll<HTMLElement>("[data-staging]")].map((n) => n.dataset.staging),
    ),
  ];
  return { root, stage, behind, front, staging, stagingsOf };
}

it("mounts pop in the front layer for neutral → warm and clears both layers when it ends", async () => {
  const { root, behind, front, staging, stagingsOf } = petWindow();

  const done = staging.play({ from: "neutral", to: "warm", steps: 1 });

  expect(root.dataset.relationShift).toBe("pop");
  expect(stagingsOf(front)).toEqual(["pop"]);
  expect(behind.children.length).toBe(0);

  await vi.advanceTimersByTimeAsync(2000);
  await done;
  expect(front.children.length).toBe(0);
  expect(behind.children.length).toBe(0);
  expect(root.hasAttribute("data-relation-shift")).toBe(false);
});

it("runs pop at 0.6× before bloom for a jump from neutral to close", () => {
  const { root, behind, front, staging, stagingsOf } = petWindow();

  staging.play({ from: "neutral", to: "close", steps: 2 });

  expect(root.dataset.relationShift).toBe("bloom");
  expect(stagingsOf(front).sort()).toEqual(["bloom", "pop"]);
  expect(stagingsOf(behind)).toEqual(["bloom"]);
});

it("cuts the running staging when a newer shift plays", async () => {
  const { behind, front, staging, stagingsOf } = petWindow();
  let firstEnded = false;
  staging.play({ from: "neutral", to: "warm", steps: 1 }).then(() => {
    firstEnded = true;
  });
  await vi.advanceTimersByTimeAsync(800);

  staging.play({ from: "warm", to: "close", steps: 1 });
  await Promise.resolve();

  expect(firstEnded).toBe(true);
  expect(stagingsOf(front)).toEqual(["bloom"]);
  expect(stagingsOf(behind)).toEqual(["bloom"]);
});

it("does not shake her under reduced motion, and the staging is gone at 2.4 s", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const { stage, front, staging, stagingsOf } = petWindow();

  const done = staging.play({ from: "cold", to: "hostile", steps: 1 });

  expect(stagingsOf(front)).toEqual(["shatter"]);
  const shakes = calls.filter(
    (c) => (c.target === stage || c.target === front) && c.frames.some((f) => "transform" in f),
  );
  expect(shakes).toEqual([]);
  await vi.advanceTimersByTimeAsync(2400);
  await done;
  expect(front.children.length).toBe(0);
});
