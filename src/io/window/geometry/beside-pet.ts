/** Her body box (falling back to her outer window frame) beside which Ask, Letters, Artifact, Message, Unified and Threads open, in screen points. */

import type { ScreenRect } from "../../../contract";
import { createLogger } from "../../../logger";
import { askWindowRect } from "./ask-position";
import type { ReadFootprint } from "./footprint";
import { listScreenMonitors, primaryScreenMonitor, screenWindow } from "./tauri-frame-window";
import { nearestWorkArea } from "./threads-position";

const log = createLogger("beside-pet");

/** The work area's 12px inset on each side, which a tall page's window stops at. */
const INSETS_PX = 24;

/** Her body box beside the pet window's outer frame: the body's x and width, the window's y and height. */
export async function petAnchorRect(footprint?: ReadFootprint): Promise<ScreenRect> {
  const [pet, fp] = await Promise.all([
    screenWindow().frame(),
    footprint
      ? footprint().catch((error) => {
          log.warn("footprint_read_failed", { error: String(error) });
          return null;
        })
      : Promise.resolve(null),
  ]);
  return fp ? { x: fp.box.x, y: pet.y, width: fp.box.width, height: pet.height } : pet;
}

export async function besidePetRect(
  height: number,
  width: number,
  footprint?: ReadFootprint,
): Promise<ScreenRect & { side: "left" | "right" }> {
  const [pet, list, primary] = await Promise.all([
    petAnchorRect(footprint),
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
