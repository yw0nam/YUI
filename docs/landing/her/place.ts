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

/** From her feet to the wall she stands at; with her hands on her hips she reaches as far. */
export const reach = (tall: number) => avatar.climb.wall_offset_frac * tall;

/** Her places at the browser, as she measures now; her canvas is not parked then. `tall` is her standing height. */
export function placesAt(
  browser: ScreenRect,
  page: ScreenRect,
  renderer: Pick<Renderer, "getPerchProbe" | "getCharacterAnchor">,
  tall = renderer.getPerchProbe()?.charHpx,
): Places | null {
  const anchor = renderer.getCharacterAnchor();
  if (tall === undefined || !anchor) return null;
  const half = reach(tall);
  const min = page.x + half;
  const max = page.x + page.width - half;
  const edge = (side: Side) => (side === "right" ? browser.x + browser.width : browser.x);
  const wall = (side: Side) => wallStandX(edge(side), side, half);
  const fits = (side: Side) => wall(side) >= min && wall(side) <= max;
  const keep = (feetX: number) => Math.max(min, Math.min(max, feetX));

  const side = fits("right") ? "right" : fits("left") ? "left" : null;
  const from = side ?? "right";
  const walkIn = avatar.climb.ledge_walk_min_frac * tall;
  return {
    anchor,
    side,
    edgeX: edge(from),
    wallFeetX: keep(wall(from)),
    seatFeetX: keep(ledgeSeatX(edge(from), from, browser.width, tall, walkIn)),
  };
}
