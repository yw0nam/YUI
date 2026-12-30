/** The Ask window's box beside this pet window, in screen points. */

import type { ScreenRect } from "../../../../contract";
import { ASK_WINDOW_WIDTH } from "../../../../io/window/geometry/ask-position";
import { besidePetRect } from "../../../../io/window/geometry/beside-pet";
import type { ReadFootprint } from "../../../../io/window/geometry/footprint";

export const askRectBesidePet = (
  height: number,
  footprint?: ReadFootprint,
): Promise<ScreenRect & { side: "left" | "right" }> =>
  besidePetRect(height, ASK_WINDOW_WIDTH, footprint);
