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
        drawn.push({ name: prop, args, alpha });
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

const FAILED_BADGE_RADIUS_PX = 64;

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
    const [half] = badgeAlphas();
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(1);

    kit.tick(0.07);
    expect(badgeAlphas()).toEqual([1]);

    kit.tick(0.05);
    expect(web).toEqual([]);
  });
});
