/** The unit-free geometry every window mover shares. */

import type { ScreenRect } from "../../../contract";

/** Whether two rects in the same space share any area; touching edges do not. */
export function overlaps(a: ScreenRect, b: ScreenRect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/** How far apart two floor lines may read and still count as the same one, float rounding included. */
export const FLOOR_LINE_TOLERANCE_PX = 1;

/**
 * `x` when it already lies inside one of `segments`, else the nearest segment end.
 * `x` unchanged when `segments` is empty — a travel exists precisely to cross the
 * stretches this would otherwise clamp out of.
 */
export function clampToFloorSegments(
  segments: Array<{ left: number; right: number }>,
  x: number,
): number {
  let best = x;
  let bestDist = Infinity;
  for (const seg of segments) {
    const clamped = Math.min(Math.max(x, seg.left), seg.right);
    const dist = Math.abs(clamped - x);
    if (dist < bestDist) {
      bestDist = dist;
      best = clamped;
    }
  }
  return best;
}

// ─── Work-area clamp ──────────────────────────────────────────────────────
// Mirror of the pure `clamp_to_work_area` in src-tauri/src/drag.rs. Keep in sync.

/**
 * Clamp logical position `(x, y)` so that a window of size `(w × h)` stays
 * within the monitor's logical work area `(workX, workY, workW, workH)`.
 * All arguments in logical pixels. Returns the clamped `{ x, y }`.
 */
export function clampToWorkArea(
  x: number,
  y: number,
  w: number,
  h: number,
  workX: number,
  workY: number,
  workW: number,
  workH: number,
): { x: number; y: number } {
  return {
    x: Math.max(workX, Math.min(x, workX + workW - w)),
    y: Math.max(workY, Math.min(y, workY + workH - h)),
  };
}