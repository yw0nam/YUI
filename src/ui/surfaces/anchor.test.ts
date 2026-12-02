/**
 * anchor.test.ts
 *
 * Pins the pure mapping from the character's on-screen feet (px from top) to
 * the chat input's bottom offset (px from bottom): gapped just below the feet
 * and clamped so the input never leaves the viewport. Pure arithmetic — no DOM.
 */

import { describe, expect, it } from "vitest";
import { inputBottomFromAnchor } from "./anchor";

const opts = { gap: 12, minBottom: 8 };
const H = 600;

describe("inputBottomFromAnchor", () => {
  it("feet near the bottom clamp to minBottom (never below the edge)", () => {
    // feetY at the very bottom → raw = -gap → clamps up to minBottom.
    expect(inputBottomFromAnchor(H, H, opts)).toBe(8);
  });

  it("feet mid-screen sit a gap below them (raw ≈ canvasH/2)", () => {
    // feetY = H/2 = 300 → raw = 300 - 12.
    expect(inputBottomFromAnchor(H / 2, H, opts)).toBeCloseTo(288, 6);
  });

  it("feet above the top clamp to canvasH - minBottom (stays on screen)", () => {
    // feetY = -100 (above the canvas) → raw = H + 100 - gap > H → clamps down.
    expect(inputBottomFromAnchor(-100, H, opts)).toBe(592);
  });
});
