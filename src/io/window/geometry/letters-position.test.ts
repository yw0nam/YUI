/** letters-position.test.ts — where the Letters window sits beside her pet window, and how tall it may grow. */

import { expect, it } from "vitest";
import { lettersWindowRect } from "./letters-position";

const WORK_AREA = { x: 0, y: 0, width: 2000, height: 1000 };

it.each([
  [
    "sits 12px left of her with the sheet width and the content height",
    {
      pet: { x: 1500, y: 100, width: 400 },
      workArea: WORK_AREA,
      content: { height: 300 },
      textScale: 1,
    },
    { x: 1128, y: 100, width: 360, height: 300, side: "left" },
  ],
  [
    "caps the panel at 500px at 100% text",
    {
      pet: { x: 1500, y: 100, width: 400 },
      workArea: WORK_AREA,
      content: { height: 700 },
      textScale: 1,
    },
    { x: 1128, y: 100, width: 360, height: 500, side: "left" },
  ],
  [
    "caps at the work area less its insets at larger text",
    {
      pet: { x: 1500, y: 100, width: 400 },
      workArea: { x: 0, y: 0, width: 2000, height: 2000 },
      content: { height: 2500 },
      textScale: 1.4,
    },
    { x: 1128, y: 12, width: 360, height: 1976, side: "left" },
  ],
])("%s", (_, input, expected) => {
  expect(lettersWindowRect(input)).toEqual(expected);
});
