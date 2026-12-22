import { describe, expect, it, vi } from "vitest";
import { artifactRectBesidePet, artifactRectInPlace } from "./artifact-placement";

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

describe("the Artifact window's box", () => {
  it.each([
    ["markdown", 476],
    ["code", 476],
    ["text", 476],
    ["html", 576],
  ] as const)("is as high as %s asks, beside her and in place", async (kind, height) => {
    expect(await artifactRectBesidePet(kind)).toEqual({
      x: 612,
      y: 120,
      width: 436,
      height,
      side: "right",
    });
    const frame = { x: 40, y: 60, width: 436, height: 476 };
    expect(await artifactRectInPlace(kind, frame)).toEqual({ x: 40, y: 60, width: 436, height });
  });
});
