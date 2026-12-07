// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScreenMonitor, ScreenWindow } from "../../io/window/geometry/screen-geometry";
import {
  createWindowGeometrySettings,
  type StoredWindowGeometry,
} from "../../settings/panels/window-geometry-settings";
import { createWindowGeometry } from "./wire-window-geometry";

function memoryStorage() {
  let saved: StoredWindowGeometry | null = null;
  return {
    load: (): StoredWindowGeometry | null => saved,
    save: (s: StoredWindowGeometry): void => {
      saved = s;
    },
  };
}

function fakeFrame() {
  const state = { x: 10, y: 20, width: 300, height: 400 };
  const frame = {
    frame: vi.fn(async () => ({
      x: state.x,
      y: state.y,
      width: state.width,
      height: state.height,
    })),
    moveTo: vi.fn(async (x: number, y: number) => {
      state.x = x;
      state.y = y;
    }),
    setFrame: vi.fn(async (rect: { x: number; y: number; width: number; height: number }) => {
      state.x = rect.x;
      state.y = rect.y;
      state.width = rect.width;
      state.height = rect.height;
    }),
  };
  return { state, frame: frame as unknown as ScreenWindow };
}

describe("createWindowGeometry", () => {
  /** The §2 measured layout: the 2x built-in and the 1x display above it. */
  const BUILTIN: ScreenMonitor = {
    bounds: { x: 0, y: 0, width: 1728, height: 1117 },
    workArea: { x: 0, y: 0, width: 1728, height: 1117 },
    scaleFactor: 2,
  };
  const UPPER_RIGHT: ScreenMonitor = {
    bounds: { x: 878, y: -1080, width: 1920, height: 1080 },
    workArea: { x: 878, y: -1080, width: 1920, height: 1080 },
    scaleFactor: 1,
  };
  const MONITORS = [BUILTIN, UPPER_RIGHT];

  beforeEach(() => {
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 0;
    });
  });

  it("boot applies a stored rect through setFrame", async () => {
    const storage = memoryStorage();
    storage.save({ x: 11, y: 22, width: 500, height: 700 });
    const { frame } = fakeFrame();
    const wiring = createWindowGeometry({
      store: createWindowGeometrySettings({ storage }),
      frame,
      listMonitors: async () => MONITORS,
    });
    await wiring.apply();
    expect(frame.setFrame).toHaveBeenCalledExactlyOnceWith({
      x: 11,
      y: 22,
      width: 500,
      height: 700,
    });
  });

  it("a drag release saves the live position", async () => {
    const storage = memoryStorage();
    const { frame } = fakeFrame();
    const wiring = createWindowGeometry({
      store: createWindowGeometrySettings({ storage }),
      frame,
      listMonitors: async () => [],
    });
    await wiring.onDragReleased();
    expect(storage.load()).toEqual({ x: 10, y: 20 });
  });

  it("a resize saves the applied bounds", () => {
    const storage = memoryStorage();
    const { frame } = fakeFrame();
    const wiring = createWindowGeometry({
      store: createWindowGeometrySettings({ storage }),
      frame,
      listMonitors: async () => [],
    });
    wiring.onResizeApplied({ x: 50, y: 60, width: 424, height: 636 });
    expect(storage.load()).toEqual({ x: 50, y: 60, width: 424, height: 636 });
  });

  it("apply waits until the page has the applied size before resolving", async () => {
    // jsdom's viewport starts at 1024×768; the page catches up on the third frame.
    let raf = 0;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      raf += 1;
      if (raf === 3) {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: 500 });
        Object.defineProperty(window, "innerHeight", { configurable: true, value: 700 });
      }
      cb(0);
      return raf;
    });
    const storage = memoryStorage();
    storage.save({ x: 11, y: 22, width: 500, height: 700 });
    const { frame } = fakeFrame();
    const wiring = createWindowGeometry({
      store: createWindowGeometrySettings({ storage }),
      frame,
      listMonitors: async () => [],
    });
    let pageSizeAtResolve = "";
    const done = wiring.apply().then(() => {
      pageSizeAtResolve = `${window.innerWidth}x${window.innerHeight}`;
    });
    await done;
    expect(pageSizeAtResolve).toBe("500x700");
  });

  it("a stored rect whose centre is on a monitor is clamped into its work area", async () => {
    const storage = memoryStorage();
    storage.save({ x: 2500, y: -400, width: 400, height: 300 });
    const { frame } = fakeFrame();
    const wiring = createWindowGeometry({
      store: createWindowGeometrySettings({ storage }),
      frame,
      listMonitors: async () => MONITORS,
    });
    await wiring.apply();
    // The 1x display's right work-area edge 2798 minus the 400-point width.
    expect(frame.setFrame).toHaveBeenCalledExactlyOnceWith({
      x: 2398,
      y: -400,
      width: 400,
      height: 300,
    });
  });
});
