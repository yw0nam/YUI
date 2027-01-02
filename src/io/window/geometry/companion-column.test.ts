// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";

const win = vi.hoisted(() => ({
  label: "message",
  setFocus: vi.fn(),
  startDragging: vi.fn(),
  setSize: vi.fn(),
  setPosition: vi.fn(),
  outerPosition: vi.fn(),
  outerSize: vi.fn(),
  scaleFactor: vi.fn(),
  onMoved: vi.fn(),
  onResized: vi.fn(),
  unlistenMoved: vi.fn(),
}));
const warn = vi.hoisted(() => vi.fn());

vi.mock(
  "../../../logger",
  () =>
    ({
      createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() }),
    }) satisfies Partial<typeof import("../../../logger")>,
);

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));
vi.mock(
  "../../../tauri-env",
  () =>
    ({
      isTauri: () => true,
      isMacOS: () => true,
      isWindows: () => false,
    }) satisfies Partial<typeof import("../../../tauri-env")>,
);
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => win,
  availableMonitors: async () => [],
}));
vi.mock("@tauri-apps/api/dpi", () => ({
  LogicalPosition: class {},
  LogicalSize: class {},
  PhysicalPosition: class {},
  PhysicalSize: class {},
}));

import { invoke } from "@tauri-apps/api/core";
import { focusWindow, startDragging, wireCompanionColumn } from "./companion-column";

beforeEach(() => {
  win.outerPosition.mockResolvedValue({ x: 10, y: 20 });
  win.outerSize.mockResolvedValue({ width: 340, height: 44 });
  win.scaleFactor.mockResolvedValue(1);
  vi.mocked(invoke).mockResolvedValue({
    outer: { x: 10, y: 20, width: 340, height: 44 },
    content: { x: 10, y: 20, width: 340, height: 44 },
  } as never);
  // The first listener is the window's own report; the guard registers the second one.
  win.onMoved.mockResolvedValueOnce(win.unlistenMoved).mockResolvedValue(() => {});
  win.onResized.mockResolvedValue(() => {});
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

it("focuses and drags the current window, and swallows a failure", async () => {
  await focusWindow("unified");
  await startDragging("unified");
  expect(win.setFocus).toHaveBeenCalledOnce();
  expect(win.startDragging).toHaveBeenCalledOnce();

  win.setFocus.mockRejectedValueOnce(new Error("denied"));
  await expect(focusWindow("unified")).resolves.toBeUndefined();
  expect(warn).toHaveBeenCalledWith("focus_failed", { window: "unified", error: "Error: denied" });
});

it.each([
  false,
  true,
])("records position only while its owning window is active (disposed: %s)", async (disposed) => {
  const setPosition = vi.fn();
  const dispose = await wireCompanionColumn(
    "message",
    document.createElement("div"),
    setPosition,
    () => disposed,
  );

  win.onMoved.mock.calls[0]![0]();
  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("window_frame_logical", { label: "message" }),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  if (disposed) expect(setPosition).not.toHaveBeenCalled();
  else expect(setPosition).toHaveBeenCalledWith(10, 20);

  dispose();
  expect(win.unlistenMoved).toHaveBeenCalledOnce();
});
