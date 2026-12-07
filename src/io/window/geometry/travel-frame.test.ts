/**
 * travel-frame.test.ts — parking the real window once for a seam crossing and handing
 * the movers a virtual window that reports the reference-size framing inside it.
 *
 * Reference layout: built-in 1728×1117 logical at (0,0) scale 2; a 1920×1080 scale-1
 * display above it at (−992,−1080).
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Renderer } from "../../../renderer";
import type { ScreenMonitor } from "./screen-geometry-physical";
import { createTravelFrame, type FrameWindow } from "./travel-frame";

const BUILTIN: ScreenMonitor = {
  position: { x: 0, y: 0 },
  size: { width: 3456, height: 2234 },
  workArea: { position: { x: 0, y: 0 }, size: { width: 3456, height: 2234 } },
  scaleFactor: 2,
};

const LEFT_UPPER: ScreenMonitor = {
  position: { x: -992, y: -1080 },
  size: { width: 1920, height: 1080 },
  workArea: { position: { x: -992, y: -1080 }, size: { width: 1920, height: 1080 } },
  scaleFactor: 1,
};

const MONITORS = [BUILTIN, LEFT_UPPER];

/** Window origin logical (300, 517), size 400×600, on the built-in at scale 2. */
const START = { x: 300, y: 517 };
const SIZE = { width: 400, height: 600 };
/** Window origin logical (-700, -600), on the left-upper display's floor. */
const END = { x: -700, y: -600 };

