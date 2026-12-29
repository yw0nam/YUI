/** The Letters window's box beside her pet window: the 320px sheet with room for its shadow and turn. */

import type { ScreenRect } from "../../../contract";

export function lettersWindowRect(_input: {
  pet: Pick<ScreenRect, "x" | "y" | "width">;
  workArea: ScreenRect;
  content: { height: number };
  textScale: number;
}): ScreenRect & { side: "left" | "right" } {
  return { x: 0, y: 0, width: 0, height: 0, side: "left" };
}
