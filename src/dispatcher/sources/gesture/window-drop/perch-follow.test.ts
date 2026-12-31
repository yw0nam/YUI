/**
 * perch-follow.test.ts — a seated character follows her host window, driven through
 * createPerchFollow with a fake bounds read, window and timers.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WindowRect } from "../../../../contract";
import type { ScreenMonitor } from "../../../../io/window/geometry/screen-geometry";
import { createPerchFollow } from "./perch-follow";
import { makeFootprint, makePerchSource, win } from "./test-helpers";

/** The measured three-monitor layout, in screen points: the built-in 2x and two 1x externals. */
const MONITORS: ScreenMonitor[] = [
  {
    bounds: { x: 0, y: 0, width: 1728, height: 1117 },
    workArea: { x: 0, y: 0, width: 1728, height: 1117 },
    scaleFactor: 2,
  },
  {
    bounds: { x: 878, y: -1080, width: 1920, height: 1080 },
    workArea: { x: 878, y: -1080, width: 1920, height: 1080 },
    scaleFactor: 1,
  },
  {
    bounds: { x: -1042, y: -1080, width: 1920, height: 1080 },
    workArea: { x: -1042, y: -1080, width: 1920, height: 1080 },
    scaleFactor: 1,
  },
];

/** One 16 ms follow step. */
const step = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(16);
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/**
 * The host starts at (300, 400, 520 wide), window number 7. The pet window sits at (260, 370)
 * in screen points with seat offset (40, 30), so the seat is (300, 400): the host's top-left
 * corner.
 */
function follow(timers = { setInterval, clearInterval }) {
  const host = { rect: win({ windowNumber: 7 }) as WindowRect | null };
  const windowBounds = vi.fn(async () => host.rect);
  let petOrigin = { x: 260, y: 370 };
  const petWindow = {
    frame: vi.fn(async () => ({ ...petOrigin, width: 400, height: 600 })),
    moveTo: vi.fn(async (x: number, y: number) => {
      petOrigin = { x, y };
    }),
  };
  const perch = makePerchSource();
  const onLost = vi.fn();
  const setGuardPaused = vi.fn();
  const subject = createPerchFollow({
    windowBounds,
    getWindow: () => petWindow,
    footprint: async () => makeFootprint(petOrigin),
    renderer: perch.renderer,
    listMonitors: async () => MONITORS,
    setGuardPaused,
    ...timers,
  });
  return {
    subject,
    host,
    windowBounds,
    petWindow,
    perch,
    onLost,
    setGuardPaused,
    setOrigin: (next: { x: number; y: number }) => {
      petOrigin = next;
    },
  };
}