describe("createTravelFrame", () => {
  let frame: FrameWindow;
  let setFrameLogical: FrameWindow["setFrameLogical"];
  let renderer: Pick<Renderer, "setViewWindow">;
  let setViewWindow: Renderer["setViewWindow"];
  let setKeepOnScreenPaused: (paused: boolean) => void;

  beforeEach(() => {
    setFrameLogical = vi.fn<FrameWindow["setFrameLogical"]>(async () => {});
    setViewWindow = vi.fn<Renderer["setViewWindow"]>(() => {});
    setKeepOnScreenPaused = vi.fn<(paused: boolean) => void>(() => {});
    frame = {
      outerPosition: vi.fn(async () => ({
        x: START.x * BUILTIN.scaleFactor,
        y: START.y * BUILTIN.scaleFactor,
      })),
      outerSize: vi.fn(async () => ({
        width: SIZE.width * BUILTIN.scaleFactor,
        height: SIZE.height * BUILTIN.scaleFactor,
      })),
      scaleFactor: vi.fn(async () => BUILTIN.scaleFactor),
      frame: vi.fn(async () => ({ ...START, ...SIZE })),
      setPositionLogical: vi.fn(async (_x: number, _y: number) => {}),
      moveTo: vi.fn(async (_x: number, _y: number) => {}),
      setFrameLogical,
      setFrame: vi.fn(async (_rect: { x: number; y: number; width: number; height: number }) => {}),
    };
    renderer = { setViewWindow };
  });

  function makeTravel() {
    return createTravelFrame({
      frame,
      renderer,
      listMonitors: async () => MONITORS,
      setKeepOnScreenPaused,
    });
  }

  it("parks the frame as the bounding box of start and end with one call, and pauses the guard", async () => {
    const travel = makeTravel();
    await travel.begin(END);

    // Bounding box of [300,700]×[517,1117] and [-700,-300]×[-600,0].
    expect(setFrameLogical).toHaveBeenCalledTimes(1);
    expect(setFrameLogical).toHaveBeenCalledWith(-700, -600, 1400, 1717);
    expect(setKeepOnScreenPaused).toHaveBeenCalledWith(true);
  });

  it("reports the start monitor's scale and physical coordinates, then the end monitor's after a move", async () => {
    const travel = makeTravel();
    const t = await travel.begin(END);

    await expect(t.win.scaleFactor()).resolves.toBe(2);
    await expect(t.win.outerPosition()).resolves.toEqual({ x: 600, y: 1034 });
    await expect(t.win.outerSize()).resolves.toEqual({ width: 800, height: 1200 });

    await t.win.setPositionLogical(END.x, END.y);

    await expect(t.win.scaleFactor()).resolves.toBe(1);
    await expect(t.win.outerPosition()).resolves.toEqual({ x: -700, y: -600 });
    await expect(t.win.outerSize()).resolves.toEqual({ width: 400, height: 600 });
  });

  it("draws one view window per setPositionLogical, offset from the frame", async () => {
    const travel = makeTravel();
    const t = await travel.begin(END);
    vi.mocked(setViewWindow).mockClear();

    await t.win.setPositionLogical(END.x, END.y);

    expect(setViewWindow).toHaveBeenCalledTimes(1);
    expect(setViewWindow).toHaveBeenCalledWith({ x: 0, y: 0, width: 400, height: 600 });
  });

  it("reports the virtual frame while travelling and the real frame once ended", async () => {
    const travel = makeTravel();
    const t = await travel.begin(END);

    await expect(t.win.frame()).resolves.toEqual({ x: 300, y: 517, width: 400, height: 600 });

    vi.mocked(frame.frame).mockResolvedValue({ x: 9, y: 8, width: 700, height: 800 });
    await t.end();

    await expect(t.win.frame()).resolves.toEqual({ x: 9, y: 8, width: 700, height: 800 });
  });

  it("draws the new origin through moveTo and reports it in frame()", async () => {
    const travel = makeTravel();
    const t = await travel.begin(END);
    vi.mocked(setViewWindow).mockClear();

    await t.win.moveTo(END.x, END.y);

    expect(setViewWindow).toHaveBeenCalledExactlyOnceWith({ x: 0, y: 0, width: 400, height: 600 });
    await expect(t.win.frame()).resolves.toEqual({ x: -700, y: -600, width: 400, height: 600 });
  });

  it("draws the whole rect through setFrame and reports it in frame()", async () => {
    const travel = makeTravel();
    const t = await travel.begin(END);
    vi.mocked(setViewWindow).mockClear();

    await t.win.setFrame({ x: -500, y: -400, width: 600, height: 900 });

    expect(setViewWindow).toHaveBeenCalledExactlyOnceWith({
      x: 200,
      y: 200,
      width: 600,
      height: 900,
    });
    await expect(t.win.frame()).resolves.toEqual({ x: -500, y: -400, width: 600, height: 900 });
  });

  it("ends with one more frame call at the final origin, clears the view, and resumes the guard", async () => {
    const travel = makeTravel();
    const t = await travel.begin(END);
    await t.win.setPositionLogical(END.x, END.y);
    vi.mocked(setFrameLogical).mockClear();
    vi.mocked(setViewWindow).mockClear();

    await t.end();

    expect(setFrameLogical).toHaveBeenCalledTimes(1);
    expect(setFrameLogical).toHaveBeenCalledWith(-700, -600, 400, 600);
    expect(setViewWindow).toHaveBeenCalledWith(null);
    expect(setKeepOnScreenPaused).toHaveBeenCalledWith(false);
    expect(travel.current()).toBeNull();

    vi.mocked(setFrameLogical).mockClear();
    await t.end();
    expect(setFrameLogical).not.toHaveBeenCalled();
  });

  it("parks over the start rect and an end rect of another size, carries the size on the virtual frame, and ends at it", async () => {
    const travel = makeTravel();
    const t = await travel.begin({ x: 100, y: 300 }, [], { width: 600, height: 900 });
    // Bounding box of [300,700]×[517,1117] and [100,700]×[300,1200].
    expect(setFrameLogical).toHaveBeenLastCalledWith(100, 300, 600, 900);
    vi.mocked(setViewWindow).mockClear();
    vi.mocked(setFrameLogical).mockClear();

    await t.win.setFrameLogical(150, 350, 500, 750);

    expect(vi.mocked(setViewWindow).mock.calls).toEqual([
      [{ x: 50, y: 50, width: 500, height: 750 }],
    ]);
    await expect(t.win.outerSize()).resolves.toEqual({ width: 1000, height: 1500 });
    await t.end();
    expect(setFrameLogical).toHaveBeenCalledExactlyOnceWith(150, 350, 500, 750);
  });

  it("exposes the virtual window through current() while a travel runs", async () => {
    const travel = makeTravel();
    expect(travel.current()).toBeNull();
    const t = await travel.begin(END);
    expect(travel.current()).toBe(t.win);
    await t.end();
    expect(travel.current()).toBeNull();
  });

  it("applies the view offset only after the frame call resolves", async () => {
    let resolveFrame!: () => void;
    setFrameLogical = vi.fn<FrameWindow["setFrameLogical"]>(
      () =>
        new Promise<void>((resolve) => {
          resolveFrame = resolve;
        }),
    );
    frame.setFrameLogical = setFrameLogical;
    const travel = makeTravel();

    const begun = travel.begin(END);
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(setViewWindow).not.toHaveBeenCalled();

    resolveFrame();
    await begun;

    // Offset of the start rect inside the frame [-700,-600]×1400×1717.
    expect(setViewWindow).toHaveBeenCalledWith({ x: 1000, y: 1117, width: 400, height: 600 });
  });

  it("ends the first travel when a second begin starts before it finishes", async () => {
    const travel = makeTravel();
    const first = await travel.begin(END);
    vi.mocked(setFrameLogical).mockClear();

    const second = await travel.begin({ x: 100, y: 517 });

    expect(setFrameLogical).toHaveBeenCalledTimes(2);
    // The first travel's own end call, parking at its own (unmoved) origin.
    expect(setFrameLogical).toHaveBeenNthCalledWith(1, START.x, START.y, SIZE.width, SIZE.height);
    expect(travel.current()).toBe(second.win);
    expect(travel.current()).not.toBe(first.win);
  });

  it("keeps current() non-null until the end frame call resolves", async () => {
    const travel = makeTravel();
    const t = await travel.begin(END);
    let resolveEnd!: () => void;
    vi.mocked(setFrameLogical).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveEnd = resolve;
        }),
    );

    const ending = t.end();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(travel.current()).toBe(t.win);

    resolveEnd();
    await ending;
    expect(travel.current()).toBeNull();
  });

  it("returns the same promise and makes one frame call when end() is called twice while pending", async () => {
    const travel = makeTravel();
    const t = await travel.begin(END);
    vi.mocked(setFrameLogical).mockClear();
    let resolveEnd!: () => void;
    vi.mocked(setFrameLogical).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveEnd = resolve;
        }),
    );

    const first = t.end();
    const second = t.end();
    expect(second).toBe(first);
    expect(setFrameLogical).toHaveBeenCalledTimes(1);

    resolveEnd();
    await first;
  });

  it("resumes the guard and rethrows when begin's own frame call rejects", async () => {
    setFrameLogical = vi.fn<FrameWindow["setFrameLogical"]>(async () => {
      throw new Error("boom");
    });
    frame.setFrameLogical = setFrameLogical;
    const travel = makeTravel();

    await expect(travel.begin(END)).rejects.toThrow("boom");

    expect(setKeepOnScreenPaused).toHaveBeenLastCalledWith(false);
    expect(travel.current()).toBeNull();
  });

  it("clears the view and resumes the guard when end's own frame call rejects", async () => {
    const travel = makeTravel();
    const t = await travel.begin(END);
    vi.mocked(setViewWindow).mockClear();
    vi.mocked(setFrameLogical).mockImplementation(async () => {
      throw new Error("boom");
    });

    await expect(t.end()).rejects.toThrow("boom");

    expect(setViewWindow).toHaveBeenCalledWith(null);
    expect(setKeepOnScreenPaused).toHaveBeenCalledWith(false);
    expect(travel.current()).toBeNull();
  });

  it("forwards every call to the real window once the virtual window has ended", async () => {
    const travel = makeTravel();
    const t = await travel.begin(END);
    await t.win.setPositionLogical(END.x, END.y);
    await t.end();
    vi.mocked(frame.setPositionLogical).mockClear();

    await t.win.setPositionLogical(123, 456);
    const pos = await t.win.outerPosition();
    const size = await t.win.outerSize();
    const scale = await t.win.scaleFactor();

    expect(frame.setPositionLogical).toHaveBeenCalledWith(123, 456);
    expect(pos).toEqual({ x: START.x * BUILTIN.scaleFactor, y: START.y * BUILTIN.scaleFactor });
    expect(size).toEqual({
      width: SIZE.width * BUILTIN.scaleFactor,
      height: SIZE.height * BUILTIN.scaleFactor,
    });
    expect(scale).toBe(BUILTIN.scaleFactor);
  });

  it("abort() ends an active travel and resolves once it lands", async () => {
    const travel = makeTravel();
    await travel.begin(END);
    let resolveEnd!: () => void;
    vi.mocked(setFrameLogical).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveEnd = resolve;
        }),
    );

    let abortResolved = false;
    void travel.abort().then(() => {
      abortResolved = true;
    });
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(abortResolved).toBe(false);

    resolveEnd();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(abortResolved).toBe(true);
    expect(travel.current()).toBeNull();
  });

  it("abort() resolves immediately when nothing is in flight", async () => {
    const travel = makeTravel();
    await expect(travel.abort()).resolves.toBeUndefined();
    const t = await travel.begin(END);
    await t.end();
    await expect(travel.abort()).resolves.toBeUndefined();
  });

  it("abort() unparks a pending begin as soon as its frame call lands, and resolves after the end frame call", async () => {
    let resolveBeginFrame!: () => void;
    let resolveEndFrame!: () => void;
    let callCount = 0;
    setFrameLogical = vi.fn<FrameWindow["setFrameLogical"]>(() => {
      callCount++;
      if (callCount === 1) {
        return new Promise<void>((resolve) => {
          resolveBeginFrame = resolve;
        });
      }
      return new Promise<void>((resolve) => {
        resolveEndFrame = resolve;
      });
    });
    frame.setFrameLogical = setFrameLogical;
    const travel = makeTravel();

    const begun = travel.begin(END);
    const aborted = travel.abort();
    let abortResolved = false;
    void aborted.then(() => {
      abortResolved = true;
    });
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(setFrameLogical).toHaveBeenCalledTimes(1); // begin's own park call only so far

    resolveBeginFrame();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    // The begin frame call landed; the abort-triggered end call is now in flight.
    expect(setFrameLogical).toHaveBeenCalledTimes(2);
    expect(abortResolved).toBe(false);

    resolveEndFrame();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(abortResolved).toBe(true);

    // begin() itself only resolves once the chained end has landed, with a window that
    // already forwards to the real one.
    const t = await begun;
    await t.win.setPositionLogical(1, 2);
    expect(frame.setPositionLogical).toHaveBeenCalledWith(1, 2);
  });

  it("includes a via origin in the frame's bounding box", async () => {
    const travel = makeTravel();
    const via = { x: -1200, y: 517 };

    await travel.begin(END, [via]);

    // Bounding box of start [300,700]×[517,1117], end [-700,-300]×[-600,0], and
    // via [-1200,-800]×[517,1117].
    expect(setFrameLogical).toHaveBeenCalledWith(-1200, -600, 1900, 1717);
  });
});
