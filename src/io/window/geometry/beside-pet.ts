/** The box beside her pet window on its roomier side, in screen points: the one read of the Ask and Letters windows. */

import type { ScreenRect } from "../../../contract";
import { askWindowRect } from "./ask-position";
import { listScreenMonitors, primaryScreenMonitor, screenWindow } from "./tauri-frame-window";
import { nearestWorkArea } from "./threads-position";

/** The work area's 12px inset on each side, which a tall page's window stops at. */
const INSETS_PX = 24;

export async function besidePetRect(
  height: number,
  width: number,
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
    width,
  });
}
