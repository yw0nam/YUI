import { describe, expect, it } from "vitest";
import * as bubbleDisplay from "./bubble-display-settings";

describe("bubbleOutputOf", () => {
  it.each([
    ["recede", "always"],
    ["keep", "always"],
    ["voice_only", "voice_only"],
  ] as const)("maps %s to bubble output %s", (mode, expected) => {
    expect(bubbleDisplay.bubbleOutputOf?.(mode)).toBe(expected);
  });
});
