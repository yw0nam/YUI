/** Where the Character menu's columns go beside her, and the menu window around her that holds them. */

import type { ScreenRect } from "../../../contract";
import { roomierSide } from "../../../io/window/geometry/roomier-side";

/** A column's inner edge from her centre: her 64px half-width plus 24px clear. */
const GUTTER_PX = 88;
/** Room past a column for the work area's edge, before the menu folds. */
const MARGIN_PX = 16;
/** Room the menu window keeps around the pills for the larger of the two Float shadows, its sides with the 4px the middle pills bow out. */
const SHADOW_PX = { side: 32 + 4, up: 24, down: 40 };
const GRID_PX = 8;
/** The least room between a column and the bottom of her window or the work area. */
const EDGE_PX = 8;
/** Her name plate at the largest text size, 8px below it to her head and its shadow above. */
const NAME_BLOCK_PX = 66 + 8 + SHADOW_PX.up;

export type Fold = "none" | "left" | "right";

/** The columns as measured in the DOM (px). */
export interface MenuSizes {
  /** The right column and its Rest list. */
  right: number;
  /** Every other column: the left one with its lists, and the folded one. */
  wide: number;
  /** The tallest column, unfolded and folded. */
  height: { none: number; folded: number };
}

export interface MenuPlan {
  fold: Fold;
  /** How far the menu window reaches left and right of her centre (px). */
  reachLeft: number;
  reachRight: number;
}

/** A column's width: its widest pill on the 8px grid. */
export function gridWidth(px: number): number {
  return Math.ceil(px / GRID_PX) * GRID_PX;
}

/** A column's left edge for its side and width, from her centre. */
export function columnLeft(side: "left" | "right", centre: number, width: number): number {
  return side === "right" ? centre + GUTTER_PX : centre - GUTTER_PX - width;
}

/** Two columns while both fit the work area at their widest, else one on the roomier side. */
export function planMenu(input: {
  centre: number;
  half: number;
  workArea: { x: number; y: number; width: number; height: number };
  sizes: MenuSizes;
}): MenuPlan {
  const { centre, half, workArea, sizes } = input;
  const wide = GUTTER_PX + gridWidth(sizes.wide);
  const right = GUTTER_PX + gridWidth(sizes.right);
  const windowReach = (column: number): number => Math.max(half, column + SHADOW_PX.side);
  if (
    centre - wide - MARGIN_PX >= workArea.x &&
    centre + right + MARGIN_PX <= workArea.x + workArea.width
  )
    return { fold: "none", reachLeft: windowReach(wide), reachRight: windowReach(right) };
  return roomierSide({ left: centre, right: centre }, workArea) === "right"
    ? { fold: "right", reachLeft: half, reachRight: windowReach(wide) }
    : { fold: "left", reachLeft: windowReach(wide), reachRight: half };
}

/** The columns' shared top in her box's px, and how far the menu window grows past hers to hold them with their shadows. */
export function planTop(input: {
  head: number;
  height: number;
  windowBottom: number;
  workBottom: number;
}): { top: number; growUp: number; growDown: number } {
  const { head, height, windowBottom, workBottom } = input;
  const top = Math.min(head, Math.min(windowBottom, workBottom) - EDGE_PX - height);
  return {
    top,
    growUp: Math.max(0, SHADOW_PX.up - top),
    growDown: Math.max(0, top + height + SHADOW_PX.down - windowBottom),
  };
}

/** The menu window over her window (screen points), and her box inside it. */
export function planMenuWindow(input: {
  frame: ScreenRect;
  workArea: ScreenRect;
  sizes: MenuSizes;
  head: number;
  /** Her silhouette's top, where her name block's bottom sits 8px above. */
  nameTop: number;
}): {
  fold: Fold;
  /** The columns' shared top in her box's px. */
  top: number;
  rect: ScreenRect;
  box: { left: number; top: number; width: number; height: number };
} {
  const { frame, workArea, sizes, head, nameTop } = input;
  const centre = frame.x + frame.width / 2;
  const plan = planMenu({ centre, half: frame.width / 2, workArea, sizes });
  const columns = planTop({
    head,
    height: plan.fold === "none" ? sizes.height.none : sizes.height.folded,
    windowBottom: frame.height,
    workBottom: workArea.y + workArea.height - frame.y,
  });
  const growUp = Math.max(columns.growUp, NAME_BLOCK_PX - nameTop);
  const rect = {
    x: centre - plan.reachLeft,
    y: frame.y - growUp,
    width: plan.reachLeft + plan.reachRight,
    height: frame.height + growUp + columns.growDown,
  };
  return {
    fold: plan.fold,
    top: columns.top,
    rect,
    box: { left: frame.x - rect.x, top: growUp, width: frame.width, height: frame.height },
  };
}
