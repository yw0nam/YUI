/** The Ask window's box in screen logical px: beside her pet window on its roomier side. */

import type { ScreenRect } from "../../../contract";

export function askWindowRect(_: {
  pet: Pick<ScreenRect, "x" | "y" | "width">;
  workArea: ScreenRect;
  content: { height: number };
}): ScreenRect {
  return { x: 0, y: 0, width: 0, height: 0 };
}
