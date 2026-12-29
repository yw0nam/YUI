/** Pure placement of the letter mark beside her hips, clamped inside the pet window. */

/** Envelope button width and height in CSS px (mocks/character-window/letters.html). */
export const MARK_SIZE_PX = 56;
/** Half of the envelope button, from centre to edge. */
export const MARK_HALF_PX = MARK_SIZE_PX / 2;
/** Edge clearance inside the window so the tilted mark and its drop shadow never clip. */
const EDGE_MARGIN_PX = 8;
const MIN_CENTRE_PX = MARK_HALF_PX + EDGE_MARGIN_PX;

/** 106 px from her midline on the 423 px standing figure in mocks/character-window/letters.html. */
const OFFSET_FRAC = 0.25;

export interface MarkPlaceInput {
  hips: { x: number; y: number };
  charHpx: number;
  side: "left" | "right";
  window: { width: number; height: number };
}

function clampAxis(value: number, size: number): number {
  if (size <= 2 * MIN_CENTRE_PX) return size / 2;
  return Math.max(MIN_CENTRE_PX, Math.min(size - MIN_CENTRE_PX, value));
}

/** Clamps a mark centre inside the pet window with room for its 56 px envelope and shadow. */
export function clampMarkCentre(
  point: { x: number; y: number },
  window: { width: number; height: number },
): { x: number; y: number } {
  return {
    x: clampAxis(point.x, window.width),
    y: clampAxis(point.y, window.height),
  };
}

/** Target centre for the letter mark at hip height beside her, clamped inside the window. */
export function markPlace(input: MarkPlaceInput): { x: number; y: number } {
  const dx = OFFSET_FRAC * input.charHpx;
  const x = input.side === "left" ? input.hips.x - dx : input.hips.x + dx;
  return clampMarkCentre({ x, y: input.hips.y }, input.window);
}
