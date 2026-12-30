import { beforeEach, describe, expect, it, vi } from "vitest";
import { artifactRectBesidePet, artifactRectInPlace } from "./artifact-placement";

const h = vi.hoisted(() => ({
  outer: { x: 200, y: 120, width: 400, height: 600 },
  workArea: { x: 0, y: 0, width: 1920, height: 1080 },
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async () => ({
    outer: h.outer,
    content: h.outer,
  }),
}));

vi.mock("@tauri-apps/api/window", async (importOriginal) => {
  const monitor = () => ({
    name: "one",
    scaleFactor: 1,
    position: { x: h.workArea.x, y: h.workArea.y },
    size: { width: h.workArea.width, height: h.workArea.height },
    workArea: {
      position: { x: h.workArea.x, y: h.workArea.y },
      size: { width: h.workArea.width, height: h.workArea.height },
    },
  });
  return {
    ...(await importOriginal<typeof import("@tauri-apps/api/window")>()),
    availableMonitors: async () => [monitor()],
    primaryMonitor: async () => monitor(),
    getCurrentWindow: () => ({
      label: "main",
      scaleFactor: async () => 1,
      outerPosition: async () => ({ x: h.outer.x, y: h.outer.y }),
      outerSize: async () => ({ width: h.outer.width, height: h.outer.height }),
    }),
  };
});

beforeEach(() => {
  h.outer = { x: 200, y: 120, width: 400, height: 600 };
  h.workArea = { x: 0, y: 0, width: 1920, height: 1080 };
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

  it("anchors to her body box, not her window's frame", async () => {
    h.outer = { x: 200, y: 120, width: 600, height: 600 };
    const footprint = async () => ({
      feet: { x: 500, y: 660 },
      box: { x: 300, y: 180, width: 400, height: 480 },
      seat: { x: 500, y: 560 },
    });

    expect(await artifactRectBesidePet("markdown", undefined, footprint)).toEqual({
      x: 712,
      y: 120,
      width: 436,
      height: 476,
      side: "right",
    });
  });

  it("keeps opposite-side coexistence beside Ask on a 1280px screen with a 600px window and a 400px body", async () => {
    h.workArea = { x: 0, y: 0, width: 1280, height: 720 };
    h.outer = { x: 280, y: 100, width: 600, height: 600 };
    const footprint = async () => ({
      feet: { x: 580, y: 660 },
      box: { x: 380, y: 160, width: 400, height: 500 },
      seat: { x: 580, y: 560 },
    });

    expect(
      await artifactRectBesidePet(
        "markdown",
        async () => ({ side: "right", rect: { x: 792, width: 458 } }),
        footprint,
      ),
    ).toEqual({ x: 12, y: 100, width: 356, height: 476, side: "left" });
  });
});
