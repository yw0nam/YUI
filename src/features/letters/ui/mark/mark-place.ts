/** Pure placement of the letter mark beside her hips, clamped inside the pet window. */

export interface MarkPlaceInput {
  hips: { x: number; y: number };
  charHpx: number;
  side: "left" | "right";
  window: { width: number; height: number };
}

export function clampMarkCentre(
  _point: { x: number; y: number },
  _window: { width: number; height: number },
): { x: number; y: number } {
  return { x: 0, y: 0 };
}

export function markPlace(_input: MarkPlaceInput): { x: number; y: number } {
  return { x: 0, y: 0 };
}
