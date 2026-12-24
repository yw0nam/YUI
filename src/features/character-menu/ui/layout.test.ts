import { expect, it } from "vitest";
import { planMenu, planMenuWindow, planTop } from "./layout";

const workArea = { x: 0, y: 25, width: 1440, height: 875 };
// As measured: the right column at both levels, the left one with every list it opens, Rest's included, and the tallest one.
const sizes = { right: 101, left: 171, height: 256 };

it.each([
  // 88 from her centre, then the column on the 8px grid, then 4px of bow and 32px of shadow.
  [
    "around her mid-screen",
    { centre: 720 },
    {
      fold: "none",
      columns: { right: { left: 88, width: 104 }, left: { left: -264, width: 176 } },
      reachLeft: 300,
      reachRight: 228,
    },
  ],
  [
    "around her, no closer than her own half where a column is narrower",
    { centre: 720, sizes: { ...sizes, right: 40 } },
    {
      fold: "none",
      columns: { right: { left: 88, width: 40 }, left: { left: -264, width: 176 } },
      reachLeft: 300,
      reachRight: 200,
    },
  ],
  [
    "side by side on her right near the left edge, the right one next to her",
    { centre: 250 },
    {
      fold: "right",
      columns: { right: { left: 88, width: 104 }, left: { left: 216, width: 176 } },
      reachLeft: 200,
      reachRight: 428,
    },
  ],
  [
    "side by side on her left near the right edge, the right one next to her",
    { centre: 1300 },
    {
      fold: "left",
      columns: { right: { left: -192, width: 104 }, left: { left: -392, width: 176 } },
      reachLeft: 428,
      reachRight: 200,
    },
  ],
  [
    "on her own monitor where a second one starts beside her",
    { centre: -100, workArea: { x: -1920, y: 25, width: 1920, height: 1055 } },
    {
      fold: "left",
      columns: { right: { left: -192, width: 104 }, left: { left: -392, width: 176 } },
      reachLeft: 428,
      reachRight: 200,
    },
  ],
  [
    "over her, whole on the screen, where neither side holds both",
    { centre: 250, workArea: { ...workArea, width: 500 } },
    {
      fold: "right",
      columns: { right: { left: -70, width: 104 }, left: { left: 58, width: 176 } },
      reachLeft: 200,
      reachRight: 270,
    },
  ],
] as const)("plans the columns %s", (_name, over, plan) => {
  expect(planMenu({ half: 200, workArea, sizes, ...over })).toEqual(plan);
});

it.each([
  [
    "at her head where the tallest column fits",
    { windowBottom: 600, workBottom: 900 },
    256,
    { top: 120, growUp: 0, growDown: 0 },
  ],
  [
    "at her head past the bottom of her window, which the menu window grows below",
    { windowBottom: 284, workBottom: 900 },
    256,
    { top: 120, growUp: 0, growDown: 132 },
  ],
  [
    "8px above the work-area bottom",
    { windowBottom: 600, workBottom: 300 },
    256,
    { top: 36, growUp: 0, growDown: 0 },
  ],
  [
    "above her window, which the menu window grows 24px past",
    { windowBottom: 600, workBottom: 200 },
    256,
    { top: -64, growUp: 88, growDown: 0 },
  ],
] as const)("puts the columns' top %s", (_name, bottoms, height, plan) => {
  expect(planTop({ head: 120, height, ...bottoms })).toEqual(plan);
});

it.each([
  [
    "around her with room on both sides",
    { x: 520, y: 300 },
    {
      fold: "none",
      columns: { right: { left: 288, width: 104 }, left: { left: -64, width: 176 } },
      top: 240,
      crowded: false,
      rect: { x: 420, y: 300, width: 528, height: 600 },
      box: { left: 100, top: 0, width: 400, height: 600 },
    },
  ],
  [
    "on her left near the work area's right edge",
    { x: 1100, y: 300 },
    {
      fold: "left",
      columns: { right: { left: 8, width: 104 }, left: { left: -192, width: 176 } },
      top: 240,
      crowded: false,
      rect: { x: 872, y: 300, width: 628, height: 600 },
      box: { left: 228, top: 0, width: 400, height: 600 },
    },
  ],
  [
    "raised beside her name plate near the work area's bottom",
    { x: 520, y: 560 },
    {
      fold: "none",
      columns: { right: { left: 288, width: 104 }, left: { left: -64, width: 176 } },
      top: 76,
      crowded: true,
      rect: { x: 420, y: 560, width: 528, height: 600 },
      box: { left: 100, top: 0, width: 400, height: 600 },
    },
  ],
] as const)("plans the menu window %s", (_name, at, plan) => {
  const frame = { ...at, width: 400, height: 600 };
  expect(planMenuWindow({ frame, workArea, sizes, head: 240, nameTop: 100 })).toEqual(plan);
});

it("grows the window up for the name block near its top", () => {
  const frame = { x: 520, y: 300, width: 400, height: 600 };

  const { rect, box } = planMenuWindow({ frame, workArea, sizes, head: 240, nameTop: 20 });

  expect([rect, box]).toEqual([
    { x: 420, y: 222, width: 528, height: 678 },
    { left: 100, top: 78, width: 400, height: 600 },
  ]);
});
