import { expect, it } from "vitest";
import { planMenu, planMenuWindow, planTop } from "./layout";

const workArea = { x: 0, y: 25, width: 1440, height: 875 };
// As measured: the right column with its Rest list, every other column, and the tallest one.
const sizes = { right: 101, wide: 171, height: { none: 256, folded: 344 } };

it.each([
  // 88 from her centre, then the column on the 8px grid, then 4px of bow and 32px of shadow.
  ["two columns mid-screen", 720, sizes, { fold: "none", reachLeft: 300, reachRight: 228 }],
  [
    "her own half where a column is narrower",
    720,
    { ...sizes, right: 40 },
    { fold: "none", reachLeft: 300, reachRight: 200 },
  ],
  [
    "one column on her right near the left edge",
    250,
    sizes,
    { fold: "right", reachLeft: 200, reachRight: 300 },
  ],
  [
    "one column on her left near the right edge",
    1300,
    sizes,
    { fold: "left", reachLeft: 300, reachRight: 200 },
  ],
] as const)("plans %s", (_name, centre, measured, plan) => {
  expect(planMenu({ centre, half: 200, workArea, sizes: measured })).toEqual(plan);
});

it.each([
  [
    "under her head where the list fits",
    { windowBottom: 600, workBottom: 900 },
    256,
    { top: 120, growUp: 0, growDown: 0 },
  ],
  [
    "8px above the window bottom, the window grown for its shadow",
    { windowBottom: 284, workBottom: 900 },
    256,
    { top: 20, growUp: 4, growDown: 32 },
  ],
  [
    "8px above the work-area bottom",
    { windowBottom: 600, workBottom: 300 },
    256,
    { top: 36, growUp: 0, growDown: 0 },
  ],
  [
    "24px below the top of a window grown up for it",
    { windowBottom: 284, workBottom: 900 },
    344,
    { top: -68, growUp: 92, growDown: 32 },
  ],
] as const)("puts the columns' top %s", (_name, bottoms, height, plan) => {
  expect(planTop({ head: 120, height, ...bottoms })).toEqual(plan);
});

it.each([
  [
    "two columns around her with room on both sides",
    { x: 520, y: 300, width: 400, height: 600 },
    240,
    {
      fold: "none",
      top: 240,
      rect: { x: 420, y: 300, width: 528, height: 600 },
      box: { left: 100, top: 0, width: 400, height: 600 },
    },
  ],
  [
    "one column on her left near the work area's right edge",
    { x: 1100, y: 300, width: 400, height: 600 },
    240,
    {
      fold: "left",
      top: 240,
      rect: { x: 1000, y: 300, width: 500, height: 624 },
      box: { left: 100, top: 0, width: 400, height: 600 },
    },
  ],
  [
    "a window grown above and below hers for a column taller than her window",
    { x: 520, y: 100, width: 400, height: 260 },
    120,
    {
      fold: "none",
      top: -4,
      rect: { x: 420, y: 72, width: 528, height: 320 },
      box: { left: 100, top: 28, width: 400, height: 260 },
    },
  ],
] as const)("plans the menu window for %s", (_name, frame, head, plan) => {
  expect(planMenuWindow({ frame, workArea, sizes, head, nameTop: 100 })).toEqual(plan);
});

it("grows the window up for the name block near its top", () => {
  const frame = { x: 520, y: 300, width: 400, height: 600 };

  expect(planMenuWindow({ frame, workArea, sizes, head: 240, nameTop: 20 })).toEqual({
    fold: "none",
    top: 240,
    rect: { x: 420, y: 222, width: 528, height: 678 },
    box: { left: 100, top: 78, width: 400, height: 600 },
  });
});
