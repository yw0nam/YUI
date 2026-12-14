// @vitest-environment jsdom
/** chip-column-side.test.ts — the chip column's data-side follows the character's dominant hand. */

import { expect, it } from "vitest";
import { createDominantHandSettings } from "../../settings/avatar/dominant-hand-settings";
import { wireChipColumnSide } from "./chip-column-side";

it("marks the column left for a left-handed character, clears the mark for a right-handed one, and stops following once torn down", () => {
  const hand = createDominantHandSettings();
  hand.setHand("left");
  const column = document.createElement("div");

  const stop = wireChipColumnSide({ column, hand });
  expect(column.dataset.side).toBe("left");

  hand.setHand("right");
  expect(column.dataset.side).toBeUndefined();

  stop();
  hand.setHand("left");
  expect(column.dataset.side).toBeUndefined();
});
