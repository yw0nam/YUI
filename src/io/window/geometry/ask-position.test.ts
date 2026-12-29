/** ask-position.test.ts — where the Ask window sits beside her pet window, and on which side of her. */

import { expect, it } from "vitest";
import { askWindowRect } from "./ask-position";

const WORK_AREA = { x: 0, y: 0, width: 2000, height: 1000 };

it.each([
  [
    "sits 12px left of a pet near the right edge, top to her top",
    { x: 1500, y: 100, width: 400 },
    { x: 1030, y: 100, width: 458, height: 300, side: "left" },
  ],
  [
    "clamps into the work area 12px from its edge",
    { x: 200, y: 800, width: 400 },
    { x: 612, y: 688, width: 458, height: 300, side: "right" },
  ],
])("%s", (_, pet, expected) => {
  expect(askWindowRect({ pet, workArea: WORK_AREA, content: { height: 300 }, width: 458 })).toEqual(
    expected,
  );
});
