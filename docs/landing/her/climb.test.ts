// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { BROWSER, createHarness, flush, SEAT } from "./test-helpers";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("createClimb", () => {
  it("climbs the browser's side, pulls over the corner and walks to her seat on its top edge", async () => {
    const h = createHarness();
    const climbing = h.climb.climb();
    await h.tickUntil(() => h.body.posture() === "sit");
    await climbing;
    h.tick(0.1);
    h.tick(0.1);
    h.tick(0.1);

    expect(h.motions).toEqual(["climb_up", "climb_up_done", "walk", "window_sit"]);
    expect(h.yaws[0]).toEqual({ rad: -Math.PI / 2, ms: 400 });
    expect(h.body.posture()).toBe("sit");
    expect(h.box.rect().x + SEAT.x).toBe(620);
    expect(h.perch()?.edgeLocalYpx).toBe(0.72 * 600);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(BROWSER.y);
    expect(h.current()).toBe("window_sit");
  });

  it("fades up onto the browser's top edge when neither side has room for her", async () => {
    const h = createHarness({ browser: { x: 50, y: 560, width: 1120, height: 300 } });
    await h.climb.climb();
    h.tick(0.1);
    h.tick(0.1);
    h.tick(0.1);

    expect(h.fades()).toBe(1);
    expect(h.motions).toEqual(["window_sit"]);
    expect(h.body.posture()).toBe("sit");
    expect(h.box.rect().x + SEAT.x).toBe(890);
    expect(h.perch()?.edgeLocalYpx).toBe(0.72 * 600);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(560);
  });

  it("ending a climb on a resize unparks her before she is seated on the browser as it is now", async () => {
    const h = createHarness();
    const climbing = h.climb.climb();
    await flush();
    for (let i = 0; i < 3; i++) {
      h.tick(0.1);
      await flush();
    }
    expect(h.motions).toEqual(["climb_up"]);

    h.setPage({ height: 1000 });
    const ended = h.climb.end();
    await flush();
    await flush();
    expect(await ended).toBe(true);
    expect(h.views().at(-1)).toBeNull();
    expect(h.body.posture()).toBe("stand");

    await h.climb.seat();
    await climbing;
    h.tick(0.1);
    h.tick(0.1);
    h.tick(0.1);

    expect(h.motions).toEqual(["climb_up", "window_sit"]);
    expect(h.body.posture()).toBe("sit");
    expect(h.box.rect().x + SEAT.x).toBe(620);
    expect(h.perch()?.edgeLocalYpx).toBe(0.72 * 600);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(BROWSER.y);
    expect(h.current()).toBe("window_sit");
  });
  it("unparks her canvas before reading her anchor to sit", async () => {
    const h = createHarness({ parkedAnchor: true });
    const climbing = h.climb.climb();
    await h.tickUntil(() => h.body.posture() === "sit");
    await climbing;
    h.tick(0.1);
    h.tick(0.1);
    h.tick(0.1);

    expect(h.box.rect().x + SEAT.x).toBe(620);
    expect(h.views().at(-1)).toBeNull();
  });
});
