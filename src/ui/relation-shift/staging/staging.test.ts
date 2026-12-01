// @vitest-environment jsdom
/** staging.test.ts — the staging player: which staging a shift mounts, a newer shift cutting it, and reduced motion. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createShiftStaging } from "./staging";

interface Call {
  target: Element;
  frames: Keyframe[];
  cancelled: boolean;
}

let calls: Call[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  Element.prototype.animate = vi.fn(function (this: Element, frames: Keyframe[] | null) {
    const call: Call = { target: this, frames: frames ?? [], cancelled: false };
    calls.push(call);
    return {
      currentTime: 0,
      finished: new Promise(() => {}),
      cancel() {
        call.cancelled = true;
      },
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

type Points = Parameters<typeof createShiftStaging>[0]["points"];

function petWindow(
  points: Points = () => ({
    tap: { head: { x: 200, y: 110 }, chest: { x: 200, y: 182 } },
    silhouette: { left: 148, right: 252, top: 56, bottom: 576 },
  }),
) {
  const root = document.createElement("div");
  const stage = document.createElement("div");
  const behind = document.createElement("div");
  const front = document.createElement("div");
  for (const layer of [behind, front]) {
    Object.defineProperty(layer, "clientWidth", { value: 400 });
    Object.defineProperty(layer, "clientHeight", { value: 600 });
  }
  stage.append(behind, document.createElement("canvas"));
  root.append(stage, front);
  document.body.append(root);
  const staging = createShiftStaging({ root, stage, behind, front, points });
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

const HEAD = { x: 210, y: 120 };
const CHEST = { x: 205, y: 190 };
const BOX = { left: 150, right: 270, top: 60, bottom: 570 };

it.each([
  [
    "the box top over the head point, and the chest point",
    { head: HEAD, chest: CHEST },
    BOX,
    [184, 18],
    [70, 55],
  ],
  ["the head point as is without a box", { head: HEAD, chest: CHEST }, null, [184, 78], [70, 55]],
  [
    "the box centre and top without a head point",
    { head: null, chest: CHEST },
    BOX,
    [184, 18],
    [70, 55],
  ],
  ["9% and 30% of the window at its centre with nothing", null, null, [174, 12], [65, 45]],
  [
    "30% of the window at the head's x without a chest point",
    { head: HEAD, chest: null },
    null,
    [184, 78],
    [75, 45],
  ],
] as const)("places her head and chest from %s", (_, tap, silhouette, bubble, rays) => {
  const { front, staging } = petWindow(() => ({ tap, silhouette }));

  staging.play({ from: "neutral", to: "close", steps: 2 });

  const bubbleNode = front.querySelector<HTMLElement>('[data-staging="pop"]');
  const raysNode = front.querySelector<HTMLElement>(".is-rays");
  expect([bubbleNode?.style.left, bubbleNode?.style.top]).toEqual([
    `${bubble[0]}px`,
    `${bubble[1]}px`,
  ]);
  expect([raysNode?.style.left, raysNode?.style.top]).toEqual([`${rays[0]}px`, `${rays[1]}px`]);
});

it.each([
  "cancel",
  "dispose",
] as const)("%s empties both layers, drops the attribute and restores her canvas", (method) => {
  const { root, stage, behind, front, staging } = petWindow();
  const canvas = stage.querySelector("canvas");
  staging.play({ from: "warm", to: "close", steps: 1 });

  staging[method]();

  expect(front.children.length).toBe(0);
  expect(behind.children.length).toBe(0);
  expect(root.hasAttribute("data-relation-shift")).toBe(false);
  expect(calls.filter((c) => c.target === canvas).map((c) => c.cancelled)).toEqual([true]);
});
