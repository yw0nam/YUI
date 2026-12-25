// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  BROWSER,
  CHAR_HEIGHT,
  FEET,
  SEAT,
  STAND_OFF,
  createHarness,
  flush,
} from "./test-helpers";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("createBody", () => {
  it("sits on the browser's top edge and rides along when the browser is dragged", () => {
    const h = createHarness();
    h.seatOnTop();

    expect(h.body.posture()).toBe("sit");
    expect(h.perch()?.edgeLocalYpx).toBe(580);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(BROWSER.y);
    expect(h.draggableCalls.at(-1)).toEqual({
      minX: -240,
      maxX: 800,
      minY: 380,
      maxY: 900,
    });

    h.moveBrowser(30, -20);
    h.body.browserMoved();

    expect(h.box.rect()).toEqual({ x: 450, y: -40, width: 400, height: 600 });
    expect(h.perch()?.edgeLocalYpx).toBe(580);
    expect(h.box.rect().y + (h.perch()?.edgeLocalYpx ?? 0)).toBe(BROWSER.y - 20);
  });

  it("comes down beside the browser on the side with room, playing falling then landing on the floor", async () => {
    const h = createHarness();
    h.seatOnTop();
    const down = h.body.comeDown();
    await h.tickUntil(() => h.body.posture() === "stand");
    await down;

    expect(h.motions).toEqual(["falling", "landing"]);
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
    expect(h.motions).toEqual([]);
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
    expect(h.motions).toEqual([]);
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
});
