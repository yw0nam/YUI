import { describe, expect, it } from "vitest";
import { bubbleOutputOf } from "./bubble-display-settings";

describe("bubbleOutputOf", () => {
  it.each([
    ["recede", "always"],
    ["keep", "always"],
    ["voice_only", "voice_only"],
  ] as const)("maps %s to bubble output %s", (mode, expected) => {
    expect(bubbleOutputOf(mode)).toBe(expected);
  });
});
