import { describe, expect, it } from "vitest";
import { createShiftDetector } from "./shift-detector";

describe("shift detector", () => {
  it("reports nothing while the attitude toward the user stays the same", () => {
    const detector = createShiftDetector("neutral");
    expect(detector.store("neutral", "backend")).toEqual({ stage: null, turn: null });
  });

  it("reports a backend rise of one attitude as one staging and one turn", () => {
    const detector = createShiftDetector("neutral");
    expect(detector.store("warm", "backend")).toEqual({
      stage: { from: "neutral", to: "warm", steps: 1 },
      turn: { from: "neutral", to: "warm", steps: 1 },
    });
  });

  it("reports a backend rise across two attitudes as one staging and one turn of two steps", () => {
    const detector = createShiftDetector("neutral");
    expect(detector.store("close", "backend")).toEqual({
      stage: { from: "neutral", to: "close", steps: 2 },
      turn: { from: "neutral", to: "close", steps: 2 },
    });
  });

  it("reports a backend fall as one staging and one turn", () => {
    const detector = createShiftDetector("neutral");
    expect(detector.store("hostile", "backend")).toEqual({
      stage: { from: "neutral", to: "hostile", steps: 2 },
      turn: { from: "neutral", to: "hostile", steps: 2 },
    });
  });

  it("reports nothing on the first rating of a relation that was not rated", () => {
    const detector = createShiftDetector("none");
    expect(detector.store("warm", "backend")).toEqual({ stage: null, turn: null });
  });

  it("stages a by-hand change and gives no turn", () => {
    const detector = createShiftDetector("neutral");
    expect(detector.store("warm", "by_hand")).toEqual({
      stage: { from: "neutral", to: "warm", steps: 1 },
      turn: null,
    });
  });

  it("stages a replace and gives no turn", () => {
    const detector = createShiftDetector("neutral");
    expect(detector.store("warm", "replace")).toEqual({
      stage: { from: "neutral", to: "warm", steps: 1 },
      turn: null,
    });
  });

  it("stages a drag preview once, and nothing more while it rests on the same attitude", () => {
    const detector = createShiftDetector("neutral");
    expect(detector.preview("warm")).toEqual({ from: "neutral", to: "warm", steps: 1 });
    expect(detector.preview("warm")).toBeNull();
  });

  it("stages nothing when the slider is released where the drag preview already went", () => {
    const detector = createShiftDetector("neutral");
    detector.preview("warm");
    expect(detector.store("warm", "by_hand")).toEqual({ stage: null, turn: null });
  });

  it("stages no fall when a by-hand write keeps the stored attitude after a drag preview", () => {
    const detector = createShiftDetector("neutral");
    detector.preview("warm");
    expect(detector.store("neutral", "by_hand")).toEqual({ stage: null, turn: null });
  });

  it("keeps the previewed attitude across an unrelated write, so the next preview stages from it", () => {
    const detector = createShiftDetector("neutral");
    detector.preview("warm");
    detector.store("neutral", "by_hand");
    expect(detector.preview("close")).toEqual({ from: "warm", to: "close", steps: 1 });
  });

  it("takes a drag preview from an unrated relation as the next baseline, without a staging", () => {
    const detector = createShiftDetector("none");
    expect(detector.preview("warm")).toBeNull();
    expect(detector.preview("close")).toEqual({ from: "warm", to: "close", steps: 1 });
  });

  it("gives the turn and no second staging when the backend lands where the drag preview went", () => {
    const detector = createShiftDetector("neutral");
    detector.preview("warm");
    expect(detector.store("warm", "backend")).toEqual({
      stage: null,
      turn: { from: "neutral", to: "warm", steps: 1 },
    });
  });

  it("stages and turns when the drag preview was withdrawn before the backend rose", () => {
    const detector = createShiftDetector("neutral");
    detector.preview("warm");
    expect(detector.preview(null)).toBeNull();
    expect(detector.store("warm", "backend")).toEqual({
      stage: { from: "neutral", to: "warm", steps: 1 },
      turn: { from: "neutral", to: "warm", steps: 1 },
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
