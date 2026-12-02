/** The Ask window's box in screen logical px: beside her pet window on its roomier side. */

import type { ScreenRect } from "../../../contract";
import { roomierSide } from "./roomier-side";
import { clampToWorkArea } from "./screen-geometry";

/** The window's width: the 350px card column, the cloud's 30px padding and its 24px margin on both sides. */
export const ASK_WINDOW_WIDTH = 458;
/** The gap from the pet window, and the box's inset from the work area's edges. */
const ASK_GAP_PX = 12;

/** 12px beside `pet` on its roomier side, top to her top, `content.height` tall, clamped 12px inside the work area; `side` is the side of her it sits on. */
export function askWindowRect({
  pet,
  workArea,
  content,
}: {
  pet: Pick<ScreenRect, "x" | "y" | "width">;
  workArea: ScreenRect;
  content: { height: number };
}): ScreenRect & { side: "left" | "right" } {
  const width = ASK_WINDOW_WIDTH;
  const { height } = content;
  const side = roomierSide({ left: pet.x, right: pet.x + pet.width }, workArea);
  const x = side === "right" ? pet.x + pet.width + ASK_GAP_PX : pet.x - ASK_GAP_PX - width;
  const at = clampToWorkArea(
    x,
    pet.y,
    width,
    height,
    workArea.x + ASK_GAP_PX,
    workArea.y + ASK_GAP_PX,
    workArea.width - 2 * ASK_GAP_PX,
    workArea.height - 2 * ASK_GAP_PX,
  );
  return { ...at, width, height, side };
}