describe("perch-follow", () => {
  it("moves nothing on the first step, which only reads the baseline", async () => {
    const { subject, windowBounds, petWindow, onLost } = follow();
    subject.start(7, onLost);
    await step();

    expect(windowBounds).toHaveBeenCalledTimes(1);
    expect(windowBounds).toHaveBeenCalledWith(7);
    expect(petWindow.moveTo).not.toHaveBeenCalled();
  });

  it.each([
    { dx: 100, dy: 50, to: [360, 420] },
    { dx: -30, dy: 0, to: [230, 370] },
    { dx: 0, dy: -20, to: [260, 350] },
  ])("moves the pet window by the host's ($dx, $dy) in points", async ({ dx, dy, to }) => {
    const { subject, host, petWindow, onLost } = follow();
    subject.start(7, onLost);
    await step();

    host.rect = win({ windowNumber: 7, x: 300 + dx, y: 400 + dy });
    await step();

    expect(petWindow.moveTo).toHaveBeenCalledTimes(1);
    expect(petWindow.moveTo).toHaveBeenCalledWith(to[0], to[1]);
  });

  it("asks the OS for the host's bounds alone while the host stands still", async () => {
    const { subject, windowBounds, petWindow, onLost } = follow();
    subject.start(7, onLost);
    for (let i = 0; i < 5; i++) await step();

    expect(windowBounds).toHaveBeenCalledTimes(5);
    expect(petWindow.frame).toHaveBeenCalledTimes(1);
  });

  it("follows only y when the width changes", async () => {
    const { subject, host, petWindow, onLost } = follow();
    subject.start(7, onLost);
    await step();

    // The left edge grows out by 50 and the top edge moves down 50: x changes with the width.
    host.rect = win({ windowNumber: 7, x: 250, y: 450, width: 570 });
    await step();

    expect(petWindow.moveTo).toHaveBeenCalledWith(260, 420);
    expect(onLost).not.toHaveBeenCalled();
  });

  it("loses the seat once, as off_width, when the host shrinks past it, and stops", async () => {
    const info = vi.spyOn(console, "info");
    const { subject, host, windowBounds, onLost, setGuardPaused } = follow();
    subject.start(7, onLost);
    await step();

    host.rect = win({ windowNumber: 7, x: 500, width: 320 });
    await step();
    await step();
    await step();

    expect(onLost).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith("[YUI][perch-follow] perch.follow_lost", {
      reason: "off_width",
      windowNumber: 7,
      seat: { x: 300, y: 400 },
      host: { x: 500, y: 400, width: 320 },
    });
    expect(windowBounds).toHaveBeenCalledTimes(2);
    expect(setGuardPaused).toHaveBeenLastCalledWith(false);
  });

  it("loses the seat once, as off_screen, without moving when the move would put it off every monitor", async () => {
    const info = vi.spyOn(console, "info");
    const { subject, host, petWindow, onLost } = follow();
    subject.start(7, onLost);
    await step();

    // The seat would land at (300, 1200), below every monitor.
    host.rect = win({ windowNumber: 7, y: 1200 });
    await step();
    await step();

    expect(petWindow.moveTo).not.toHaveBeenCalled();
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith("[YUI][perch-follow] perch.follow_lost", {
      reason: "off_screen",
      windowNumber: 7,
      seat: { x: 300, y: 1200 },
      host: { x: 300, y: 1200, width: 520 },
    });
  });

  it("keeps the seat on the host when the pet window's scale changes mid-follow", async () => {
    const { subject, host, petWindow, setOrigin, onLost } = follow();
    subject.start(7, onLost);
    await step();

    // Mid-follow her window reads a new origin on the 2x monitor; her seat moves with it.
    setOrigin({ x: 400, y: 400 });
    host.rect = win({ windowNumber: 7, x: 400, y: 450 });
    await step();

    // The refreshed origin plus the host's (100, 50) delta keeps the same seat offset.
    expect(petWindow.moveTo).toHaveBeenLastCalledWith(360, 420);
    expect(petWindow.frame).toHaveBeenCalledTimes(2);
    expect(onLost).not.toHaveBeenCalled();
  });

  it("calls its timers detached, as WebKit's brand check requires", async () => {
    // A native timer throws when called as a method of anything but the window.
    const branded = <Args extends unknown[], R>(native: (...args: Args) => R) =>
      function (this: unknown, ...args: Args): R {
        if (this !== undefined && this !== globalThis) {
          throw new TypeError("Can only call Window.setInterval on instances of Window");
        }
        return native(...args);
      };
    const { subject, windowBounds, onLost } = follow({
      setInterval: branded(setInterval) as typeof setInterval,
      clearInterval: branded(clearInterval) as typeof clearInterval,
    });

    subject.start(7, onLost);
    await step();
    subject.stop();

    expect(windowBounds).toHaveBeenCalledTimes(1);
  });

  it("moves nothing while the renderer is not perched", async () => {
    const { subject, host, perch, petWindow, onLost } = follow();
    subject.start(7, onLost);
    await step();

    perch.state.perched = false;
    host.rect = win({ windowNumber: 7, x: 400, y: 450 });
    await step();
    await step();

    expect(petWindow.moveTo).not.toHaveBeenCalled();
    expect(onLost).not.toHaveBeenCalled();
  });

  it("pauses the keep-on-screen guard from start to stop and ignores a step left over from before a restart", async () => {
    const { subject, host, windowBounds, petWindow, setGuardPaused, onLost } = follow();
    subject.start(7, onLost);
    expect(setGuardPaused).toHaveBeenLastCalledWith(true);
    await step();

    // A step whose bounds read is still in flight when stop() runs.
    let resolveBounds!: (rect: WindowRect) => void;
    windowBounds.mockImplementationOnce(
      () =>
        new Promise<WindowRect>((resolve) => {
          resolveBounds = resolve;
        }),
    );
    await step();
    subject.stop();
    expect(setGuardPaused).toHaveBeenLastCalledWith(false);
    host.rect = win({ windowNumber: 7, x: 500, y: 500 });
    await step();
    await step();
    expect(windowBounds).toHaveBeenCalledTimes(2);

    // The left-over step resolves after a restart: it neither moves her nor sets the baseline.
    host.rect = win({ windowNumber: 7 });
    subject.start(7, onLost);
    resolveBounds(win({ windowNumber: 7, x: 400, y: 450 }));
    await step();
    await step();

    expect(petWindow.moveTo).not.toHaveBeenCalled();
  });

  it("keeps the next follow's baseline when a step blocked on the window move straddles stop and start", async () => {
    const { subject, host, petWindow, onLost } = follow();
    subject.start(7, onLost);
    await step();

    // The step's window move is still in flight when she is re-seated on window 8.
    let finishMove!: () => void;
    petWindow.moveTo.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishMove = resolve;
        }),
    );
    host.rect = win({ windowNumber: 7, x: 400, y: 450 });
    await step();
    subject.stop();
    host.rect = win({ windowNumber: 8, x: 900, y: 900 });
    subject.start(8, onLost);
    finishMove();
    await step();
    await step();

    expect(petWindow.moveTo).toHaveBeenCalledTimes(1);
  });
});
