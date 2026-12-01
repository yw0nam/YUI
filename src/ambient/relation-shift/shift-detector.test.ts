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
    expect(detector.preview({ from: "neutral", to: "warm" } as never)).toEqual(RISE);
    expect(detector.preview({ from: "warm", to: "warm" } as never)).toBeNull();
  });

  it("takes a drag preview from an unrated relation as the next baseline, without a staging", () => {
    const detector = createShiftDetector("none");
    expect(detector.preview({ from: "none", to: "warm" } as never)).toBeNull();
    expect(detector.preview({ from: "warm", to: "close" } as never)).toEqual({
      from: "warm",
      to: "close",
      steps: 1,
    });
  });

  it("takes the first stored rating as the baseline even during a drag preview", () => {
    const detector = createShiftDetector("none");
    detector.preview({ from: "none", to: "warm" } as never);

    expect(detector.store("neutral", "backend")).toEqual({ stage: null, turn: null });
    expect(detector.preview({ from: "neutral", to: "warm" } as never)).toEqual({
      from: "neutral",
      to: "warm",
      steps: 1,
    });
  });

  it.each([
    ["by_hand", "neutral", { stage: null, turn: null }, "warm"],
    ["by_hand", "warm", { stage: null, turn: null }, "warm"],
    ["backend", "warm", { stage: RISE, turn: RISE }, "warm"],
    ["replace", "close", { stage: TO_CLOSE, turn: null }, "close"],
  ] as const)("after an unfinished preview of warm, store(%s, %s) gives %j and shows %s", (cause, to, expected, shown) => {
    const detector = createShiftDetector("neutral");
    expect(detector.preview({ from: "neutral", to: "warm" } as never)).toEqual(RISE);
    expect(detector.store(to, cause)).toEqual(expected);
    expect(detector.staged()).toBe(shown);
  });

  it("uses the next drag's starting attitude after the previous drag never finished", () => {
    const detector = createShiftDetector("neutral");
    detector.preview({ from: "neutral", to: "warm" } as never);

    expect(detector.preview({ from: "neutral", to: "cold" } as never)).toEqual({
      from: "neutral",
      to: "cold",
      steps: 1,
    });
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
