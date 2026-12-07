/**
 * keep-on-screen.test.ts — the off-screen recovery math and its debounced onMoved/onResized wiring.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  attachKeepOnScreen,
  createKeepOnScreenPause,
  type KeepOnScreenWindow,
  keepOnScreen,
} from "./keep-on-screen";
import type { ScreenMonitor } from "./screen-geometry";

/** Mirrors the module's own debounce ceiling. */
const IDLE_MS = 300;

const LEFT: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1080 },
  scaleFactor: 1,
};

const RIGHT: ScreenMonitor = {
  bounds: { x: 1920, y: 0, width: 1280, height: 1024 },
  workArea: { x: 1920, y: 0, width: 1280, height: 1024 },
  scaleFactor: 1,
};

/** Vertically offset from LEFT, with a 280px horizontal gap — creates a corner gap region. */
const GAPPED_RIGHT: ScreenMonitor = {
  bounds: { x: 2200, y: 500, width: 1280, height: 1024 },
  workArea: { x: 2200, y: 500, width: 1280, height: 1024 },
  scaleFactor: 1,
};

/** The side-by-side layout: a 2x screen and a 1x screen beside it in screen points. */
const LEFT_2X: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1728, height: 1117 },
  workArea: { x: 0, y: 0, width: 1728, height: 1117 },
  scaleFactor: 2,
};

const RIGHT_1X: ScreenMonitor = {
  bounds: { x: 1728, y: 0, width: 1920, height: 1080 },
  workArea: { x: 1728, y: 0, width: 1920, height: 1080 },
  scaleFactor: 1,
};

describe("keepOnScreen", () => {
  it("passes when the center sits inside a monitor", () => {
    expect(keepOnScreen([LEFT], { x: 800, y: 400 }, { width: 200, height: 100 })).toBeNull();
  });

  it("pushes a window dragged past the right edge so half the overhang remains", () => {
    const result = keepOnScreen([LEFT], { x: 1800, y: 400 }, { width: 400, height: 300 });
    expect(result).toEqual({ x: 1718, y: 400 });
  });

  it("pushes a window dragged past the top edge", () => {
    const result = keepOnScreen([LEFT], { x: 800, y: -150 }, { width: 300, height: 200 });
    expect(result).toEqual({ x: 800, y: -100 });
  });

  it("pushes a window dragged past the left edge", () => {
    const result = keepOnScreen([LEFT], { x: -250, y: 400 }, { width: 300, height: 200 });
    expect(result).toEqual({ x: -150, y: 400 });
  });

  it("pushes a window dragged past the bottom edge", () => {
    const result = keepOnScreen([LEFT], { x: 800, y: 1000 }, { width: 300, height: 200 });
    expect(result).toEqual({ x: 800, y: 978 });
  });

  it("passes a window straddling the seam of two monitors when the center sits in the second", () => {
    const result = keepOnScreen([LEFT, RIGHT], { x: 1750, y: 400 }, { width: 400, height: 300 });
    expect(result).toBeNull();
  });

  it("pushes to the nearest monitor when the center lands in a gap between misaligned monitors", () => {
    const result = keepOnScreen(
      [LEFT, GAPPED_RIGHT],
      { x: 1950, y: 0 },
      { width: 200, height: 200 },
    );
    expect(result).toEqual({ x: 1818, y: 0 });
  });

  it("passes when there are no monitors to push against", () => {
    expect(keepOnScreen([], { x: 800, y: 400 }, { width: 200, height: 100 })).toBeNull();
  });

  it("passes an overhang under half the width when the check is center-only (no inset)", () => {
    // Right edge at 2000 overhangs the 1920 boundary by 80px, under half the 300px width —
    // the center (1850) still sits on screen.
    const result = keepOnScreen([LEFT], { x: 1700, y: 400 }, { width: 300, height: 200 });
    expect(result).toBeNull();
  });

  it("pushes the whole window on screen when inset is half its size", () => {
    const size = { width: 300, height: 200 };
    const result = keepOnScreen([LEFT], { x: 1700, y: 400 }, size, {
      x: size.width / 2,
      y: size.height / 2,
    });
    // Right edge lands EDGE_INSET_PX inside the monitor's right edge: 1920 - 300 - 2 = 1618.
    expect(result).toEqual({ x: 1618, y: 400 });
  });

  it("pushes a window in the mixed-scale layout onto the 1x screen", () => {
    const result = keepOnScreen(
      [LEFT_2X, RIGHT_1X],
      { x: 2000, y: 1500 },
      { width: 400, height: 600 },
    );
    expect(result).toEqual({ x: 2000, y: 778 });
  });
});

