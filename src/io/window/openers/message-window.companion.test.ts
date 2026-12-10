// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { getByLabel, invoke } = vi.hoisted(() => ({
  getByLabel: vi.fn(),
  invoke: vi.fn(async () => {}),
}));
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
});
afterEach(() => vi.unstubAllGlobals());
it.each([null, "a"])("targets and reuses companion (bound: %s)", async (id) => {
  const store = {
    get: () => ({ mode: "popped" as const, screenX: null, screenY: null }),
    setMode: vi.fn(),
  };
  const controller = createMessageWindowController(store, id);
  getByLabel.mockResolvedValueOnce(null).mockResolvedValue({});
  controller.open();
  await vi.waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("create_app_window", {
      options: expect.objectContaining({
        label: id ? "message-a" : "message",
        url: id ? "message.html?preset=a" : "message.html",
        acceptFirstMouse: true,
      }),
    }),
  );
  const show = vi.fn(async () => {}),
    hide = vi.fn(async () => {});
  getByLabel.mockResolvedValue({ show, hide });
  controller.open();
  controller.hide();
  await vi.waitFor(() => expect(hide).toHaveBeenCalledTimes(1));
  expect(show).toHaveBeenCalledTimes(1);
  expect(getByLabel).toHaveBeenLastCalledWith(id ? "message-a" : "message");
});
