/** The Letters window's box beside her pet window: the 320px sheet with room for its shadow and turn. */

import type { ScreenRect } from "../../../contract";
import { askWindowRect } from "./ask-position";

/** The 320px sheet with 20px on both sides for its 14px shadow and −0.6° turn. */
export const LETTERS_WINDOW_WIDTH = 360;
/** The tallest the panel grows at 100% text; larger text caps at the work area less its insets. */
const MAX_HEIGHT_PX = 500;
/** The work area's 12px inset on each side. */
const INSETS_PX = 24;

export function lettersWindowRect({
  pet,
  workArea,
  content,
  textScale,
}: {
  pet: Pick<ScreenRect, "x" | "y" | "width">;
  workArea: ScreenRect;
  content: { height: number };
  textScale: number;
}): ScreenRect & { side: "left" | "right" } {
  const cap = textScale > 1 ? workArea.height - INSETS_PX : MAX_HEIGHT_PX;
  return askWindowRect({
    pet,
    workArea,
    content: { height: Math.min(content.height, cap) },
    width: LETTERS_WINDOW_WIDTH,
  });
}
