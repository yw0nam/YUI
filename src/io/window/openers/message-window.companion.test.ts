// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { getByLabel, invoke, windows } = vi.hoisted(() => {
  const windows = new Map<
    string,
    { show: ReturnType<typeof vi.fn>; hide: ReturnType<typeof vi.fn> }
  >();
  return {
    getByLabel: vi.fn(async (label: string) => windows.get(label) ?? null),
    invoke: vi.fn(async (command: string, args?: { options?: { label?: string } }) => {
      const label = args?.options?.label;
      if (command === "create_app_window" && label) {
        windows.set(label, { show: vi.fn(async () => {}), hide: vi.fn(async () => {}) });
      }
    }),
    windows,
  };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({ WebviewWindow: { getByLabel } }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    outerPosition: async () => ({ x: 1, y: 2 }),
    outerSize: async () => ({ width: 400, height: 600 }),
    scaleFactor: async () => 1,
  }),
  availableMonitors: async () => [],
}));

import { createMessageWindowController } from "./message-window";

beforeEach(() => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  windows.clear();
});
afterEach(() => vi.unstubAllGlobals());
it.each([null, "a"])("targets and reuses companion (bound: %s)", async (id) => {
  const store = {
    get: () => ({ mode: "popped" as const, screenX: null, screenY: null }),
    setMode: vi.fn(),
  };
  const label = id ? "message-a" : "message";
  const controller = createMessageWindowController(store, id);
  controller.open();
  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("create_app_window", {
      options: expect.objectContaining({
        label,
        url: id ? "message.html?preset=a" : "message.html",
        acceptFirstMouse: true,
      }),
    }),
  );
  const win = windows.get(label)!;
  controller.open();
  controller.hide();
  await vi.waitFor(() => expect(win.hide).toHaveBeenCalledTimes(1));
  expect(win.show).toHaveBeenCalledTimes(1);
  expect(getByLabel).toHaveBeenLastCalledWith(label);
});
