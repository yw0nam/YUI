/**
 * travel-frame.test.ts — parking the real window once for a seam crossing and handing
 * the movers a virtual window that reports the reference-size framing inside it.
 *
 * Positions and sizes are screen points.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Renderer } from "../../../renderer";
import type { ScreenWindow } from "./screen-geometry";
import { createTravelFrame } from "./travel-frame";

/** Window origin (300, 517), size 400×600. */
const START = { x: 300, y: 517 };
const SIZE = { width: 400, height: 600 };
/** Window origin (-700, -600), on another screen. */
const END = { x: -700, y: -600 };

describe("createTravelFrame", () => {
  let frame: ScreenWindow;
  let setFrame: ScreenWindow["setFrame"];
  let viewWindows: Array<{ x: number; y: number; width: number; height: number } | null>;
  let renderer: Pick<Renderer, "setViewWindow" | "resizeWith">;
  let setViewWindow: Renderer["setViewWindow"];
  let setKeepOnScreenPaused: (paused: boolean) => void;

  beforeEach(() => {
    setFrame = vi.fn<ScreenWindow["setFrame"]>(async () => {});
    viewWindows = [];
    setViewWindow = vi.fn<Renderer["setViewWindow"]>((view) => {
      viewWindows.push(view);
    });
    const resizeWith = vi.fn<Renderer["resizeWith"]>(async (framing, resizeWindow) => {
      viewWindows.push(framing.viewWindow);
      await resizeWindow();
    });
    setKeepOnScreenPaused = vi.fn<(paused: boolean) => void>(() => {});
    frame = {
      frame: vi.fn(async () => ({ ...START, ...SIZE })),
      moveTo: vi.fn(async (_x: number, _y: number) => {}),
      setFrame,
    };
    renderer = { setViewWindow, resizeWith };
  });

  function makeTravel() {
    return createTravelFrame({
      frame,
      renderer,
      setKeepOnScreenPaused,
    });
  }

  it("parks the frame as the bounding box of start and end with one call, and pauses the guard", async () => {
    const travel = makeTravel();
    await travel.begin(END);

    // Bounding box of [300,700]×[517,1117] and [-700,-300]×[-600,0].
    expect(setFrame).toHaveBeenCalledTimes(1);
    expect(setFrame).toHaveBeenCalledWith({ x: -700, y: -600, width: 1400, height: 1717 });
    expect(setKeepOnScreenPaused).toHaveBeenCalledWith(true);
  });

  it("draws one view window per moveTo, offset from the frame", async () => {
    const travel = makeTravel();
    const t = await travel.begin(END);
    vi.mocked(setViewWindow).mockClear();

    await t.win.moveTo(END.x, END.y);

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
    await t.win.moveTo(END.x, END.y);
    vi.mocked(setFrame).mockClear();
    viewWindows.length = 0;

    await t.end();

    expect(setFrame).toHaveBeenCalledTimes(1);
    expect(setFrame).toHaveBeenCalledWith({ x: -700, y: -600, width: 400, height: 600 });
    expect(viewWindows).toEqual([null]);
    expect(setKeepOnScreenPaused).toHaveBeenCalledWith(false);
    expect(travel.current()).toBeNull();

    vi.mocked(setFrame).mockClear();
    await t.end();
    expect(setFrame).not.toHaveBeenCalled();
  });

  it("parks over the start rect and an end rect of another size, carries the size on the virtual frame, and ends at it", async () => {
    const travel = makeTravel();
    const t = await travel.begin({ x: 100, y: 300 }, [], { width: 600, height: 900 });
    // Bounding box of [300,700]×[517,1117] and [100,700]×[300,1200].
    expect(setFrame).toHaveBeenLastCalledWith({ x: 100, y: 300, width: 600, height: 900 });
    vi.mocked(setViewWindow).mockClear();
    vi.mocked(setFrame).mockClear();

    await t.win.setFrame({ x: 150, y: 350, width: 500, height: 750 });

    expect(vi.mocked(setViewWindow).mock.calls).toEqual([
      [{ x: 50, y: 50, width: 500, height: 750 }],
    ]);
    await expect(t.win.frame()).resolves.toEqual({ x: 150, y: 350, width: 500, height: 750 });
    await t.end();
    expect(setFrame).toHaveBeenCalledExactlyOnceWith({ x: 150, y: 350, width: 500, height: 750 });
  });

  it("exposes the virtual window through current() while a travel runs", async () => {
    const travel = makeTravel();
    expect(travel.current()).toBeNull();
    const t = await travel.begin(END);
    expect(travel.current()).toBe(t.win);
    await t.end();
    expect(travel.current()).toBeNull();
  });

  it("hands the start view over with the park call before it resolves", async () => {
    let resolveFrame!: () => void;
    setFrame = vi.fn<ScreenWindow["setFrame"]>(
      () =>
        new Promise<void>((resolve) => {
          resolveFrame = resolve;
        }),
    );
    frame.setFrame = setFrame;
    const travel = makeTravel();

    const begun = travel.begin(END);
    for (let i = 0; i < 10; i++) await Promise.resolve();
    // Offset of the start rect inside the frame [-700,-600]×1400×1717.
    expect(viewWindows).toEqual([{ x: 1000, y: 1117, width: 400, height: 600 }]);

    resolveFrame();
    await begun;
  });

  it("ends the first travel when a second begin starts before it finishes", async () => {
    const travel = makeTravel();
    const first = await travel.begin(END);
    vi.mocked(setFrame).mockClear();

    const second = await travel.begin({ x: 100, y: 517 });

    expect(setFrame).toHaveBeenCalledTimes(2);
    // The first travel's own end call, parking at its own (unmoved) origin.
    expect(setFrame).toHaveBeenNthCalledWith(1, {
      x: START.x,
      y: START.y,
      width: SIZE.width,
      height: SIZE.height,
    });
    expect(travel.current()).toBe(second.win);
    expect(travel.current()).not.toBe(first.win);
  });

  it("keeps current() non-null until the end frame call resolves", async () => {
    const travel = makeTravel();
    const t = await travel.begin(END);
    let resolveEnd!: () => void;
    vi.mocked(setFrame).mockImplementation(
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
    vi.mocked(setFrame).mockClear();
    let resolveEnd!: () => void;
    vi.mocked(setFrame).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveEnd = resolve;
        }),
    );

    const first = t.end();
    const second = t.end();
    expect(second).toBe(first);
    expect(setFrame).toHaveBeenCalledTimes(1);

    resolveEnd();
    await first;
  });

  it("resumes the guard, clears the view and rethrows when begin's own frame call rejects", async () => {
    setFrame = vi.fn<ScreenWindow["setFrame"]>(async () => {
      throw new Error("boom");
    });
    frame.setFrame = setFrame;
    const travel = makeTravel();

    await expect(travel.begin(END)).rejects.toThrow("boom");

    expect(viewWindows.at(-1)).toBeNull();
    expect(setKeepOnScreenPaused).toHaveBeenLastCalledWith(false);
    expect(travel.current()).toBeNull();
  });

  it("clears the view and resumes the guard when end's own frame call rejects", async () => {
    const travel = makeTravel();
    const t = await travel.begin(END);
    viewWindows.length = 0;
    vi.mocked(setFrame).mockImplementation(async () => {
      throw new Error("boom");
    });

    await expect(t.end()).rejects.toThrow("boom");

    expect(viewWindows).toEqual([null]);
    expect(setKeepOnScreenPaused).toHaveBeenCalledWith(false);
    expect(travel.current()).toBeNull();
  });

  it("forwards every call to the real window once the virtual window has ended", async () => {
    const travel = makeTravel();
    const t = await travel.begin(END);
    await t.win.moveTo(END.x, END.y);
    await t.end();
    vi.mocked(frame.moveTo).mockClear();
    vi.mocked(frame.setFrame).mockClear();

    await t.win.moveTo(123, 456);
    await t.win.setFrame({ x: 1, y: 2, width: 3, height: 4 });
    const next = await t.win.frame();

    expect(frame.moveTo).toHaveBeenCalledWith(123, 456);
    expect(frame.setFrame).toHaveBeenCalledWith({ x: 1, y: 2, width: 3, height: 4 });
    expect(next).toEqual({ ...START, ...SIZE });
  });

  it("abort() ends an active travel and resolves once it lands", async () => {
    const travel = makeTravel();
    await travel.begin(END);
    let resolveEnd!: () => void;
    vi.mocked(setFrame).mockImplementation(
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
    setFrame = vi.fn<ScreenWindow["setFrame"]>(() => {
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
    frame.setFrame = setFrame;
    const travel = makeTravel();

    const begun = travel.begin(END);
    const aborted = travel.abort();
    let abortResolved = false;
    void aborted.then(() => {
      abortResolved = true;
    });
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(setFrame).toHaveBeenCalledTimes(1); // begin's own park call only so far

    resolveBeginFrame();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    // The begin frame call landed; the abort-triggered end call is now in flight.
    expect(setFrame).toHaveBeenCalledTimes(2);
    expect(abortResolved).toBe(false);

    resolveEndFrame();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(abortResolved).toBe(true);

    // begin() itself only resolves once the chained end has landed, with a window that
    // already forwards to the real one.
    const t = await begun;
    await t.win.moveTo(1, 2);
    expect(frame.moveTo).toHaveBeenCalledWith(1, 2);
  });

  it("includes a via origin in the frame's bounding box", async () => {
    const travel = makeTravel();
    const via = { x: -1200, y: 517 };

    await travel.begin(END, [via]);

    // Bounding box of start [300,700]×[517,1117], end [-700,-300]×[-600,0], and
    // via [-1200,-800]×[517,1117].
    expect(setFrame).toHaveBeenCalledWith({ x: -1200, y: -600, width: 1900, height: 1717 });
  });
});