describe("attachKeepOnScreen", () => {
  let win: KeepOnScreenWindow;
  let pos: { x: number; y: number };
  let size: { width: number; height: number };
  let onMovedCb: () => void;
  let onResizedCb: () => void;
  let listMonitors: () => Promise<ScreenMonitor[]>;

  beforeEach(() => {
    vi.useFakeTimers();
    pos = { x: 1800, y: 400 };
    size = { width: 400, height: 300 };
    onMovedCb = () => {};
    onResizedCb = () => {};
    listMonitors = vi.fn(async () => [LEFT]);
    win = {
      frame: vi.fn(async () => ({ ...pos, ...size })),
      moveTo: vi.fn(async (x: number, y: number) => {
        pos = { x, y };
      }),
      onMoved: vi.fn(async (cb: () => void) => {
        onMovedCb = cb;
        return () => {};
      }),
      onResized: vi.fn(async (cb: () => void) => {
        onResizedCb = cb;
        return () => {};
      }),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("runs one startup pass right after wiring, since opening emits no move event", async () => {
    await attachKeepOnScreen(win, listMonitors);
    await vi.runOnlyPendingTimersAsync();

    expect(win.moveTo).toHaveBeenCalledTimes(1);
    expect(win.moveTo).toHaveBeenCalledWith(1718, 400);
  });

  it("does not re-trigger once the pushed position already sits on screen", async () => {
    await attachKeepOnScreen(win, listMonitors);
    await vi.runOnlyPendingTimersAsync(); // startup pass pushes to {x:1718, y:400}
    vi.mocked(win.moveTo).mockClear();

    onMovedCb(); // the guard's own setPosition re-fires onMoved
    await vi.advanceTimersByTimeAsync(IDLE_MS);

    expect(win.moveTo).not.toHaveBeenCalled();
  });

  it("evaluates on a resize too, since resizing emits no move event", async () => {
    await attachKeepOnScreen(win, listMonitors);
    await vi.runOnlyPendingTimersAsync(); // startup pass pushes to {x:1718, y:400}
    vi.mocked(win.moveTo).mockClear();

    pos = { x: 1800, y: 400 }; // back off-screen, as if the content grew past the edge
    onResizedCb();
    await vi.advanceTimersByTimeAsync(IDLE_MS);

    expect(win.moveTo).toHaveBeenCalledWith(1718, 400);
  });

  it("collapses a storm of onMoved events into a single evaluation after the idle window", async () => {
    await attachKeepOnScreen(win, listMonitors);
    await vi.runOnlyPendingTimersAsync(); // drain the startup pass
    vi.mocked(win.moveTo).mockClear();
    vi.mocked(win.frame).mockClear();

    pos = { x: 100, y: 100 }; // back on screen, so the storm itself should settle quiet
    onMovedCb();
    vi.advanceTimersByTime(100);
    onMovedCb();
    vi.advanceTimersByTime(100);
    onMovedCb();
    await vi.advanceTimersByTimeAsync(300);

    expect(win.frame).toHaveBeenCalledTimes(1);
    expect(win.moveTo).not.toHaveBeenCalled();
  });

  it("pushes the whole window on screen when wholeWindow reads the current frame", async () => {
    size = { width: 300, height: 200 };
    pos = { x: 1700, y: 400 }; // overhangs the right edge, but the center is still on screen

    await attachKeepOnScreen(win, listMonitors, { wholeWindow: true });
    await vi.runOnlyPendingTimersAsync();

    expect(win.moveTo).toHaveBeenCalledWith(1618, 400);
  });

  it("stops evaluating after the returned dispose runs", async () => {
    const handle = await attachKeepOnScreen(win, listMonitors);
    await vi.runOnlyPendingTimersAsync();
    vi.mocked(win.moveTo).mockClear();
    vi.mocked(win.frame).mockClear();

    handle.dispose();
    onMovedCb();
    await vi.advanceTimersByTimeAsync(300);

    expect(win.frame).not.toHaveBeenCalled();
    expect(win.moveTo).not.toHaveBeenCalled();
  });

  it("does not push a moved event while paused", async () => {
    const pause = createKeepOnScreenPause();
    await attachKeepOnScreen(win, listMonitors, { pause });
    await vi.runOnlyPendingTimersAsync(); // startup pass pushes to {x:1718, y:400}
    vi.mocked(win.moveTo).mockClear();

    pause.setPaused("travel", true);
    pos = { x: 1800, y: 400 }; // back off-screen
    onMovedCb();
    await vi.advanceTimersByTimeAsync(IDLE_MS);

    expect(win.moveTo).not.toHaveBeenCalled();
  });

  it("clears a timer already pending when paused", async () => {
    const pause = createKeepOnScreenPause();
    await attachKeepOnScreen(win, listMonitors, { pause });
    await vi.runOnlyPendingTimersAsync(); // startup pass pushes to {x:1718, y:400}
    vi.mocked(win.moveTo).mockClear();

    pos = { x: 1800, y: 400 }; // back off-screen
    onMovedCb(); // schedules the debounced evaluation
    pause.setPaused("travel", true);
    await vi.advanceTimersByTimeAsync(IDLE_MS);

    expect(win.moveTo).not.toHaveBeenCalled();
  });

  it("does not push when paused arrives while an evaluation already in flight is awaiting monitors", async () => {
    const pause = createKeepOnScreenPause();
    await attachKeepOnScreen(win, listMonitors, { pause });
    await vi.runOnlyPendingTimersAsync(); // startup pass pushes to {x:1718, y:400}
    vi.mocked(win.moveTo).mockClear();

    pos = { x: 1800, y: 400 }; // back off-screen
    let resolveMonitors!: (monitors: ScreenMonitor[]) => void;
    vi.mocked(listMonitors).mockImplementationOnce(
      () =>
        new Promise<ScreenMonitor[]>((resolve) => {
          resolveMonitors = resolve;
        }),
    );
    onMovedCb();
    await vi.advanceTimersByTimeAsync(IDLE_MS); // fires evaluate(), which awaits listMonitors()

    pause.setPaused("travel", true);
    resolveMonitors([LEFT]);
    for (let i = 0; i < 10; i++) await Promise.resolve();

    expect(win.moveTo).not.toHaveBeenCalled();
  });

  it("runs one evaluation on unpause when the window is off-screen", async () => {
    const pause = createKeepOnScreenPause();
    await attachKeepOnScreen(win, listMonitors, { pause });
    await vi.runOnlyPendingTimersAsync(); // startup pass pushes to {x:1718, y:400}
    vi.mocked(win.moveTo).mockClear();

    pause.setPaused("travel", true);
    pos = { x: 1800, y: 400 }; // back off-screen, while paused
    pause.setPaused("travel", false);
    await vi.runOnlyPendingTimersAsync();

    expect(win.moveTo).toHaveBeenCalledTimes(1);
    expect(win.moveTo).toHaveBeenCalledWith(1718, 400);
  });

  it("evaluates only when the last of two holders releases", async () => {
    const pause = createKeepOnScreenPause();
    await attachKeepOnScreen(win, listMonitors, { pause });
    await vi.runOnlyPendingTimersAsync(); // startup pass pushes to {x:1718, y:400}
    vi.mocked(win.moveTo).mockClear();

    pause.setPaused("travel", true);
    pause.setPaused("perch_follow", true);
    pos = { x: 1800, y: 400 }; // off-screen, while paused
    pause.setPaused("travel", false);
    await vi.runOnlyPendingTimersAsync();
    expect(win.moveTo).not.toHaveBeenCalled();

    pause.setPaused("perch_follow", false);
    await vi.runOnlyPendingTimersAsync();
    expect(win.moveTo).toHaveBeenCalledTimes(1);
    expect(win.moveTo).toHaveBeenCalledWith(1718, 400);
  });

  it("applies a hold taken before the guard attached", async () => {
    const pause = createKeepOnScreenPause();
    pause.setPaused("perch_follow", true);
    pos = { x: 1800, y: 400 }; // off-screen at attach

    await attachKeepOnScreen(win, listMonitors, { pause });
    await vi.runOnlyPendingTimersAsync();
    expect(win.moveTo).not.toHaveBeenCalled();

    pause.setPaused("perch_follow", false);
    await vi.runOnlyPendingTimersAsync();
    expect(win.moveTo).toHaveBeenCalledWith(1718, 400);
  });

  it("moves the window by the delta that brings her body box on screen when the window center is already on", async () => {
    pos = { x: 1650, y: 400 };
    size = { width: 400, height: 600 };

    await attachKeepOnScreen(win, listMonitors, {
      body: async () => ({ x: 1950, y: 500, width: 100, height: 200 }),
    });
    await vi.runOnlyPendingTimersAsync();

    expect(win.moveTo).toHaveBeenCalledWith(1568, 400);
  });
});
