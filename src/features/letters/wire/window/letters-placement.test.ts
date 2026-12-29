import { expect, it, vi } from "vitest";
import { lettersRectInPlace } from "./letters-placement";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async () => ({
    outer: { x: 200, y: 120, width: 400, height: 600 },
    content: { x: 200, y: 120, width: 400, height: 600 },
  }),
}));

vi.mock("@tauri-apps/api/window", async (importOriginal) => {
  const monitor = {
    name: "one",
    scaleFactor: 1,
    position: { x: 0, y: 0 },
    size: { width: 1920, height: 1080 },
    workArea: { position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } },
  };
  return {
    ...(await importOriginal<typeof import("@tauri-apps/api/window")>()),
    availableMonitors: async () => [monitor],
    primaryMonitor: async () => monitor,
    getCurrentWindow: () => ({
      label: "main",
      scaleFactor: async () => 1,
      outerPosition: async () => ({ x: 200, y: 120 }),
      outerSize: async () => ({ width: 400, height: 600 }),
    }),
  };
});

it("keeps a dragged sheet inside the work area when it grows taller", async () => {
  expect(await lettersRectInPlace({ x: 300, y: 900, width: 368, height: 476 }, 548)).toEqual({
    x: 300,
    y: 520,
    width: 368,
    height: 548,
  });
});
