import { describe, expect, it } from "vitest";
import {
  ARTIFACT_COMPACT_WIDTH,
  ARTIFACT_DEFAULT_HEIGHT,
  ARTIFACT_DEFAULT_WIDTH,
  ARTIFACT_GAP_PX,
  ARTIFACT_MIN_WIDTH,
  ARTIFACT_PANEL_INSET_PX,
  artifactInPlaceRect,
  artifactWindowRect,
} from "./artifact-position";

const pad = 2 * ARTIFACT_PANEL_INSET_PX;
const work1920 = { x: 0, y: 0, width: 1920, height: 1080 };
const work1280 = { x: 0, y: 0, width: 1280, height: 720 };

describe("artifactWindowRect", () => {
  it("places a 420×460 panel (plus 8px shadow inset) 12px beside her on the roomier side", () => {
    const rect = artifactWindowRect({
      pet: { x: 200, y: 120, width: 320 },
      workArea: work1920,
    });
    expect(rect).toEqual({
      x: 200 + 320 + ARTIFACT_GAP_PX,
      y: 120,
      width: ARTIFACT_DEFAULT_WIDTH + pad,
      height: ARTIFACT_DEFAULT_HEIGHT + pad,
      side: "right",
    });
  });

  it("picks the left side when the right side has less room", () => {
    const rect = artifactWindowRect({
      pet: { x: 1400, y: 80, width: 320 },
      workArea: work1920,
    });
    expect(rect.side).toBe("left");
    expect(rect.x).toBe(1400 - ARTIFACT_GAP_PX - (ARTIFACT_DEFAULT_WIDTH + pad));
    expect(rect.width).toBe(ARTIFACT_DEFAULT_WIDTH + pad);
  });

  it("clamps inside the 12px work area margin vertically and horizontally", () => {
    const rect = artifactWindowRect({
      pet: { x: 100, y: 900, width: 300 },
      workArea: work1920,
    });
    expect(rect.y + rect.height).toBeLessThanOrEqual(work1920.height - ARTIFACT_GAP_PX);
    expect(rect.y).toBeGreaterThanOrEqual(work1920.y + ARTIFACT_GAP_PX);
  });

  it("moves to the opposite side when Ask occupies the roomier side and there is room", () => {
    const rect = artifactWindowRect({
      pet: { x: 520, y: 100, width: 320 },
      workArea: work1920,
      avoidSide: "right",
      avoidRect: { x: 852, width: 458 },
    });
    expect(rect.side).toBe("left");
    expect(rect.x).toBe(520 - ARTIFACT_GAP_PX - (ARTIFACT_DEFAULT_WIDTH + pad));
  });

  it("yields next to Ask and narrows inside a 1280px screen without closing", () => {
    const rect = artifactWindowRect({
      pet: { x: 20, y: 100, width: 400 },
      workArea: work1280,
      avoidSide: "right",
      avoidRect: { x: 432, width: 458 },
    });
    expect(rect.side).toBe("right");
    expect(rect.x).toBeGreaterThanOrEqual(432 + 458 + ARTIFACT_GAP_PX);
    expect(rect.x + rect.width).toBeLessThanOrEqual(1280 - ARTIFACT_GAP_PX);
    expect(rect.width).toBe(ARTIFACT_COMPACT_WIDTH + pad);
  });

  it("keeps the window inside work area bounds when even the compact width will not fit beside Ask", () => {
    const tiny = { x: 0, y: 0, width: 900, height: 600 };
    const rect = artifactWindowRect({
      pet: { x: 20, y: 80, width: 400 },
      workArea: tiny,
      avoidSide: "right",
      avoidRect: { x: 432, width: 458 },
    });
    expect(rect.x).toBeGreaterThanOrEqual(tiny.x + ARTIFACT_GAP_PX);
    expect(rect.x + rect.width).toBeLessThanOrEqual(tiny.x + tiny.width - ARTIFACT_GAP_PX);
    expect(rect.width).toBeLessThanOrEqual(ARTIFACT_MIN_WIDTH + pad + 120);
    expect(rect.width).toBeGreaterThanOrEqual(ARTIFACT_MIN_WIDTH + pad);
  });

  it("opens a taller panel for the height passed, bounded by the work area", () => {
    const pet = { x: 200, y: 20, width: 320 };
    expect(artifactWindowRect({ pet, workArea: work1920, height: 560 }).height).toBe(560 + pad);
    const short = { x: 0, y: 0, width: 1920, height: 500 };
    expect(artifactWindowRect({ pet, workArea: short, height: 560 }).height).toBe(
      500 - 2 * ARTIFACT_GAP_PX,
    );
  });
});

describe("artifactInPlaceRect", () => {
  it("keeps the frame at the new height when no monitor is found", () => {
    const frame = { x: 300, y: 120, width: 436, height: 476 };
    expect(artifactInPlaceRect({ frame, height: 560, workArea: null })).toEqual({
      x: 300,
      y: 120,
      width: 436,
      height: 576,
    });
  });

  it("moves a dragged window up to fit the taller box inside the work area", () => {
    const frame = { x: 300, y: 800, width: 436, height: 476 };
    expect(artifactInPlaceRect({ frame, height: 560, workArea: work1920 })).toEqual({
      x: 300,
      y: 492,
      width: 436,
      height: 576,
    });
  });

  it("caps the box to a short work area and keeps it inside the inset", () => {
    const frame = { x: 300, y: 300, width: 436, height: 476 };
    const short = { x: 0, y: 0, width: 1920, height: 500 };
    expect(artifactInPlaceRect({ frame, height: 560, workArea: short })).toEqual({
      x: 300,
      y: 12,
      width: 436,
      height: 476,
    });
  });
});
