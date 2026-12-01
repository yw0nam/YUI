import { describe, expect, it } from "vitest";
import { createShiftDetector } from "./shift-detector";

const RISE = { from: "neutral", to: "warm", steps: 1 };
const TO_CLOSE = { from: "neutral", to: "close", steps: 2 };
const TO_HOSTILE = { from: "neutral", to: "hostile", steps: 2 };

describe("shift detector", () => {
  it.each([
    ["backend", "neutral", null, null],
    ["backend", "warm", RISE, RISE],
    ["backend", "close", TO_CLOSE, TO_CLOSE],
    ["backend", "hostile", TO_HOSTILE, TO_HOSTILE],
    ["by_hand", "warm", null, null],
    ["replace", "warm", RISE, null],
  ] as const)("store(%s, %s) from a neutral relation stages %j and turns %j", (cause, to, stage, turn) => {
    expect(createShiftDetector("neutral").store(to, cause)).toEqual({ stage, turn });
  });

  it("reports nothing on the first rating of a relation that was not rated", () => {
    const detector = createShiftDetector("none");
    expect(detector.store("warm", "backend")).toEqual({ stage: null, turn: null });
  });

  it("stages a drag preview once, and nothing more while it rests on the same attitude", () => {
    const detector = createShiftDetector("neutral");
    expect(detector.preview("warm")).toEqual(RISE);
    expect(detector.preview("warm")).toBeNull();
  });

  it("takes a drag preview from an unrated relation as the next baseline, without a staging", () => {
    const detector = createShiftDetector("none");
    expect(detector.preview("warm")).toBeNull();
    expect(detector.preview("close")).toEqual({ from: "warm", to: "close", steps: 1 });
  });

  it("takes the first stored rating as the baseline even during a drag preview", () => {
    const detector = createShiftDetector("none");
    detector.preview("warm");

    expect(detector.store("neutral", "backend")).toEqual({ stage: null, turn: null });
    expect(detector.preview("warm")).toEqual({ from: "neutral", to: "warm", steps: 1 });
  });

  it.each([
    ["by_hand", "neutral", { stage: null, turn: null }],
    ["by_hand", "warm", { stage: null, turn: null }],
  ] as const)("after a preview of warm, store(%s, %s) gives %j", (cause, to, expected) => {
    const detector = createShiftDetector("neutral");
    detector.preview("warm");
    expect(detector.store(to, cause)).toEqual(expected);
  });

  it("keeps staging from the last preview when a by-hand commit overtakes later previews", () => {
    const detector = createShiftDetector("neutral");
    detector.preview("cold");

    expect(detector.store("close", "by_hand")).toEqual({ stage: null, turn: null });
    expect(detector.preview("warm")).toEqual({ from: "cold", to: "warm", steps: 2 });
    expect(detector.preview("close")).toEqual({ from: "warm", to: "close", steps: 1 });
    expect(detector.preview(null)).toBeNull();
    expect(detector.staged()).toBe("close");
  });

  it("stages and turns from the stored attitude when a backend write follows a lost drag end", () => {
    const detector = createShiftDetector("neutral");
    detector.preview("warm");

    expect(detector.store("warm", "backend")).toEqual({ stage: RISE, turn: RISE });
  });

  it("stages a replacement from the stored attitude when the drag end is lost", () => {
    const detector = createShiftDetector("neutral");
    detector.preview("warm");

    expect(detector.store("close", "replace")).toEqual({ stage: TO_CLOSE, turn: null });
  });

  it("keeps the previewed attitude across an unrelated write, so the next preview stages from it", () => {
    const detector = createShiftDetector("neutral");
    detector.preview("warm");
    detector.store("neutral", "by_hand");
    expect(detector.preview("close")).toEqual({ from: "warm", to: "close", steps: 1 });
  });

  it("stages and turns when the drag preview was withdrawn before the backend rose", () => {
    const detector = createShiftDetector("neutral");
    detector.preview("warm");
    expect(detector.preview(null)).toBeNull();
    expect(detector.store("warm", "backend")).toEqual({ stage: RISE, turn: RISE });
  });

  it("takes the current attitude as the baseline on reset, so the next backend change shifts from there", () => {
    const detector = createShiftDetector("none");
    detector.reset("cold");
    expect(detector.store("neutral", "backend")).toEqual({
      stage: { from: "cold", to: "neutral", steps: 1 },
      turn: { from: "cold", to: "neutral", steps: 1 },
    });
  });
});
