// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  BROWSER,
  FEET,
  SEAT,
  createHarness,
  flush,
} from "./test-helpers";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("createClimb", () => {
  it("climbs the browser's side, pulls over the corner and walks to her seat on its top edge", async () => {
    const h = createHarness();
    const climbing = h.climb.climb();
    await h.tickUntil(() => h.body.posture() === "sit");
    await climbing;

    expect(h.motions).toEqual(["climb_up", "climb_up_done", "walk"]);
    expect(h.yaws[0]).toEqual({ rad: -Math.PI / 2, ms: 400 });
    expect(h.body.posture()).toBe("sit");
    expect(h.box.rect().x + SEAT.x).toBe(620);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(BROWSER.y);
    expect(h.current()).toBe("idle");
  });

  it("fades up onto the browser's top edge when neither side has room for her", async () => {
    const h = createHarness({ browser: { x: 50, y: 560, width: 1120, height: 300 } });
    await h.climb.climb();

    expect(h.fades()).toBe(1);
    expect(h.motions).toEqual([]);
    expect(h.body.posture()).toBe("sit");
    expect(h.box.rect().x + SEAT.x).toBe(890);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(560);
  });

  it("a resize while she climbs ends her seated on the browser's top edge", async () => {
    const h = createHarness();
    const climbing = h.climb.climb();
    await flush();
    for (let i = 0; i < 3; i++) {
      h.tick(0.1);
      await flush();
    }
    expect(h.motions).toEqual(["climb_up"]);

    h.setPage({ height: 1000 });
    h.climb.resized();
    await flush();
    await flush();
    await climbing;

    expect(h.body.posture()).toBe("sit");
    expect(h.box.rect().x + SEAT.x).toBe(620);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(BROWSER.y);
    expect(h.current()).toBe("idle");
  });
});
