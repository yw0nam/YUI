// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { BROWSER, createHarness, FEET, flush, SEAT, STAND_OFF } from "./test-helpers";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("createClimb", () => {
  it("climbs the browser's side, pulls over the corner and walks to her seat on its top edge", async () => {
    const h = createHarness();
    const climbing = h.climb.climb();
    await h.tickUntil(() => h.body.posture() === "sit");
    h.settle();
    await climbing;

    expect(h.motions).toEqual(["climb_up", "climb_up_done", "walk", "window_sit"]);
    expect(h.yaws[0]).toEqual({ rad: -Math.PI / 2, ms: 400 });
    expect(h.body.posture()).toBe("sit");
    expect(h.box.rect().x + SEAT.x).toBe(620);
    expect(h.perch()?.edgeLocalYpx).toBe(0.72 * 600);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(BROWSER.y);
    expect(h.current()).toBe("window_sit");
  });

  it("is done when she has sat down, not when she starts to", async () => {
    const h = createHarness();
    let done = false;
    const climbing = h.climb.climb().then(() => {
      done = true;
    });
    await h.tickUntil(() => h.body.posture() === "sit");
    await flush();
    expect(done).toBe(false);

    h.settle();
    await climbing;
    expect(done).toBe(true);
  });

  it("moves in to the wall to climb it", async () => {
    const h = createHarness();
    void h.climb.climb();
    await flush();
    const offWall = () => h.box.rect().x + FEET.x - (BROWSER.x + BROWSER.width);
    expect(offWall()).toBeCloseTo(STAND_OFF);

    for (let i = 0; i < 6; i++) h.tick(0.1);

    expect(h.current()).toBe("climb_up");
    expect(offWall()).toBeLessThan(STAND_OFF / 2);
    expect(offWall()).toBeGreaterThan(0);
  });

  it("fades up onto the browser's top edge when neither side has room for her", async () => {
    const h = createHarness({ browser: { x: 50, y: 560, width: 1120, height: 300 } });
    const climbing = h.climb.climb();
    await flush();
    h.settle();
    await climbing;

    expect(h.fades()).toBe(1);
    expect(h.motions).toEqual(["window_sit"]);
    expect(h.body.posture()).toBe("sit");
    expect(h.box.rect().x + SEAT.x).toBe(890);
    expect(h.perch()?.edgeLocalYpx).toBe(0.72 * 600);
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
    await h.climb.end();
    expect(h.box.canvas()).toEqual(h.box.rect());
    expect(h.body.posture()).toBe("stand");
    expect(await h.climb.seat()).toBe(true);
    h.settle();
    await climbing;

    expect(h.motions).toEqual(["climb_up", "window_sit"]);
    expect(h.body.posture()).toBe("sit");
    expect(h.box.rect().x + SEAT.x).toBe(620);
    expect(h.perch()?.edgeLocalYpx).toBe(0.72 * 600);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(BROWSER.y);
    expect(h.current()).toBe("window_sit");
    expect(await h.climb.seat()).toBe(false);
  });
});
