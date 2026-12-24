/** Where the Character menu's columns go beside her, and the menu window around her that holds them. */

import type { ScreenRect } from "../../../contract";
import { roomierSide } from "../../../io/window/geometry/roomier-side";

/** A column's inner edge from her centre: her 64px half-width plus 24px clear. */
const GUTTER_PX = 88;
/** Room between two columns on one side of her. */
const GAP_PX = 24;
/** Room past a column for the work area's edge. */
const MARGIN_PX = 16;
/** Room the menu window keeps around the pills for the larger of the two Float shadows, its sides with the 4px the middle pills bow out. */
const SHADOW_PX = { side: 32 + 4, up: 24, down: 40 };
const GRID_PX = 8;
/** The least room between a column and the bottom of the work area. */
const EDGE_PX = 8;
/** Her name plate at the largest text size, 8px below it to her head and its shadow above. */
const NAME_BLOCK_PX = 66 + 8 + SHADOW_PX.up;

export type Side = "left" | "right";
/** The one side of her both columns stand on where they do not fit around her. */
export type Fold = "none" | Side;

/** The columns as measured in the DOM (px). */
export interface MenuSizes {
  /** The right column, at the top level and in More. */
  right: number;
  /** The left column and its lists. */
  left: number;
  /** The tallest column. */
  height: number;
}

/** Each column's left edge and width (px). */
export type ColumnBoxes = Record<Side, { left: number; width: number }>;

export interface MenuPlan {
  fold: Fold;
  /** Measured from her centre. */
  columns: ColumnBoxes;
  /** How far the menu window reaches left and right of her centre (px). */
  reachLeft: number;
  reachRight: number;
}

/** A column's width: its widest pill on the 8px grid. */
const gridWidth = (px: number): number => Math.ceil(px / GRID_PX) * GRID_PX;

/** The columns on both sides of her while both fit the work area at their widest, else side by side on the roomier side with the right one next to her. */
export function planMenu(input: {
  centre: number;
  half: number;
  workArea: { x: number; y: number; width: number; height: number };
  sizes: MenuSizes;
}): MenuPlan {
  const { centre, half, workArea, sizes } = input;
  const right = gridWidth(sizes.right);
  const left = gridWidth(sizes.left);
  const roomLeft = centre - workArea.x - MARGIN_PX;
  const roomRight = workArea.x + workArea.width - centre - MARGIN_PX;
  const plan = (fold: Fold, rightEdge: number, leftEdge: number): MenuPlan => ({
    fold,
    columns: { right: { left: rightEdge, width: right }, left: { left: leftEdge, width: left } },
    reachLeft: Math.max(half, SHADOW_PX.side - Math.min(rightEdge, leftEdge)),
    reachRight: Math.max(half, SHADOW_PX.side + Math.max(rightEdge + right, leftEdge + left)),
  });
  if (GUTTER_PX + left <= roomLeft && GUTTER_PX + right <= roomRight)
    return plan("none", GUTTER_PX, -GUTTER_PX - left);
  const fold = roomierSide({ left: centre, right: centre }, workArea);
  const room = fold === "right" ? roomRight : roomLeft;
  // On a side too narrow for both, they slide over her and stay whole on the screen.
  const inner = Math.min(GUTTER_PX, room - left - GAP_PX - right);
  const outer = inner + right + GAP_PX;
  return fold === "right" ? plan(fold, inner, outer) : plan(fold, -inner - right, -outer - left);
}

/** The columns' shared top in her box's px, and how far the menu window grows past hers to hold them with their shadows. */
export function planTop(input: {
  head: number;
  height: number;
  windowBottom: number;
  workBottom: number;
}): { top: number; growUp: number; growDown: number } {
  const { head, height, windowBottom, workBottom } = input;
  const top = Math.min(head, workBottom - EDGE_PX - height);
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
  /** Each column in her box's px, and their shared top. */
  columns: ColumnBoxes;
  top: number;
  /** The columns reach up beside her name plate. */
  crowded: boolean;
  rect: ScreenRect;
  box: { left: number; top: number; width: number; height: number };
} {
  const { frame, workArea, sizes, head, nameTop } = input;
  const centre = frame.x + frame.width / 2;
  const plan = planMenu({ centre, half: frame.width / 2, workArea, sizes });
  const { top, ...grow } = planTop({
    head,
    height: sizes.height,
    windowBottom: frame.height,
    workBottom: workArea.y + workArea.height - frame.y,
  });
  const growUp = Math.max(grow.growUp, NAME_BLOCK_PX - nameTop);
  const rect = {
    x: centre - plan.reachLeft,
    y: frame.y - growUp,
    width: plan.reachLeft + plan.reachRight,
    height: frame.height + growUp + grow.growDown,
  };
  const inBox = ({ left, width }: ColumnBoxes[Side]) => ({ left: frame.width / 2 + left, width });
  return {
    fold: plan.fold,
    columns: { right: inBox(plan.columns.right), left: inBox(plan.columns.left) },
    top,
    crowded: top < nameTop,
    rect,
    box: { left: frame.x - rect.x, top: growUp, width: frame.width, height: frame.height },
  };
}
