import { describe, expect, it } from "vitest";
import { markPlace } from "./mark-place";

describe("markPlace", () => {
  it("the two sides mirror each other, and a place outside the window is clamped inside", () => {
    const win = { width: 400, height: 600 };
    const left = markPlace({ hips: { x: 200, y: 300 }, charHpx: 424, side: "left", window: win });
    const right = markPlace({ hips: { x: 200, y: 300 }, charHpx: 424, side: "right", window: win });

    expect(left.x).toBeLessThan(200);
    expect(right.x).toBeGreaterThan(200);
    expect(200 - left.x).toBeCloseTo(right.x - 200, 6);
    expect([left.y, right.y]).toEqual([300, 300]);

    const farLeft = markPlace({ hips: { x: 5, y: -40 }, charHpx: 424, side: "left", window: win });
    expect(farLeft.x).toBeGreaterThanOrEqual(28);
    expect(farLeft.x).toBeLessThanOrEqual(win.width - 28);
    expect(farLeft.y).toBeGreaterThanOrEqual(28);
    expect(farLeft.y).toBeLessThanOrEqual(win.height - 28);

    const farRight = markPlace({
      hips: { x: 395, y: 650 },
      charHpx: 424,
      side: "right",
      window: win,
    });
    expect(farRight.x).toBeGreaterThanOrEqual(28);
    expect(farRight.x).toBeLessThanOrEqual(win.width - 28);
    expect(farRight.y).toBeGreaterThanOrEqual(28);
    expect(farRight.y).toBeLessThanOrEqual(win.height - 28);
  });
});
