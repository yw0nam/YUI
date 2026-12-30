/** The Letters window's box beside this pet window, in screen points. */

import type { ScreenRect } from "../../../../contract";
import { besidePetRect } from "../../../../io/window/geometry/beside-pet";
import type { ReadFootprint } from "../../../../io/window/geometry/footprint";
import { clampFrameInPlace } from "../../../../io/window/geometry/screen-geometry";
import {
  listScreenMonitors,
  primaryScreenMonitor,
} from "../../../../io/window/geometry/tauri-frame-window";
import { nearestWorkArea } from "../../../../io/window/geometry/threads-position";

/** The sheet's 380px card and its 24px transparent margin on both sides. */
const LETTERS_WINDOW_WIDTH = 428;
/** The gap kept between a dragged window and the work area's edge. */
const INSET_PX = 12;

export const lettersRectBesidePet = (
  height: number,
  footprint?: ReadFootprint,
): Promise<ScreenRect & { side: "left" | "right" }> =>
  besidePetRect(height, LETTERS_WINDOW_WIDTH, footprint);

/** Keeps a dragged window's frame in the work area of the screen it is on, at the height it asks for. */
export async function lettersRectInPlace(frame: ScreenRect, height: number): Promise<ScreenRect> {
  const [list, primary] = await Promise.all([listScreenMonitors(), primaryScreenMonitor()]);
  const monitors = list.length ? list : primary ? [primary] : [];
  const workArea = nearestWorkArea(
    { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 },
    monitors,
  );
  return clampFrameInPlace({ frame, height, workArea, inset: INSET_PX });
}
