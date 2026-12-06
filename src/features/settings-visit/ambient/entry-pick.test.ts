import { describe, expect, it } from "vitest";
import { avatarFixture } from "../../../config/load-test-helpers";
import { pickEntry } from "./entry-pick";

const sets = avatarFixture().stage.entry_sets;

describe("pickEntry", () => {
  it.each([
    ["happy", "glad", "excited"],
    ["surprised", "glad", "excited"],
    ["thinking", "plain", "hi_02"],
    ["embarrassed", "glum", "stretch"],
    ["bored", "plain", "hi_02"],
  ])("picks %s's entry from the %s set", (emotion, set, clip) => {
    expect(pickEntry(sets, emotion, new Map(), () => 0)).toEqual({ set, clip });
  });

  it.each([
    [0, "bow"],
    [0.99, "peek"],
  ])("never picks the set's last clip again (draw %d picks %s)", (draw, clip) => {
    const last = new Map([["plain", "hi_02"]]);

    expect(pickEntry(sets, "neutral", last, () => draw)).toEqual({ set: "plain", clip });
  });

  it("repeats a set's only clip", () => {
    const one = { plain: { emotions: ["neutral"], clips: ["calm"] } };

    expect(pickEntry(one, "neutral", new Map([["plain", "calm"]]), () => 0)).toEqual({
      set: "plain",
      clip: "calm",
    });
  });
});
