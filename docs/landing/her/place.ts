import { ledgeSeatX, wallStandX } from "../../../src/ambient/locomotion/climb/climb-geometry";
import type { ScreenRect } from "../../../src/contract";
import type { Renderer } from "../../../src/renderer";
import { avatar } from "./assets";

type Side = "left" | "right";

export interface Places {
  /** Her feet in her own window. */
  anchor: { x: number; y: number };
  /** The side of the browser she stands on; null when neither has room for her on the page. */
  side: Side | null;
  edgeX: number;
  /** Her feet on the page: at the browser's wall, and over her seat on its top edge. */
  wallFeetX: number;
  seatFeetX: number;
}

function browserSide(browser: ScreenRect, page: ScreenRect, standOff: number): Side | null {
  const fits = (side: Side) => {
    const x = wallStandX(side === "right" ? browser.x + browser.width : browser.x, side, standOff);
    return x >= page.x && x <= page.x + page.width;
  };
  return fits("right") ? "right" : fits("left") ? "left" : null;
}

/** Keeps her whole width on the page. */
export function keepOnPage(feetX: number, page: ScreenRect, width: number): number {
  const half = Math.min(width, page.width) / 2;
  return Math.max(page.x + half, Math.min(page.x + page.width - half, feetX));
}

/** Her places at the browser, as she measures now; her canvas is not parked then. `tall` is her standing height. */
export function placesAt(
  browser: ScreenRect,
  page: ScreenRect,
  renderer: Pick<Renderer, "getPerchProbe" | "getCharacterAnchor" | "getCharacterWidthPx">,
  tall = renderer.getPerchProbe()?.charHpx,
): Places | null {
  const anchor = renderer.getCharacterAnchor();
  if (tall === undefined || !anchor) return null;
  const { wall_offset_frac, ledge_walk_min_frac } = avatar.climb;
  const width = renderer.getCharacterWidthPx() ?? 0;
  const side = browserSide(browser, page, wall_offset_frac * tall);
  const from = side ?? "right";
  const edgeX = from === "left" ? browser.x : browser.x + browser.width;
  const wallX = wallStandX(edgeX, from, wall_offset_frac * tall);
  const seatX = ledgeSeatX(edgeX, from, browser.width, tall, ledge_walk_min_frac * tall);
  return {
    anchor,
    side,
    edgeX,
    wallFeetX: keepOnPage(wallX, page, width),
    seatFeetX: keepOnPage(seatX, page, width),
  };
}
