/** Pure placement geometry for the read-only Artifact window beside a pet window. */

import type { ScreenRect } from "../../../contract";
import { roomierSide } from "./roomier-side";
import { clampToWorkArea } from "./screen-geometry";

/** Transparent padding around the panel inside the window for the float shadow. */
export const ARTIFACT_PANEL_INSET_PX = 8;
/** Approved D-72 panel width. */
export const ARTIFACT_DEFAULT_WIDTH = 420;
/** Default panel height. */
export const ARTIFACT_DEFAULT_HEIGHT = 460;
/** Narrowed panel width when coexisting beside Ask on a 1280px screen. */
export const ARTIFACT_COMPACT_WIDTH = 340;
/** Smallest panel width before falling back to overlap. */
export const ARTIFACT_MIN_WIDTH = 320;
/** Gap from the pet/Ask window and inset from the work area edges. */
export const ARTIFACT_GAP_PX = 12;

/** The work area less the 12 px inset on every side. */
function insetBounds(workArea: ScreenRect): ScreenRect {
  return {
    x: workArea.x + ARTIFACT_GAP_PX,
    y: workArea.y + ARTIFACT_GAP_PX,
    width: Math.max(0, workArea.width - 2 * ARTIFACT_GAP_PX),
    height: Math.max(0, workArea.height - 2 * ARTIFACT_GAP_PX),
  };
}

export function artifactWindowRect({
  pet,
  workArea,
  avoidSide,
  avoidRect,
  height: panelHeight = ARTIFACT_DEFAULT_HEIGHT,
}: {
  pet: Pick<ScreenRect, "x" | "y" | "width">;
  workArea: ScreenRect;
  avoidSide?: "left" | "right";
  avoidRect?: Pick<ScreenRect, "x" | "width">;
  height?: number;
}): ScreenRect & { side: "left" | "right" } {
  const pad = 2 * ARTIFACT_PANEL_INSET_PX;
  const bounds = insetBounds(workArea);
  const defaultWidth = Math.min(ARTIFACT_DEFAULT_WIDTH + pad, bounds.width);
  const compactWidth = Math.min(ARTIFACT_COMPACT_WIDTH + pad, bounds.width);
  const minWidth = Math.min(ARTIFACT_MIN_WIDTH + pad, bounds.width);
  const height = Math.min(panelHeight + pad, bounds.height);

  const placeBeside = (
    side: "left" | "right",
    width: number,
    anchorX?: number,
    anchorW?: number,
  ) => {
    const baseLeft = anchorX ?? pet.x;
    const baseRight =
      anchorX !== undefined && anchorW !== undefined ? anchorX + anchorW : pet.x + pet.width;
    const x = side === "right" ? baseRight + ARTIFACT_GAP_PX : baseLeft - ARTIFACT_GAP_PX - width;
    const at = clampToWorkArea(
      x,
      pet.y,
      width,
      height,
      bounds.x,
      bounds.y,
      bounds.width,
      bounds.height,
    );
    return { ...at, width, height, side };
  };

  if (!avoidSide) {
    const side = roomierSide({ left: pet.x, right: pet.x + pet.width }, workArea);
    return placeBeside(side, defaultWidth);
  }

  const opposite: "left" | "right" = avoidSide === "right" ? "left" : "right";
  const oppositeRoom =
    opposite === "right"
      ? bounds.x + bounds.width - (pet.x + pet.width + ARTIFACT_GAP_PX)
      : pet.x - ARTIFACT_GAP_PX - bounds.x;
  if (oppositeRoom >= minWidth) {
    return placeBeside(opposite, Math.min(defaultWidth, oppositeRoom));
  }

  const anchorX = avoidRect?.x ?? pet.x;
  const anchorW = avoidRect?.width ?? pet.width;
  const sameSideRoom =
    avoidSide === "right"
      ? bounds.x + bounds.width - (anchorX + anchorW + ARTIFACT_GAP_PX)
      : anchorX - ARTIFACT_GAP_PX - bounds.x;
  if (sameSideRoom >= defaultWidth) {
    return placeBeside(avoidSide, defaultWidth, anchorX, anchorW);
  }
  if (sameSideRoom >= compactWidth) {
    return placeBeside(avoidSide, compactWidth, anchorX, anchorW);
  }
  if (sameSideRoom >= minWidth) {
    return placeBeside(avoidSide, sameSideRoom, anchorX, anchorW);
  }
  // Overlap fallback: Ask keeps higher z-order; Artifact stays inside work-area bounds.
  return placeBeside(avoidSide, minWidth, anchorX, anchorW);
}

/** The frame kept in place: x, y and width stay, height follows the panel inside the work area. */
export function artifactInPlaceRect({
  frame,
  height: panelHeight,
  workArea,
}: {
  frame: ScreenRect;
  height: number;
  workArea: ScreenRect | null;
}): ScreenRect {
  const height = panelHeight + 2 * ARTIFACT_PANEL_INSET_PX;
  if (!workArea) return { ...frame, height };
  const bounds = insetBounds(workArea);
  const capped = Math.min(height, bounds.height);
  const at = clampToWorkArea(
    frame.x,
    frame.y,
    frame.width,
    capped,
    bounds.x,
    bounds.y,
    bounds.width,
    bounds.height,
  );
  return { ...at, width: frame.width, height: capped };
}
