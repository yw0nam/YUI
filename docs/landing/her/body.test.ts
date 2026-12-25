// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { BROWSER, createHarness, FEET, flush, STAND_OFF } from "./test-helpers";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("createBody", () => {
  it("plays window_sit and glides her box down so the browser's top edge lies at 0.72 of it", () => {
    const h = createHarness();
    h.box.setFrame({ x: 420, y: BROWSER.y - FEET.y, width: 400, height: 600 });

    h.body.seat();

    expect(h.motions).toEqual(["window_sit"]);
    expect(h.current()).toBe("window_sit");
    expect(h.draggableCalls).toEqual([]);
    expect(h.box.rect().y).toBe(BROWSER.y - FEET.y);
    h.tick(0.1);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBeCloseTo(BROWSER.y);
    h.tick(0.1);
    h.tick(0.1);

    expect(h.perch()?.edgeLocalYpx).toBe(0.72 * 600);
    expect(h.box.rect().y).toBe(BROWSER.y - 0.72 * 600);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(BROWSER.y);
    expect(h.draggableCalls).toHaveLength(1);
  });

  it("sits on the browser's top edge and rides along when the browser is dragged", () => {
    const h = createHarness();
    h.seatOnTop();

    expect(h.body.posture()).toBe("sit");
    expect(h.perch()?.edgeLocalYpx).toBe(0.72 * 600);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(BROWSER.y);
    expect(h.draggableCalls.at(-1)).toEqual({
      minX: -240,
      maxX: 800,
      minY: 380,
      maxY: 900,
    });

    h.moveBrowser(30, -20);
    h.body.browserMoved();

    expect(h.box.rect()).toEqual({
      x: 450,
      y: BROWSER.y - 0.72 * 600 - 20,
      width: 400,
      height: 600,
    });
    expect(h.perch()?.edgeLocalYpx).toBe(0.72 * 600);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(BROWSER.y - 20);
  });

  it("a resize while she sits puts her box on the browser's edge at 0.72 of its new height", () => {
    const h = createHarness();
    h.seatOnTop();

    h.box.setFrame({ ...h.box.rect(), x: 100, width: 400, height: 500 });
    h.body.resized();

    expect(h.perch()?.edgeLocalYpx).toBe(0.72 * 500);
    expect(h.box.rect().x).toBe(420);
    expect(h.box.rect().y).toBe(BROWSER.y - 0.72 * 500);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(BROWSER.y);
  });

  it("a resize while she stands puts her on the floor at the browser's side", () => {
    const h = createHarness();
    h.box.setFrame({ x: 100, y: 200, width: 400, height: 600 });

    h.body.resized();

    expect(h.box.rect().x + FEET.x).toBeCloseTo(BROWSER.x + BROWSER.width + STAND_OFF);
    expect(h.box.rect().y + FEET.y).toBe(900);
  });

  it("comes down beside the browser on the side with room, playing falling then landing on the floor", async () => {
    const h = createHarness();
    h.seatOnTop();
    const down = h.body.comeDown();
    await h.tickUntil(() => h.body.posture() === "stand");
    await down;

    expect(h.motions).toEqual(["window_sit", "falling", "landing"]);
    expect(h.released).toContain("window_sit");
    expect(h.postures).toEqual(["sit", "fall", "stand"]);
    expect(h.box.rect().x + FEET.x).toBeCloseTo(BROWSER.x + BROWSER.width + STAND_OFF);
    expect(h.box.rect().y + FEET.y).toBe(900);
    expect(h.draggableCalls.at(-1)).toBeNull();
  });

  it("comes down on the left when the right side has no room for her on the page", async () => {
    const h = createHarness({ browser: { x: 560, y: 560, width: 600, height: 300 } });
    h.box.setFrame({ x: 760, y: BROWSER.y - FEET.y, width: 400, height: 600 });
    h.body.seat();
    const down = h.body.comeDown();
    await h.tickUntil(() => h.body.posture() === "stand");
    await down;

    expect(h.box.rect().x + FEET.x).toBeCloseTo(560 - STAND_OFF);
    expect(h.box.rect().y + FEET.y).toBe(900);
  });

  it("fades to the floor beside the browser without a fall when neither side has room", async () => {
    const h = createHarness({ browser: { x: 50, y: 560, width: 1120, height: 300 } });
    h.box.setFrame({ x: 600, y: BROWSER.y - FEET.y, width: 400, height: 600 });
    h.body.seat();
    await h.body.comeDown();

    expect(h.fades()).toBe(1);
    expect(h.motions).toEqual(["window_sit"]);
    expect(h.body.posture()).toBe("stand");
    expect(h.box.rect().y + FEET.y).toBe(900);
    const feetX = h.box.rect().x + FEET.x;
    expect(feetX).toBeGreaterThanOrEqual(0);
    expect(feetX).toBeLessThanOrEqual(1200);
  });

  it("comes down with a fade and no fall clips under reduced motion", async () => {
    const h = createHarness({ reducedMotion: true });
    h.seatOnTop();
    await h.body.comeDown();

    expect(h.fades()).toBe(1);
    expect(h.motions).toEqual(["window_sit"]);
    expect(h.body.posture()).toBe("stand");
    expect(h.box.rect().x + FEET.x).toBeCloseTo(BROWSER.x + BROWSER.width + STAND_OFF);
    expect(h.box.rect().y + FEET.y).toBe(900);
  });

  it("a resize during her fall lands her standing on the new floor", async () => {
    const h = createHarness();
    h.seatOnTop();
    const down = h.body.comeDown();
    h.tick(0.1);
    expect(h.body.posture()).toBe("fall");

    h.setPage({ height: 1000 });
    h.body.resized();
    await flush();
    await down;

    expect(h.body.posture()).toBe("stand");
    expect(h.box.rect().y + FEET.y).toBe(1000);
    expect(h.box.rect().x + FEET.x).toBeCloseTo(BROWSER.x + BROWSER.width + STAND_OFF);
  });
  it("freezing a fall keeps her in the air until the page is laid out again, then lands her standing on the new floor", async () => {
    const h = createHarness();
    h.seatOnTop();
    const down = h.body.comeDown();
    h.tick(0.1);
    const midY = h.box.rect().y;

    expect(h.body.freezeFall()).toBe(true);
    h.tick(1);
    expect(h.body.posture()).toBe("fall");
    expect(h.box.rect().y).toBe(midY);

    h.setPage({ height: 1000 });
    h.body.resized();
    await flush();
    await down;

    expect(h.body.posture()).toBe("stand");
    expect(h.box.rect().y + FEET.y).toBe(1000);
  });
});
