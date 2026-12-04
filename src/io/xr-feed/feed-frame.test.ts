import { describe, expect, it } from "vitest";
import { parseFeedFrame } from "./feed-frame";

describe("parseFeedFrame", () => {
  it.each([
    [
      { kind: "mouth", value: 0.5 },
      { kind: "mouth", value: 0.5 },
    ],
    [{ kind: "nope" }, null],
    ["text", null],
  ])("parseFeedFrame(%j) returns %j", (value, expected) => {
    expect(parseFeedFrame(value)).toEqual(expected);
  });
});
