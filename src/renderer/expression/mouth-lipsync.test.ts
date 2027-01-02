/**
 * mouth-lipsync.test.ts — stateful amplitude mouth driver and expression describe helper.
 *
 * Pins easing, missing-expression handling, stopping, and the observable applied weight against
 * a fake expressionManager, plus what describeExpressions reports for an expressionMap.
 */

import { describe, expect, it, vi } from "vitest";
import { createMouthLipsync, describeExpressions } from "./mouth-lipsync";

function createExpressionManager(hasMouth = true) {
  return {
    setValue: vi.fn<(key: string, weight: number) => void>(),
    getExpression: (key: string) => (hasMouth && key === "aa" ? {} : null),
  };
}

describe("createMouthLipsync — target and easing", () => {
  it("clamps setOpen to the inclusive unit range", () => {
    const mouth = createMouthLipsync();
    const em = createExpressionManager();

    mouth.setOpen(2);
    mouth.step(10, em);
    expect(mouth.openValue()).toBeCloseTo(1, 6);

    mouth.setOpen(-1);
    mouth.step(10, em);
    expect(mouth.openValue()).toBeCloseTo(0, 6);
  });

  it("eases toward the target by the elapsed time", () => {
    const mouth = createMouthLipsync();
    const em = createExpressionManager();
    mouth.setOpen(1);

    mouth.step(0.016, em);

    expect(em.setValue).toHaveBeenCalledTimes(1);
    expect(em.setValue).toHaveBeenCalledWith("aa", expect.closeTo(0.391, 4));
    expect(mouth.openValue()).toBeCloseTo(0.391, 4);
  });

  it("eases the same elapsed time to the same weight at 60 and 120 Hz", () => {
    const openAt = (dt: number, steps: number): number => {
      const mouth = createMouthLipsync();
      const em = createExpressionManager();
      mouth.setOpen(1);
      for (let i = 0; i < steps; i += 1) mouth.step(dt, em);
      return mouth.openValue();
    };

    expect(openAt(1 / 60, 3)).toBeCloseTo(openAt(1 / 120, 6), 6);
  });

  it("no-ops when the model lacks the aa expression", () => {
    const mouth = createMouthLipsync();
    const em = createExpressionManager(false);
    mouth.setOpen(1);

    mouth.step(0.016, em);

    expect(em.setValue).not.toHaveBeenCalled();
    expect(mouth.openValue()).toBe(0);
  });

  it("eases the applied weight closed after stop", () => {
    const mouth = createMouthLipsync();
    const em = createExpressionManager();
    mouth.setOpen(1);
    mouth.step(0.016, em);
    expect(mouth.openValue()).toBeCloseTo(0.391, 4);

    mouth.stop();
    mouth.step(0.016, em);

    expect(em.setValue).toHaveBeenLastCalledWith("aa", expect.closeTo(0.2381, 4));
    expect(mouth.openValue()).toBeCloseTo(0.2381, 4);
  });
});

describe("describeExpressions — with expressionMap containing 'aa'", () => {
  it("returns all expression names and hasMouth:true", () => {
    const em = { expressionMap: { aa: {}, blink: {}, happy: {} } };
    const result = describeExpressions(em);
    expect(result.expressions).toEqual(expect.arrayContaining(["aa", "blink", "happy"]));
    expect(result.expressions).toHaveLength(3);
    expect(result.hasMouth).toBe(true);
  });
});

describe("describeExpressions — expressionMap without 'aa'", () => {
  it("returns hasMouth:false", () => {
    const em = { expressionMap: { a: {}, i: {} } };
    const result = describeExpressions(em);
    expect(result.expressions).toEqual(expect.arrayContaining(["a", "i"]));
    expect(result.hasMouth).toBe(false);
  });
});

describe("describeExpressions — null/undefined input", () => {
  it.each<[string, Parameters<typeof describeExpressions>[0]]>([
    ["null", null],
    ["undefined", undefined],
    ["an absent expressionMap", {}],
  ])("returns empty expressions and hasMouth:false for %s", (_label, input) => {
    const result = describeExpressions(input);
    expect(result.expressions).toEqual([]);
    expect(result.hasMouth).toBe(false);
  });
});
