/** The Letters window's box beside this pet window, read in screen points. */

import type { ScreenRect } from "../../../../contract";
import { askWindowRect } from "../../../../io/window/geometry/ask-position";
import { clampFrameInPlace } from "../../../../io/window/geometry/screen-geometry";
import {
  listScreenMonitors,
  primaryScreenMonitor,
  screenWindow,
} from "../../../../io/window/geometry/tauri-frame-window";
import { nearestWorkArea } from "../../../../io/window/geometry/threads-position";

/** The sheet's 320px note and its 24px transparent margin on both sides. */
const LETTERS_WINDOW_WIDTH = 368;
/** The work area's 12px inset on each side, which a tall page's window stops at. */
const INSETS_PX = 24;

export async function lettersRectBesidePet(
  height: number,
): Promise<ScreenRect & { side: "left" | "right" }> {
  const [pet, list, primary] = await Promise.all([
    screenWindow().frame(),
    listScreenMonitors(),
    primaryScreenMonitor(),
  ]);
  const monitors = list.length ? list : primary ? [primary] : [];
  const workArea = nearestWorkArea(
    { x: pet.x + pet.width / 2, y: pet.y + pet.height / 2 },
    monitors,
  );
  if (!workArea) throw new Error("no monitor");
  return askWindowRect({
    pet,
    workArea,
    content: { height: Math.min(height, workArea.height - INSETS_PX) },
    width: LETTERS_WINDOW_WIDTH,
  });
}

/** Keeps a dragged window's frame in the work area of the screen it is on, at the height it asks for. */
export async function lettersRectInPlace(frame: ScreenRect, height: number): Promise<ScreenRect> {
  const [list, primary] = await Promise.all([listScreenMonitors(), primaryScreenMonitor()]);
  const monitors = list.length ? list : primary ? [primary] : [];
  const workArea = nearestWorkArea(
    { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 },
    monitors,
  );
  return clampFrameInPlace({ frame, height, workArea, inset: 12 });
}
