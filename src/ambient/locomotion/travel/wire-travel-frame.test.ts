import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Tauri is the only boundary faked here: the pet window and the IPC command.
const env = vi.hoisted(() => ({
  native: {
    label: "pet",
    position: { x: 1, y: 2 },
    size: { width: 3, height: 4 },
    scale: 1,
  },
  invoke: vi.fn<typeof import("@tauri-apps/api/core").invoke>(),
  getCurrentWindow: vi.fn<typeof import("@tauri-apps/api/window").getCurrentWindow>(),
  availableMonitors: vi.fn<typeof import("@tauri-apps/api/window").availableMonitors>(),
  cursorPosition: vi.fn<typeof import("@tauri-apps/api/window").cursorPosition>(),
  primaryMonitor: vi.fn<typeof import("@tauri-apps/api/window").primaryMonitor>(),
}));

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  invoke: env.invoke,
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: env.getCurrentWindow,
  availableMonitors: env.availableMonitors,
  cursorPosition: env.cursorPosition,
  primaryMonitor: env.primaryMonitor,
}));

import type { Window } from "@tauri-apps/api/window";
import type { Renderer } from "../../../renderer";
import { wireTravelFrame } from "./wire-travel-frame";

const noopLog = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never;

const fakeWindow = {
  label: "pet",
  outerPosition: async () => ({ ...env.native.position }),
  outerSize: async () => ({ ...env.native.size }),
  scaleFactor: async () => env.native.scale,
  setPosition: async (pos: { x: number; y: number }) => {
    env.native.position = { x: pos.x, y: pos.y };
  },
  setSize: async (size: { width: number; height: number }) => {
    env.native.size = { width: size.width, height: size.height };
  },
};

function wire() {
  const viewWindows: Array<{ x: number; y: number; width: number; height: number } | null> = [];
  const setViewWindow = vi.fn<Renderer["setViewWindow"]>((view) => {
    viewWindows.push(view);
  });
  const resizeWith = vi.fn<Renderer["resizeWith"]>(async (framing, resizeWindow) => {
    viewWindows.push(framing.viewWindow);
    await resizeWindow();
  });
  const setKeepOnScreenPaused = vi.fn();
  const handle = wireTravelFrame({
    renderer: { setViewWindow, resizeWith },
    setKeepOnScreenPaused,
    log: noopLog,
  });
  return { handle, viewWindows, setKeepOnScreenPaused };
}

describe("wireTravelFrame", () => {
  beforeEach(() => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    vi.stubGlobal("navigator", { platform: "Linux" });
    env.native.position = { x: 1, y: 2 };
    env.native.size = { width: 3, height: 4 };
    env.native.scale = 1;
    env.invoke.mockImplementation((async (cmd: string, args?: unknown) => {
      if (cmd === "set_frame_logical") {
        const rect = args as { x: number; y: number; width: number; height: number };
        env.native.position = { x: rect.x, y: rect.y };
        env.native.size = { width: rect.width, height: rect.height };
      }
      return undefined;
    }) as never);
    env.getCurrentWindow.mockReturnValue(fakeWindow as unknown as Window);
    env.availableMonitors.mockResolvedValue([]);
    env.cursorPosition.mockResolvedValue({ x: 0, y: 0 } as never);
    env.primaryMonitor.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds the real frame's setFrame over the set_frame_logical command", async () => {
    const { handle } = wire();
    await handle.ready;

    await handle.frameWindow().setFrame({ x: 10, y: 20, width: 400, height: 600 });

    expect(env.invoke).toHaveBeenCalledWith("set_frame_logical", {
      x: 10,
      y: 20,
      width: 400,
      height: 600,
    });
    expect(env.native.position).toEqual({ x: 10, y: 20 });
    expect(env.native.size).toEqual({ width: 400, height: 600 });
  });

  it("pauses keep-on-screen while a travel is parked and resumes it when the travel ends", async () => {
    const { handle, setKeepOnScreenPaused } = wire();
    await handle.ready;

    const travel = await handle.travel.begin({ x: 5, y: 6 });
    expect(setKeepOnScreenPaused).toHaveBeenCalledWith(true);

    await travel.end();
    expect(setKeepOnScreenPaused.mock.calls).toEqual([[true], [false]]);
  });

  it("getWindow falls back to the real window while no travel is current", async () => {
    const { handle } = wire();
    await handle.ready;

    const win = handle.getWindow();

    await expect(win.frame()).resolves.toEqual({ x: 1, y: 2, width: 3, height: 4 });
  });

  it("getWindow returns the virtual window while a travel is current", async () => {
    const { handle, viewWindows } = wire();
    await handle.ready;
    const travel = await handle.travel.begin({ x: 5, y: 6 });

    const virtual = handle.getWindow();
    expect(virtual).not.toBe(handle.frameWindow());
    await virtual.moveTo(10, 20);

    await expect(virtual.frame()).resolves.toEqual({ x: 10, y: 20, width: 3, height: 4 });
    expect(viewWindows.at(-1)).toEqual({ x: 9, y: 18, width: 3, height: 4 });
    expect(env.native.size).toEqual({ width: 7, height: 8 });

    await travel.end();
    expect(handle.getWindow()).toBe(handle.frameWindow());
  });

  it("parks the real window over travel.begin's path and reports the virtual view", async () => {
    const { handle, viewWindows, setKeepOnScreenPaused } = wire();
    await handle.ready;

    await handle.travel.begin({ x: 5, y: 6 });

    expect(env.invoke).toHaveBeenCalledWith("set_frame_logical", {
      x: 1,
      y: 2,
      width: 7,
      height: 8,
    });
    expect(viewWindows).toEqual([{ x: 0, y: 0, width: 3, height: 4 }]);
    expect(setKeepOnScreenPaused).toHaveBeenCalledWith(true);
  });

  it("widens the parked frame to cover travel.begin's via points", async () => {
    const { handle } = wire();
    await handle.ready;

    await handle.travel.begin({ x: 5, y: 6 }, [{ x: 7, y: 8 }]);

    expect(env.invoke).toHaveBeenCalledWith("set_frame_logical", {
      x: 1,
      y: 2,
      width: 9,
      height: 10,
    });
  });

  it("abort() parks the real window at the virtual window's current rect and clears the view", async () => {
    const { handle, viewWindows, setKeepOnScreenPaused } = wire();
    await handle.ready;
    await handle.travel.begin({ x: 5, y: 6 });
    await handle.getWindow().moveTo(5, 6);

    await handle.abort();

    expect(env.invoke).toHaveBeenLastCalledWith("set_frame_logical", {
      x: 5,
      y: 6,
      width: 3,
      height: 4,
    });
    expect(viewWindows.at(-1)).toBeNull();
    expect(setKeepOnScreenPaused).toHaveBeenLastCalledWith(false);
  });

  it("abort() resolves even before the real frame is wired", async () => {
    const { handle } = wire();

    await expect(handle.abort()).resolves.toBeUndefined();
    await handle.ready;
  });

  it("resolves ready after dispose", async () => {
    const { handle } = wire();
    handle.dispose();

    await expect(handle.ready).resolves.toBeUndefined();
  });
});
