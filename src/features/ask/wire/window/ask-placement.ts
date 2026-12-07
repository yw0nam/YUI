/** The Ask window's box beside this pet window, read from the native window and monitors in logical px. */

import { availableMonitors, getCurrentWindow, primaryMonitor } from "@tauri-apps/api/window";
import type { ScreenRect } from "../../../../contract";
import { askWindowRect } from "../../../../io/window/geometry/ask-position";
import { toScreenMonitor } from "../../../../io/window/geometry/screen-geometry-physical";
import { nearestWorkArea } from "../../../../io/window/geometry/threads-position";

/** The work area's 12px inset on each side, which a tall page's window stops at. */
const INSETS_PX = 24;

export async function askRectBesidePet(
  height: number,
): Promise<ScreenRect & { side: "left" | "right" }> {
  const win = getCurrentWindow();
  const [position, size, scale, list, primary] = await Promise.all([
    win.outerPosition(),
    win.outerSize(),
    win.scaleFactor(),
    availableMonitors(),
    primaryMonitor(),
  ]);
  const pet = {
    x: position.x / scale,
    y: position.y / scale,
    width: size.width / scale,
    height: size.height / scale,
  };
  const monitors = (list.length ? list : primary ? [primary] : []).map(toScreenMonitor);
  const workArea = nearestWorkArea(
    { x: pet.x + pet.width / 2, y: pet.y + pet.height / 2 },
    monitors,
  );
  if (!workArea) throw new Error("no monitor");
  return askWindowRect({
    pet,
    workArea,
    content: { height: Math.min(height, workArea.height - INSETS_PX) },
  });
}
