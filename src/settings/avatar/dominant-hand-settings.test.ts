/**
 * dominant-hand-settings.test.ts — the Dominant hand setting: right unless storage holds one of the
 * two hands.
 */

import { describe, expect, it } from "vitest";
import { createDominantHandSettings, type DominantHandSettings } from "./dominant-hand-settings";

function storing(stored: unknown) {
  return {
    load: () => stored as DominantHandSettings | null,
    save: () => {},
  };
}

describe("createDominantHandSettings", () => {
  it.each([
    ["nothing stored", null],
    ["a hand it does not know", { hand: "up" }],
  ])("reads right with %s", (_case, stored) => {
    const settings = createDominantHandSettings({ storage: storing(stored) });

    expect(settings.get()).toEqual({ hand: "right" });
    settings.dispose();
  });
});
