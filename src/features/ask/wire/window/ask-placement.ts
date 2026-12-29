/** The Ask window's box beside this pet window, read from the native window and monitors in screen points. */

import type { ScreenRect } from "../../../../contract";
import { ASK_WINDOW_WIDTH, askWindowRect } from "../../../../io/window/geometry/ask-position";
import {
  listScreenMonitors,
  primaryScreenMonitor,
  screenWindow,
} from "../../../../io/window/geometry/tauri-frame-window";
import { nearestWorkArea } from "../../../../io/window/geometry/threads-position";

/** The work area's 12px inset on each side, which a tall page's window stops at. */
const INSETS_PX = 24;

export async function askRectBesidePet(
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
    width: ASK_WINDOW_WIDTH,
  });
}
