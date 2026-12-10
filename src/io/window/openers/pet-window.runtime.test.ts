import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPetWindowOpener } from "./pet-window";

const { getAllWebviewWindows, getByLabel, invoke, once } = vi.hoisted(() => ({
  getAllWebviewWindows: vi.fn(async () => [
    { label: "main" },
    { label: "pet-a" },
    { label: "settings" },
    { label: "settings-a" },
    { label: "message-a" },
  ]),
  getByLabel: vi.fn(),
  invoke: vi.fn(async () => {}),
  once: vi.fn(async () => () => {}),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getAllWebviewWindows,
  WebviewWindow: { getByLabel },
}));
beforeEach(() => {
  getByLabel.mockResolvedValue(null);
});
afterEach(() => {
  vi.unstubAllGlobals();
});
it("lists pet labels and tolerates a window gone before listener registration", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  const opener = createPetWindowOpener();
  expect(await opener.existing()).toEqual(["pet-a", "settings-a", "message-a"]);
  const cb = vi.fn();
  const off = await opener.onDestroyed("missing", cb);
  off();
  expect(cb).toHaveBeenCalledTimes(0);
  getByLabel.mockResolvedValue({ once });
  await opener.onDestroyed("a", cb);
  expect(once).toHaveBeenCalledWith("tauri://destroyed", cb);
});
it("creates the bound URL and pet options only when missing", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  const opener = createPetWindowOpener();
  getByLabel.mockResolvedValueOnce(null).mockResolvedValue({ once });
  await opener.open("a&b");
  expect(invoke).toHaveBeenCalledWith("create_app_window", {
    options: expect.objectContaining({
      label: "pet-a&b",
      url: "index.html?preset=a%26b",
      backgroundThrottling: "disabled",
      transparent: true,
      decorations: false,
    }),
  });
  getByLabel.mockResolvedValue({ once });
  await opener.open("a&b");
  expect(invoke).toHaveBeenCalledTimes(1);
});
it("browser window discovery is unknown", async () => {
  expect(await createPetWindowOpener().existing()).toBeNull();
  expect(getAllWebviewWindows).toHaveBeenCalledTimes(0);
});
