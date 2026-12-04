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
    [{ kind: "motion", signal: { id: 5 } }, null],
    [{ kind: "mouth", value: Number.POSITIVE_INFINITY }, null],
    [{ kind: "directive", envelope: { speech_text: "", emotion: { id: 3 } } }, null],
    [
      { kind: "directive", envelope: { speech_text: "", emotion: { id: "happy" } } },
      { kind: "directive", envelope: { speech_text: "", emotion: { id: "happy" } } },
    ],
  ])("parseFeedFrame(%j) returns %j", (value, expected) => {
    expect(parseFeedFrame(value)).toEqual(expected);
  });
});
