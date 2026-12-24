import { describe, expect, it } from "vitest";
import { createLull } from "./lull";

const PRESENT_MAX = 180_000;

function setup() {
  let now = 1_000_000;
  const starts: number[] = [];
  const lull = createLull({ presentMaxIdleMs: () => PRESENT_MAX, now: () => now });
  lull.subscribe(() => starts.push(now));
  return {
    lull,
    starts,
    tick(idleMs: number | null, advanceMs = 0) {
      now += advanceMs;
      lull.idleTick(idleMs);
    },
  };
}

describe("lull — when a lull starts", () => {
  it("idle for 60 s while present starts one lull per idle stretch", () => {
    const s = setup();
    s.tick(0);
    s.tick(30_000, 30_000);
    s.tick(60_000, 30_000);
    s.tick(65_000, 5_000);
    s.tick(70_000, 5_000);
    expect(s.starts).toEqual([1_060_000]);

    // Activity ends the lull and the stretch; 60 s idle again starts a new one.
    s.tick(500, 5_000);
    expect(s.lull.isInLull()).toBe(false);
    s.tick(30_500, 30_000);
    s.tick(60_500, 30_000);
    expect(s.starts).toEqual([1_060_000, 1_135_000]);
    expect(s.lull.isInLull()).toBe(true);
  });

  it("coming back after at least 5 minutes away starts a lull; a shorter return does not", () => {
    const s = setup();
    s.tick(0);
    s.tick(PRESENT_MAX + 1, 1_000);
    s.tick(500, 4 * 60_000 + 59_000);
    expect(s.starts).toEqual([]);

    s.tick(PRESENT_MAX + 1, 1_000);
    s.tick(500, 5 * 60_000);
    expect(s.starts).toEqual([1_601_000]);
    expect(s.lull.isInLull()).toBe(true);

    s.tick(PRESENT_MAX + 1, 1_000);
    expect(s.lull.isInLull()).toBe(false);
  });

  it("a Focus end starts a lull, and activity ends it", () => {
    const s = setup();
    s.tick(0);
    s.lull.focusEnded();
    expect(s.starts).toEqual([1_000_000]);
    expect(s.lull.isInLull()).toBe(true);

    s.tick(5_000, 5_000);
    expect(s.lull.isInLull()).toBe(true);

    s.tick(100, 5_000);
    expect(s.lull.isInLull()).toBe(false);

    s.lull.focusEnded();
    expect(s.starts).toEqual([1_000_000, 1_010_000]);
  });
});
