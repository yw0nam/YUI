import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPetWindowOpener } from "./pet-window";

const { getAllWebviewWindows, getByLabel, invoke, windows, once } = vi.hoisted(() => {
  const once = vi.fn(async () => () => {});
  const windows = new Map<string, { once: typeof once }>();
  return {
    getAllWebviewWindows: vi.fn(async () => [
      { label: "main" },
      { label: "pet-a" },
      { label: "settings" },
      { label: "settings-a" },
      { label: "message-a" },
    ]),
    getByLabel: vi.fn(async (label: string) => windows.get(label) ?? null),
    invoke: vi.fn(
      async (command: string, args?: { options?: { label?: string } }): Promise<void> => {
        const label = args?.options?.label;
        if (command === "create_app_window" && label) windows.set(label, { once });
      },
    ),
    windows,
    once,
  };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getAllWebviewWindows,
  WebviewWindow: { getByLabel },
}));
beforeEach(() => {
  windows.clear();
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
  windows.set("pet-a", { once });
  await opener.onDestroyed("a", cb);
  expect(once).toHaveBeenCalledWith("tauri://destroyed", cb);
});
it("creates the bound URL and pet options only when missing", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  const opener = createPetWindowOpener();
  await opener.open("a&b");
  expect(invoke).toHaveBeenCalledWith("create_app_window", {
    options: expect.objectContaining({
      label: "pet-a&b",
      url: "index.html?preset=a%26b",
      width: 600,
      height: 600,
      backgroundThrottling: "disabled",
      transparent: true,
      decorations: false,
    }),
  });
  await opener.open("a&b");
  expect(invoke).toHaveBeenCalledTimes(1);
});
it("rejects a failed creation with the command's message", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  invoke.mockRejectedValueOnce(new Error("error: this window may not create pet-a"));

  await expect(createPetWindowOpener().open("a")).rejects.toThrow(
    "error: this window may not create pet-a",
  );
});
it("browser window discovery is unknown", async () => {
  expect(await createPetWindowOpener().existing()).toBeNull();
  expect(getAllWebviewWindows).toHaveBeenCalledTimes(0);
});
