/**
 * tauri-frame-window.test.ts — the one adapter that turns Tauri's physical window,
 * monitor and cursor geometry into screen points.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  invoke: vi.fn(),
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: vi.fn(),
  availableMonitors: vi.fn(),
  primaryMonitor: vi.fn(),
  cursorPosition: vi.fn(),
  Window: { getByLabel: vi.fn() },
}));

import { invoke } from "@tauri-apps/api/core";
import { LogicalPosition, LogicalSize, PhysicalPosition, PhysicalSize } from "@tauri-apps/api/dpi";
import {
  availableMonitors,
  cursorPosition,
  getCurrentWindow,
  primaryMonitor,
  Window,
} from "@tauri-apps/api/window";
import type { ScreenMonitor } from "./screen-geometry";
import {
  listScreenMonitors,
  placeFrameAtScale,
  primaryScreenMonitor,
  screenCursor,
  screenWindow,
  screenWindowByLabel,
  toCapturePoint,
} from "./tauri-frame-window";

type Point = { x: number; y: number };
type Size = { width: number; height: number };

/** The measured three-monitor layout, in screen points; the built-in keeps a 50-point menu bar. */
const BUILTIN: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1728, height: 1117 },
  workArea: { x: 0, y: 50, width: 1728, height: 1067 },
  scaleFactor: 2,
};
const UPPER_RIGHT: ScreenMonitor = {
  bounds: { x: 878, y: -1080, width: 1920, height: 1080 },
  workArea: { x: 878, y: -1080, width: 1920, height: 1080 },
  scaleFactor: 1,
};
const UPPER_LEFT: ScreenMonitor = {
  bounds: { x: -1042, y: -1080, width: 1920, height: 1080 },
  workArea: { x: -1042, y: -1080, width: 1920, height: 1080 },
  scaleFactor: 1,
};

/** One Tauri monitor as the OS reports it: physical px at its own scale. */
function physicalMonitor(over: {
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
  workArea?: { x: number; y: number; width: number; height: number };
}) {
  return {
    name: "",
    scaleFactor: over.scaleFactor,
    position: { x: over.x, y: over.y },
    size: { width: over.width, height: over.height },
    workArea: {
      position: { x: over.workArea?.x ?? over.x, y: over.workArea?.y ?? over.y },
      size: {
        width: over.workArea?.width ?? over.width,
        height: over.workArea?.height ?? over.height,
      },
    },
  };
}

function fakeWindow(
  over: {
    label?: string;
    position?: Point;
    size?: Size;
    innerPosition?: Point;
    innerSize?: Size;
    scale?: number;
    focused?: boolean;
    fullscreen?: boolean;
  } = {},
) {
  return {
    label: over.label ?? "main",
    isFocused: vi.fn(async () => over.focused ?? false),
    isFullscreen: vi.fn(async () => over.fullscreen ?? false),
    outerPosition: vi.fn(async () => ({ ...(over.position ?? { x: 0, y: 0 }) })),
    outerSize: vi.fn(async () => ({ ...(over.size ?? { width: 0, height: 0 }) })),
    innerPosition: vi.fn(async () => ({ ...(over.innerPosition ?? { x: 0, y: 0 }) })),
    innerSize: vi.fn(async () => ({ ...(over.innerSize ?? { width: 0, height: 0 }) })),
    scaleFactor: vi.fn(async () => over.scale ?? 2),
    setPosition: vi.fn(async (_pos: Point) => {}),
    setSize: vi.fn(async (_size: Size) => {}),
    onMoved: vi.fn(async (_cb: () => void) => () => {}),
  };
}
type FakeWin = ReturnType<typeof fakeWindow>;

