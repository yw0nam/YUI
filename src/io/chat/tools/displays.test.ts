import { expect, it } from "vitest";
import { findDisplay, listDisplays } from "./displays";

const LINUX = [
  { index: 0, name: "eDP-1" },
  { index: 1, name: "DP-1" },
];

it.each([
  ["DP-1", 1],
  ["dp-1", 1],
  ["edp", 0],
  ["DP", null],
  ["1", 1],
  [2, null],
])("finds the display %s names, a whole name before a part of one", (value, index) => {
  expect(findDisplay(value, LINUX)).toBe(index);
});

it("lists displays without a name by index, and says when there are none", () => {
  expect(listDisplays([{ index: 0 }, { index: 1, name: "LG" }])).toBe('displays: 0, 1 "LG"');
  expect(listDisplays([])).toBe("displays: none");
});
