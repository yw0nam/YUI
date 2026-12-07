/**
 * window-resize-source — Ctrl+wheel window resize.
 *
 * Pure bounds math (step factor, aspect-preserving clamp, bottom-center
 * re-anchor) plus the wired wheel handler with an injected screen-point window seam.
 */

import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import type { ReadFootprint } from "../geometry/footprint";
import {
  createWindowResizeSource,
  MIN_LOGICAL,
  nextBounds,
  stepFactor,
} from "./window-resize-source";

describe("stepFactor", () => {
  it("wheel up (negative deltaY) grows, wheel down shrinks", () => {
    expect(stepFactor(-100)).toBeCloseTo(1.06, 9);
    expect(stepFactor(100)).toBeCloseTo(0.9433962264, 9);
  });
});

describe("nextBounds", () => {
  it("scales both dimensions by the factor and anchors the bottom-center", () => {
    const next = nextBounds({ x: 100, y: 100 }, { width: 400, height: 600 }, 1.1);
    expect(next).not.toBeNull();
    expect(next?.size.width).toBeCloseTo(440, 6);
    expect(next?.size.height).toBeCloseTo(660, 6);
    // bottom-center fixed: x shifts left by half the width delta, y up by the full height delta.
    expect(next?.pos.x).toBeCloseTo(100 - 20, 6);
    expect(next?.pos.y).toBeCloseTo(100 - 60, 6);
  });

  it("clamps a large grow factor so both dimensions stay within MAX_LOGICAL", () => {
    const next = nextBounds({ x: 0, y: 0 }, { width: 400, height: 600 }, 1000);
    expect(next).not.toBeNull();
    if (!next) return;
    expect(next.size.width).toBeLessThanOrEqual(2400 + 1e-6);
    expect(next.size.height).toBeLessThanOrEqual(1800 + 1e-6);
    // aspect preserved: 400:600 = 2:3.
    expect(next.size.width / next.size.height).toBeCloseTo(400 / 600, 6);
  });

  it("returns null (no-op) when already at max and asked to grow", () => {
    const atMax = nextBounds({ x: 0, y: 0 }, { width: 1200, height: 1800 }, 1.5);
    expect(atMax).toBeNull();
  });

  it("returns null (no-op) when already at min and asked to shrink", () => {
    const atMin = nextBounds(
      { x: 0, y: 0 },
      { width: MIN_LOGICAL.width, height: MIN_LOGICAL.height },
      0.5,
    );
    expect(atMin).toBeNull();
  });

  it("returns null for a ~1.0 factor", () => {
    expect(nextBounds({ x: 0, y: 0 }, { width: 400, height: 600 }, 1)).toBeNull();
  });
});

// ── Wired handler ────────────────────────────────────────────────────────────

/** Stateful fake window: a screen-point frame the source reads and rewrites. */
function makeWindow(pos: { x: number; y: number }, size: { width: number; height: number }) {
  const state = { x: pos.x, y: pos.y, width: size.width, height: size.height };
  const setFrame = vi.fn(async (rect: { x: number; y: number; width: number; height: number }) => {
    state.x = rect.x;
    state.y = rect.y;
    state.width = rect.width;
    state.height = rect.height;
  });
  return {
    state,
    setFrame,
    win: {
      frame: vi.fn(async () => ({
        x: state.x,
        y: state.y,
        width: state.width,
        height: state.height,
      })),
      setFrame,
    },
  };
}

