import { expect, it, vi } from "vitest";
import { petAnchorRect } from "./beside-pet";
import type { ReadFootprint } from "./footprint";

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

const BODY: ReadFootprint = async () => ({
  feet: { x: 300, y: 720 },
  box: { x: 140, y: 220, width: 300, height: 500 },
  seat: { x: 300, y: 620 },
});

it("anchors to her body box on the pet window's top and height", async () => {
  expect(await petAnchorRect(BODY)).toEqual({ x: 140, y: 120, width: 300, height: 600 });
});

it.each([
  ["null", async () => null],
  [
    "a rejected read",
    async () => {
      throw new Error("no renderer");
    },
  ],
])("falls back to the outer pet frame on %s", async (_label, footprint) => {
  expect(await petAnchorRect(footprint)).toEqual({ x: 200, y: 120, width: 400, height: 600 });
});
