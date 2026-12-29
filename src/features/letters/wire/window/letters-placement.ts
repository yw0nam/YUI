/** The Letters window's box beside this pet window, read in screen points. */

import type { ScreenRect } from "../../../../contract";
import { lettersWindowRect } from "../../../../io/window/geometry/letters-position";
import {
  listScreenMonitors,
  primaryScreenMonitor,
  screenWindow,
} from "../../../../io/window/geometry/tauri-frame-window";
import { nearestWorkArea } from "../../../../io/window/geometry/threads-position";
import {
  createTextSizeSettings,
  localStorageTextSizeStorage,
} from "../../../../settings/appearance/text-size-settings";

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
  const textScale = createTextSizeSettings({ storage: localStorageTextSizeStorage() }).get().scale;
  return lettersWindowRect({ pet, workArea, content: { height }, textScale });
}