/** Injectable event target capturing the wheel handler. */
function makeTarget() {
  let handler: ((e: WheelEvent) => void) | null = null;
  return {
    target: {
      addEventListener: vi.fn((_type: string, h: EventListener) => {
        handler = h as (e: WheelEvent) => void;
      }),
      removeEventListener: vi.fn(() => {
        handler = null;
      }),
    },
    fire(init: Partial<WheelEvent>): { defaultPrevented: boolean } {
      const e = {
        ctrlKey: false,
        deltaY: 0,
        defaultPrevented: false,
        preventDefault() {
          (this as { defaultPrevented: boolean }).defaultPrevented = true;
        },
        ...init,
      } as unknown as WheelEvent & { defaultPrevented: boolean };
      handler?.(e);
      return e;
    },
  };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

describe("window-resize-source — wheel handler", () => {
  let renderer: { isPerched: Mock<() => boolean> };
  const noFootprint: ReadFootprint = async () => null;

  beforeEach(() => {
    renderer = { isPerched: vi.fn(() => false) };
  });

  it("ignores wheel without ctrl (no preventDefault, no resize)", async () => {
    const { win, setFrame } = makeWindow({ x: 0, y: 0 }, { width: 400, height: 600 });
    const { target, fire } = makeTarget();
    const source = createWindowResizeSource({
      renderer,
      footprint: noFootprint,
      getWindow: () => win,
      target,
    });
    source.start();

    const e = fire({ ctrlKey: false, deltaY: -100 });
    await settle();

    expect(e.defaultPrevented).toBe(false);
    expect(setFrame).not.toHaveBeenCalled();
  });

  it("ctrl+wheel up grows the window on an external display by RESIZE_STEP in screen points", async () => {
    // The §2 layout's 1x display above the built-in: a point there is never divided again.
    const { win, setFrame, state } = makeWindow({ x: 1500, y: -600 }, { width: 400, height: 600 });
    const { target, fire } = makeTarget();
    const source = createWindowResizeSource({
      renderer,
      footprint: noFootprint,
      getWindow: () => win,
      target,
    });
    source.start();

    const e = fire({ ctrlKey: true, deltaY: -100 });
    await settle();

    expect(e.defaultPrevented).toBe(true);
    expect(setFrame).toHaveBeenCalledTimes(1);
    expect(state.x).toBeCloseTo(1488, 6);
    expect(state.y).toBeCloseTo(-636, 6);
    expect(state.width).toBeCloseTo(424, 6);
    expect(state.height).toBeCloseTo(636, 6);
  });

  it("still preventDefaults but does not resize while perched", async () => {
    renderer.isPerched.mockReturnValue(true);
    const { win, setFrame } = makeWindow({ x: 0, y: 0 }, { width: 400, height: 600 });
    const { target, fire } = makeTarget();
    const source = createWindowResizeSource({
      renderer,
      footprint: noFootprint,
      getWindow: () => win,
      target,
    });
    source.start();

    const e = fire({ ctrlKey: true, deltaY: -100 });
    await settle();

    expect(e.defaultPrevented).toBe(true);
    expect(setFrame).not.toHaveBeenCalled();
  });

  it("still preventDefaults but does not resize while locked", async () => {
    const { win, setFrame } = makeWindow({ x: 0, y: 0 }, { width: 400, height: 600 });
    const { target, fire } = makeTarget();
    const source = createWindowResizeSource({
      renderer,
      footprint: noFootprint,
      getWindow: () => win,
      target,
      isLocked: () => true,
    });
    source.start();

    const e = fire({ ctrlKey: true, deltaY: -100 });
    await settle();

    expect(e.defaultPrevented).toBe(true);
    expect(setFrame).not.toHaveBeenCalled();
  });

  it("coalesces rapid wheel events — both steps land on the final size", async () => {
    const { win, state } = makeWindow({ x: 0, y: 0 }, { width: 400, height: 600 });
    const { target, fire } = makeTarget();
    const source = createWindowResizeSource({
      renderer,
      footprint: noFootprint,
      getWindow: () => win,
      target,
    });
    source.start();

    fire({ ctrlKey: true, deltaY: -100 });
    fire({ ctrlKey: true, deltaY: -100 });
    await settle();

    expect(state.width).toBeCloseTo(449.44, 4);
    expect(state.height).toBeCloseTo(674.16, 4);
  });

  it("stop() removes the listener and further wheels are inert", async () => {
    const { win, setFrame } = makeWindow({ x: 0, y: 0 }, { width: 400, height: 600 });
    const { target, fire } = makeTarget();
    const source = createWindowResizeSource({
      renderer,
      footprint: noFootprint,
      getWindow: () => win,
      target,
    });
    source.start();
    source.stop();

    fire({ ctrlKey: true, deltaY: -100 });
    await settle();

    expect(target.removeEventListener).toHaveBeenCalled();
    expect(setFrame).not.toHaveBeenCalled();
  });

  it("the applied bounds reach onApplied", async () => {
    const { win } = makeWindow({ x: 0, y: 0 }, { width: 400, height: 600 });
    const { target, fire } = makeTarget();
    const onApplied =
      vi.fn<(bounds: { x: number; y: number; width: number; height: number }) => void>();
    const source = createWindowResizeSource({
      renderer,
      footprint: noFootprint,
      getWindow: () => win,
      target,
      onApplied,
    });
    source.start();

    fire({ ctrlKey: true, deltaY: -100 });
    await settle();

    expect(onApplied).toHaveBeenCalledExactlyOnceWith({ x: -12, y: -36, width: 424, height: 636 });
  });

  it("settles once an accepted resize has landed, its applied bounds told first", async () => {
    const { win, setFrame } = makeWindow({ x: 0, y: 0 }, { width: 400, height: 600 });
    let land!: () => void;
    setFrame.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          land = resolve;
        }),
    );
    const { target, fire } = makeTarget();
    const order: string[] = [];
    const source = createWindowResizeSource({
      renderer,
      footprint: noFootprint,
      getWindow: () => win,
      target,
      onApplied: () => order.push("applied"),
    });
    source.start();
    fire({ ctrlKey: true, deltaY: -100 });
    await settle();

    const settled = source.settled().then(() => order.push("settled"));
    await settle();
    expect(order).toEqual([]);
    land();
    await settled;

    expect(order).toEqual(["applied", "settled"]);
  });

  it("does not throw to the caller when the window seam rejects", async () => {
    const win = {
      frame: vi.fn(async () => {
        throw new Error("boom");
      }),
      setFrame: vi.fn(async () => {}),
    };
    const { target, fire } = makeTarget();
    const source = createWindowResizeSource({
      renderer,
      footprint: noFootprint,
      getWindow: () => win,
      target,
    });
    source.start();

    expect(() => fire({ ctrlKey: true, deltaY: -100 })).not.toThrow();
    await settle();
    expect(win.setFrame).not.toHaveBeenCalled();
  });

  it("keeps her feet at the same screen point across a ctrl+wheel step", async () => {
    const { win, setFrame, state } = makeWindow({ x: 1000, y: 500 }, { width: 200, height: 300 });
    const { target, fire } = makeTarget();
    const footprint: ReadFootprint = async () => ({
      feet: { x: 1100, y: 740 },
      box: { x: 1060, y: 540, width: 80, height: 200 },
      seat: { x: 1100, y: 650 },
    });
    const source = createWindowResizeSource({
      renderer,
      footprint,
      getWindow: () => win,
      target,
    });
    source.start();

    fire({ ctrlKey: true, deltaY: -100 });
    await settle();

    expect(setFrame).toHaveBeenCalledTimes(1);
    expect(state.x).toBeCloseTo(994, 6);
    expect(state.y).toBeCloseTo(485.6, 6);
    expect(state.width).toBeCloseTo(212, 6);
    expect(state.height).toBeCloseTo(318, 6);
  });

  it("three notches up and three down keep her feet within a point and return the window where it started", async () => {
    // macOS lands a frame on whole points, the bottom edge and the height rounded up (#2422).
    const { win, state } = makeWindow({ x: 1000, y: 500 }, { width: 200, height: 300 });
    win.setFrame.mockImplementation(async (rect) => {
      const bottom = Math.ceil(rect.y + rect.height - 1e-9);
      const right = Math.ceil(rect.x + rect.width - 1e-9);
      state.height = Math.ceil(rect.height - 1e-9);
      state.width = Math.ceil(rect.width - 1e-9);
      state.y = bottom - state.height;
      state.x = right - state.width;
    });
    // Her feet stand 0.8 of the way down the window, centred.
    const feetOf = () => ({ x: state.x + state.width / 2, y: state.y + 0.8 * state.height });
    const footprint: ReadFootprint = async () => {
      const feet = feetOf();
      return {
        feet,
        box: { x: feet.x - 40, y: feet.y - 200, width: 80, height: 200 },
        seat: { x: feet.x, y: feet.y - 90 },
      };
    };
    const { target, fire } = makeTarget();
    const source = createWindowResizeSource({ renderer, footprint, getWindow: () => win, target });
    source.start();

    const feetSeen: Array<{ x: number; y: number }> = [];
    for (const deltaY of [-100, -100, -100, 100, 100, 100]) {
      fire({ ctrlKey: true, deltaY });
      await source.settled();
      feetSeen.push(feetOf());
    }

    for (const feet of feetSeen) {
      expect(Math.abs(feet.x - 1100)).toBeLessThanOrEqual(1);
      expect(Math.abs(feet.y - 740)).toBeLessThanOrEqual(1);
    }
    expect({ ...state }).toEqual({ x: 1000, y: 500, width: 200, height: 300 });
  });
});
