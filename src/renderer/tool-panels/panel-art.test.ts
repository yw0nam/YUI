// @vitest-environment jsdom
/** Tests for src/renderer/tool-panels/panel-art.ts — what a panel's canvas shows as its ripple and failed mark age. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolPanelPalette } from "./palette";
import { createToolPanelArtKit, type ToolPanelArtKit } from "./panel-art";

interface Drawn {
  name: string;
  args: unknown[];
  alpha: number;
}

/** A 2D context that records each call with the opacity it was drawn at. */
function recordingContext(): { ctx: CanvasRenderingContext2D; drawn: Drawn[] } {
  const drawn: Drawn[] = [];
  const saved: number[] = [];
  let alpha = 1;
  const props: Record<string, unknown> = {};
  const ctx = new Proxy(props, {
    get(target, prop: string) {
      if (prop === "globalAlpha") return alpha;
      if (prop in target) return target[prop];
      return (...args: unknown[]) => {
        if (prop === "save") saved.push(alpha);
        if (prop === "restore") alpha = saved.pop() ?? 1;
        drawn.push({ name: prop, args: prop === "stroke" ? [target.lineWidth] : args, alpha });
        return prop === "createLinearGradient" ? { addColorStop() {} } : undefined;
      };
    },
    set(target, prop: string, value) {
      if (prop === "globalAlpha") alpha = value as number;
      else target[prop] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, drawn };
}

const MARKED_OUTLINE_WIDTH_PX = 10;
const FAILED_BADGE_RADIUS_PX = 92;
const DONE_BADGE_RADIUS_PX = 92;
/** The second point of the done check, which the failed cross never draws. */
const DONE_CHECK_ELBOW: [number, number] = [375, 269];

describe("tool panel art", () => {
  const recorders = new WeakMap<object, Drawn[]>();
  let kit: ToolPanelArtKit;
  let web: Drawn[];

  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      const { ctx, drawn } = recordingContext();
      recorders.set(this, drawn);
      return ctx;
    } as never);
    const palette = new Proxy({}, { get: () => "#806040" }) as unknown as ToolPanelPalette;
    kit = createToolPanelArtKit(0.2, palette);
    web = recorders.get(kit.byKind("web").material.map?.image as object) as Drawn[];
    web.length = 0;
  });

  afterEach(() => {
    kit.dispose();
    vi.restoreAllMocks();
  });

  /** The opacities the failed badge's circle was drawn at since the last check. */
  function badgeAlphas(): number[] {
    const alphas = web
      .filter((d) => d.name === "arc" && d.args[2] === FAILED_BADGE_RADIUS_PX)
      .map((d) => d.alpha);
    web.length = 0;
    return alphas;
  }

  it("grows the tap ripple on an ease-out curve and ends it at 350 ms", () => {
    kit.tap("web", 0, 0);
    web.length = 0;

    kit.tick(0.175);

    // Half its life on the ease-out curve is 0.875 of the way: 14 + 88 × 0.875 = 91 px.
    const radii = web.filter((d) => d.name === "arc").map((d) => d.args[2] as number);
    expect(radii[1]).toBeCloseTo(91, 6);

    kit.tick(0.185);
    web.length = 0;
    kit.tick(0.05);

    expect(web).toEqual([]);
  });

  it("fades the failed mark in over 140 ms and then leaves the canvas alone", () => {
    kit.setFailed("web", true);

    expect(badgeAlphas().filter((alpha) => alpha > 0)).toEqual([]);

    kit.tick(0.07);
    const half = badgeAlphas();
    expect(half).toHaveLength(1);
    expect(half[0]).toBeGreaterThan(0);
    expect(half[0]).toBeLessThan(1);

    kit.tick(0.07);
    expect(badgeAlphas()).toEqual([1]);

    kit.tick(0.05);
    expect(web).toEqual([]);
  });

  /** The opacities the done check was drawn at since the last check. */
  function checkAlphas(): number[] {
    const alphas = web
      .filter(
        (d) =>
          d.name === "lineTo" &&
          d.args[0] === DONE_CHECK_ELBOW[0] &&
          d.args[1] === DONE_CHECK_ELBOW[1],
      )
      .map((d) => d.alpha);
    web.length = 0;
    return alphas;
  }

  const markDone = () => kit.markDone("web");

  it("fades the done check in over 140 ms, holds 700 ms, fades out over 300 ms, and restarts without dipping to 0", () => {
    markDone();
    web.length = 0;

    kit.tick(0.07);
    const ringAlphas = web
      .filter((d) => d.name === "arc" && d.args[2] === DONE_BADGE_RADIUS_PX)
      .map((d) => d.alpha);
    expect(ringAlphas).toHaveLength(1);
    expect(ringAlphas[0]).toBeGreaterThan(0);
    expect(ringAlphas[0]).toBeLessThan(1);
    web.length = 0;

    kit.tick(0.07);
    expect(checkAlphas()).toEqual([1]);
    kit.tick(0.69);
    expect(checkAlphas()).toEqual([1]);

    kit.tick(0.16);
    const out = checkAlphas();
    expect(out).toHaveLength(1);
    expect(out[0]).toBeLessThan(1);
    expect(out[0]).toBeGreaterThan(0);

    markDone();
    const restarted = checkAlphas();
    expect(restarted).toHaveLength(1);
    expect(restarted[0]).toBeGreaterThanOrEqual(out[0] - 1e-6);

    kit.tick(0.14 + 0.7 + 0.3);
    web.length = 0;
    kit.tick(0.05);
    expect(web).toEqual([]);
    expect(kit.isAnimating()).toBe(false);
  });

  it("clears an active done mark when cleared, even with no ripple or failure", () => {
    markDone();
    kit.tick(0.07);
    expect(kit.isAnimating()).toBe(true);

    kit.clearEffects("web");

    expect(kit.isAnimating()).toBe(false);
  });

  it("clears an active done mark when a new call fails, while keeping an earlier failure cross behind a done mark", () => {
    markDone();
    kit.tick(0.07);
    web.length = 0;
    kit.setFailed("web", true);
    kit.tick(0.07);
    expect(checkAlphas()).toEqual([]);

    kit.clearEffects("web");
    kit.setFailed("web", true);
    kit.tick(0.14);
    web.length = 0;

    markDone();
    kit.tick(0.07);
    expect(web.some((d) => d.name === "arc" && d.args[2] === FAILED_BADGE_RADIUS_PX)).toBe(true);
    expect(checkAlphas()).toHaveLength(1);

    kit.setFailed("web", true);
    kit.tick(0.07);
    expect(checkAlphas()).toEqual([]);

    markDone();
    kit.tick(1.2);
    web.length = 0;
    kit.tick(0.05);
    expect(web).toEqual([]);
    kit.setMarked("web", true);
    expect(web.some((d) => d.name === "arc" && d.args[2] === FAILED_BADGE_RADIUS_PX)).toBe(true);
    expect(checkAlphas()).toEqual([]);
  });

  const markOutcome = (kind: "web", outcome: "done" | "failed") =>
    (kit as unknown as { markOutcome?: (k: "web", o: "done" | "failed") => void }).markOutcome?.(
      kind,
      outcome,
    );

  it("fades the failed outcome in over 140 ms, holds 700 ms, fades out over 300 ms, restarts without dipping, and then leaves the canvas alone", () => {
    markOutcome("web", "failed");
    web.length = 0;

    kit.tick(0.07);
    const half = badgeAlphas();
    expect(half).toHaveLength(1);
    expect(half[0]).toBeGreaterThan(0);
    expect(half[0]).toBeLessThan(1);

    kit.tick(0.07);
    expect(badgeAlphas()).toEqual([1]);
    kit.tick(0.69);
    expect(badgeAlphas()).toEqual([1]);

    kit.tick(0.16);
    const out = badgeAlphas();
    expect(out).toHaveLength(1);
    expect(out[0]).toBeLessThan(1);

    markOutcome("web", "failed");
    const restarted = badgeAlphas();
    expect(restarted).toHaveLength(1);
    expect(restarted[0]).toBeGreaterThanOrEqual(out[0] - 1e-6);

    kit.tick(0.14 + 0.7 + 0.3);
    web.length = 0;
    kit.tick(0.05);
    expect(web).toEqual([]);
    expect(kit.isAnimating()).toBe(false);
  });

  it("replaces the active outcome when the opposite arrives and keeps the marked outline during a failed flash", () => {
    kit.setMarked("web", true);
    markOutcome("web", "failed");
    web.length = 0;
    kit.tick(0.07);
    expect(web.some((d) => d.name === "stroke" && d.args[0] === MARKED_OUTLINE_WIDTH_PX)).toBe(
      true,
    );
    expect(badgeAlphas()).toHaveLength(1);

    kit.clearEffects("web");
    markOutcome("web", "done");
    kit.tick(0.07);
    web.length = 0;
    markOutcome("web", "failed");
    kit.tick(0.07);
    expect(checkAlphas()).toEqual([]);
    expect(badgeAlphas()).toHaveLength(1);
  });
});
