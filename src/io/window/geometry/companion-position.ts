/**
 * Where a companion window (the message window, the unified chat window) opens beside her body box.
 * initialCompanionPosition is the pure placement rule; resolveCompanionPosition reads her body box
 * (falling back to the opening window's frame) and the monitors through the adapter.
 */

import type { ScreenRect } from "../../../contract";
import { petAnchorRect } from "./beside-pet";
import type { ReadFootprint } from "./footprint";
import { clampToWorkArea, monitorAtLogical, type ScreenMonitor } from "./screen-geometry";
import { listScreenMonitors } from "./tauri-frame-window";

/** Gap (screen points) between her body box's right edge and the companion window. */
const COMPANION_GAP_PX = 12;
/** Fixed width (screen points) of a companion column window; its bubble and input size to it. */
export const COMPANION_COLUMN_WIDTH = 340;
/** Height (screen points) of an idle companion window — a 26px handle and its border inside the column's 8px padding. */
export const COMPANION_HANDLE_HEIGHT = 44;

interface CompanionPlacement {
  /** Last stored origin in screen points, null until the window has been moved. */
  stored: { screenX: number | null; screenY: number | null };
  /** Her body box (outer frame fallback) in screen points. */
  pet: ScreenRect;
  monitors: ScreenMonitor[];
  /** The window box in screen points the position must keep on screen. */
  size: { width: number; height: number };
}

/**
 * Where a companion window opens, in screen points: the stored position when there
 * is one, else beside her body box's top-right corner — clamped either way into
 * the work area of the monitor holding the candidate point or her body box.
 */
export function initialCompanionPosition({ stored, pet, monitors, size }: CompanionPlacement): {
  x: number;
  y: number;
} {
  const candidate =
    stored.screenX !== null && stored.screenY !== null
      ? { x: stored.screenX, y: stored.screenY }
      : { x: pet.x + pet.width + COMPANION_GAP_PX, y: pet.y };
  // A window parked on a second display must be clamped there, not dragged back to the pet's.
  const monitor =
    monitorAtLogical(monitors, candidate.x, candidate.y) ??
    monitorAtLogical(monitors, pet.x, pet.y);
  if (!monitor) return candidate;
  return clampToWorkArea(
    candidate.x,
    candidate.y,
    size.width,
    size.height,
    monitor.workArea.x,
    monitor.workArea.y,
    monitor.workArea.width,
    monitor.workArea.height,
  );
}

/** Where to open, in screen points, beside the current window. */
export async function resolveCompanionPosition(
  stored: {
    screenX: number | null;
    screenY: number | null;
  },
  footprint?: ReadFootprint,
): Promise<{ x: number; y: number }> {
  const [pet, monitors] = await Promise.all([petAnchorRect(footprint), listScreenMonitors()]);
  return initialCompanionPosition({
    stored,
    pet,
    monitors,
    size: { width: COMPANION_COLUMN_WIDTH, height: COMPANION_HANDLE_HEIGHT },
  });
}
