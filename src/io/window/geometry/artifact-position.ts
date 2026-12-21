/** Pure placement geometry for the read-only Artifact window beside a pet window. */

import type { ScreenRect } from "../../../contract";

export const ARTIFACT_PANEL_INSET_PX = 8;
export const ARTIFACT_DEFAULT_WIDTH = 420;
export const ARTIFACT_DEFAULT_HEIGHT = 460;
export const ARTIFACT_COMPACT_WIDTH = 340;
export const ARTIFACT_MIN_WIDTH = 320;
export const ARTIFACT_GAP_PX = 12;

export function artifactWindowRect(_opts: {
  pet: Pick<ScreenRect, "x" | "y" | "width">;
  workArea: ScreenRect;
  avoidSide?: "left" | "right";
  avoidRect?: Pick<ScreenRect, "x" | "width">;
}): ScreenRect & { side: "left" | "right" } {
  return { x: 0, y: 0, width: 0, height: 0, side: "right" };
}