const asWindow = (win: FakeWin): Window => win as unknown as Window;

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("tauri-frame-window", () => {
  beforeEach(() => {
    vi.stubGlobal("navigator", { platform: "Linux" });
    vi.mocked(invoke).mockResolvedValue(undefined as never);
    vi.mocked(getCurrentWindow).mockReturnValue(asWindow(fakeWindow({ label: "main" })));
    vi.mocked(availableMonitors).mockResolvedValue([]);
    vi.mocked(primaryMonitor).mockResolvedValue(null);
    vi.mocked(cursorPosition).mockResolvedValue({ x: 0, y: 0 } as never);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lists the physical monitors in screen points", async () => {
    vi.mocked(availableMonitors).mockResolvedValue([
      physicalMonitor({
        x: 0,
        y: 0,
        width: 3456,
        height: 2234,
        scaleFactor: 2,
        workArea: { x: 0, y: 100, width: 3456, height: 2134 },
      }),
      physicalMonitor({ x: 878, y: -1080, width: 1920, height: 1080, scaleFactor: 1 }),
      physicalMonitor({ x: -1042, y: -1080, width: 1920, height: 1080, scaleFactor: 1 }),
    ] as never);

    await expect(listScreenMonitors()).resolves.toEqual([BUILTIN, UPPER_RIGHT, UPPER_LEFT]);
  });

  it("finds a window by its Tauri label with its frame, move, focus and fullscreen state, or null when gone", async () => {
    const win = fakeWindow({
      label: "settings-1",
      position: { x: 200, y: 100 },
      size: { width: 800, height: 1200 },
      scale: 2,
      focused: true,
      fullscreen: true,
    });
    vi.mocked(Window.getByLabel).mockResolvedValue(asWindow(win) as never);

    const found = await screenWindowByLabel("settings-1");

    expect(vi.mocked(Window.getByLabel)).toHaveBeenCalledWith("settings-1");
    expect(await found?.frame()).toEqual({ x: 100, y: 50, width: 400, height: 600 });
    await found?.moveTo(10.5, 20);
    expect(win.setPosition).toHaveBeenCalledWith(new LogicalPosition(10.5, 20));
    await expect(found?.isFocused()).resolves.toBe(true);
    await expect(found?.isFullscreen()).resolves.toBe(true);
    vi.mocked(Window.getByLabel).mockResolvedValue(null);
    await expect(screenWindowByLabel("settings-2")).resolves.toBeNull();
  });

  it("maps the primary monitor into screen points", async () => {
    vi.mocked(primaryMonitor).mockResolvedValue(
      physicalMonitor({
        x: 0,
        y: 0,
        width: 3456,
        height: 2234,
        scaleFactor: 2,
        workArea: { x: 0, y: 100, width: 3456, height: 2134 },
      }) as never,
    );

    await expect(primaryScreenMonitor()).resolves.toEqual(BUILTIN);
  });

  it.each([
    [2, { x: 100, y: 50, width: 400, height: 600 }],
    [0, { x: 200, y: 100, width: 800, height: 1200 }],
  ])("reads the outer frame in points at scale %d", async (scale, expected) => {
    const win = fakeWindow({
      position: { x: 200, y: 100 },
      size: { width: 800, height: 1200 },
      scale,
    });

    await expect(screenWindow(asWindow(win)).frame()).resolves.toEqual(expected);
  });

  it("reads the webview's content frame in points", async () => {
    const win = fakeWindow({
      innerPosition: { x: 40, y: 60 },
      innerSize: { width: 400, height: 600 },
      scale: 2,
    });

    await expect(screenWindow(asWindow(win)).contentFrame()).resolves.toEqual({
      x: 20,
      y: 30,
      width: 200,
      height: 300,
    });
  });

  it("moves the window to a logical position without rounding", async () => {
    const win = fakeWindow();

    await screenWindow(asWindow(win)).moveTo(10.5, 20);

    expect(win.setPosition).toHaveBeenCalledWith(new LogicalPosition(10.5, 20));
  });

  it("sets this window's frame through set_frame_logical", async () => {
    const win = fakeWindow({ label: "main" });

    await screenWindow(asWindow(win)).setFrame({ x: 10, y: 20, width: 400, height: 600 });

    expect(invoke).toHaveBeenCalledWith("set_frame_logical", {
      x: 10,
      y: 20,
      width: 400,
      height: 600,
    });
    expect(win.setSize).not.toHaveBeenCalled();
    expect(win.setPosition).not.toHaveBeenCalled();
  });

  it("sets another window's frame with a size then a position", async () => {
    const win = fakeWindow({ label: "popover" });

    await screenWindow(asWindow(win)).setFrame({ x: 10, y: 20, width: 400, height: 600 });

    expect(win.setSize).toHaveBeenCalledWith(new LogicalSize(400, 600));
    expect(win.setPosition).toHaveBeenCalledWith(new LogicalPosition(10, 20));
    expect(win.setSize.mock.invocationCallOrder[0]).toBeLessThan(
      win.setPosition.mock.invocationCallOrder[0],
    );
    expect(invoke).not.toHaveBeenCalled();
  });

  it("reports each move as the frame's origin in points", async () => {
    const win = fakeWindow({
      position: { x: 200, y: 100 },
      size: { width: 800, height: 1200 },
      scale: 2,
    });
    const moved = vi.fn();

    await screenWindow(asWindow(win)).onMoved(moved);
    expect(win.onMoved).toHaveBeenCalledTimes(1);
    win.onMoved.mock.calls[0][0]();
    await flush();

    expect(moved).toHaveBeenCalledWith({ x: 100, y: 50 });
  });

  it("returns the window's backing scale for a physical-px peer", async () => {
    const win = fakeWindow({ scale: 2 });

    await expect(screenWindow(asWindow(win)).backingScale()).resolves.toBe(2);
  });

  it("macOS: divides the cursor by the primary monitor's scale", async () => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    const win = fakeWindow({ scale: 1 });
    vi.mocked(primaryMonitor).mockResolvedValue(
      physicalMonitor({ x: 0, y: 0, width: 3456, height: 2234, scaleFactor: 2 }) as never,
    );
    vi.mocked(cursorPosition).mockResolvedValue({ x: 3000, y: 400 } as never);

    await expect(screenCursor(asWindow(win)).point(true)).resolves.toEqual({ x: 1500, y: 200 });
  });

  it("macOS: a later point(false) reuses the cached scale", async () => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    const win = fakeWindow({ scale: 1 });
    vi.mocked(primaryMonitor).mockResolvedValue(
      physicalMonitor({ x: 0, y: 0, width: 3456, height: 2234, scaleFactor: 2 }) as never,
    );
    vi.mocked(cursorPosition).mockResolvedValue({ x: 3000, y: 400 } as never);
    const cursor = screenCursor(asWindow(win));

    await cursor.point(true);
    vi.mocked(cursorPosition).mockResolvedValue({ x: 1000, y: 200 } as never);
    vi.mocked(primaryMonitor).mockClear();
    await expect(cursor.point(false)).resolves.toEqual({ x: 500, y: 100 });

    expect(primaryMonitor).not.toHaveBeenCalled();
  });

  it("off macOS: divides the cursor by the window's scale", async () => {
    vi.stubGlobal("navigator", { platform: "Win32" });
    const win = fakeWindow({ scale: 2 });
    vi.mocked(primaryMonitor).mockResolvedValue(
      physicalMonitor({ x: 0, y: 0, width: 3456, height: 2234, scaleFactor: 1 }) as never,
    );
    vi.mocked(cursorPosition).mockResolvedValue({ x: 3000, y: 400 } as never);

    await expect(screenCursor(asWindow(win)).point(true)).resolves.toEqual({ x: 1500, y: 200 });
  });

  it("Windows: scales a screen point into the capture's physical px", () => {
    vi.stubGlobal("navigator", { platform: "Win32" });

    expect(toCapturePoint({ x: 10, y: 20 }, 1.5)).toEqual({ x: 15, y: 30 });
  });

  it("elsewhere: the screen point is already what the capture reads", () => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });

    expect(toCapturePoint({ x: 10, y: 20 }, 1.5)).toEqual({ x: 10, y: 20 });
  });

  it("Windows: writes the frame in physical px at the given scale", async () => {
    const win = fakeWindow();
    vi.mocked(getCurrentWindow).mockReturnValue(asWindow(win));

    await expect(placeFrameAtScale({ x: 10, y: 20, width: 100, height: 200 }, 1.5)).resolves.toBe(
      true,
    );

    expect(win.setSize).toHaveBeenCalledWith(new PhysicalSize(150, 300));
    expect(win.setPosition).toHaveBeenCalledWith(new PhysicalPosition(15, 30));
    expect(win.setSize.mock.invocationCallOrder[0]).toBeLessThan(
      win.setPosition.mock.invocationCallOrder[0],
    );
  });

  it("Windows: resolves false and writes nothing when the frame is already there", async () => {
    const win = fakeWindow({ position: { x: 15, y: 30 }, size: { width: 150, height: 300 } });
    vi.mocked(getCurrentWindow).mockReturnValue(asWindow(win));

    await expect(placeFrameAtScale({ x: 10, y: 20, width: 100, height: 200 }, 1.5)).resolves.toBe(
      false,
    );

    expect(win.setSize).not.toHaveBeenCalled();
    expect(win.setPosition).not.toHaveBeenCalled();
  });
});

describe("macOS frame read", () => {
  const FRAMES = {
    outer: { x: 1018, y: -760.5, width: 400, height: 600 },
    content: { x: 1018, y: -732.5, width: 400, height: 572 },
  };

  beforeEach(() => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    vi.mocked(invoke).mockResolvedValue(FRAMES as never);
  });

  it("macOS: reads the frame in one native read, not the physical position over a separately read scale", async () => {
    const win = fakeWindow({
      label: "pet-a",
      position: { x: 2036, y: -1521 },
      size: { width: 800, height: 1200 },
      scale: 1,
    });

    await expect(screenWindow(asWindow(win)).frame()).resolves.toEqual({
      x: 1018,
      y: -760.5,
      width: 400,
      height: 600,
    });
    expect(invoke).toHaveBeenCalledWith("window_frame_logical", { label: "pet-a" });
  });

  it("macOS: reads the content frame from the same native read", async () => {
    const win = fakeWindow({ label: "pet-a" });

    await expect(screenWindow(asWindow(win)).contentFrame()).resolves.toEqual({
      x: 1018,
      y: -732.5,
      width: 400,
      height: 572,
    });
  });
});
