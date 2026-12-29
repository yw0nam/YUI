import { describe, expect, it } from "vitest";
import { markPlace } from "./mark-place";

describe("markPlace", () => {
  it("the two sides mirror each other", () => {
    const left = markPlace({ hips: { x: 200, y: 300 }, charHpx: 424, side: "left" });
    const right = markPlace({ hips: { x: 200, y: 300 }, charHpx: 424, side: "right" });

    expect(left.x).toBeLessThan(200);
    expect(right.x).toBeGreaterThan(200);
    expect(200 - left.x).toBeCloseTo(right.x - 200, 6);
    expect([left.y, right.y]).toEqual([300, 300]);
  });
});
