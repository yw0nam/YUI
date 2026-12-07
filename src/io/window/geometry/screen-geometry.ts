/** The monitor and floor math every window mover shares, in screen points. */

import type { ScreenRect } from "../../../contract";

/** A window as every consumer reads and moves it. Everything is in screen points. */
export interface ScreenWindow {
  /** The outer frame. */
  frame(): Promise<ScreenRect>;
  /** Moves the top-left corner. */
  moveTo(x: number, y: number): Promise<void>;
  /** Sets the outer frame in one OS call where the OS has one. */
  setFrame(rect: ScreenRect): Promise<void>;
}

/** A monitor in screen points. `scaleFactor` is its backing scale, compared but never multiplied. */
export interface ScreenMonitor {
  bounds: ScreenRect;
  workArea: ScreenRect;
  scaleFactor: number;
}

/** Whether two rects in the same space share any area; touching edges do not. */
export function overlaps(_a: ScreenRect, _b: ScreenRect): boolean {
  return false;
}

/** The monitor whose bounds contain the point, or null. */
export function monitorAtLogical(
  _monitors: ScreenMonitor[],
  _x: number,
  _y: number,
): ScreenMonitor | null {
  return {} as ScreenMonitor;
}

/** How far apart two floor lines may read and still count as the same one, float rounding included. */
export const FLOOR_LINE_TOLERANCE_PX = 1;

/** The floor line — the monitor's work-area bottom in screen points. */
export function floorPx(_monitor: ScreenMonitor): number {
  return Number.NaN;
}

export interface DescentEdge {
  side: "left" | "right";
  /** Global x (screen points) of the lower monitor's screen edge. */
  edgeX: number;
  /** The upper floor line she leaves from. */
  topY: number;
  /** The lower monitor's floor line she lands on. */
  bottomY: number;
}

/** The lower-monitor screen edges reachable from `monitor`'s floor line. */
export function descentEdges(
  _monitors: ScreenMonitor[],
  _monitor: ScreenMonitor,
): DescentEdge[] {
  return [{} as DescentEdge];
}

/** The descent edge at either end of `segment`, preferring the end nearest `x`. */
export function edgeAtSegmentEnd(
  _edges: DescentEdge[],
  _segment: { left: number; right: number },
  _windowWidth: number,
  _x: number,
): DescentEdge | null {
  return {} as DescentEdge;
}

/**
 * Window-origin x ranges a stroll may use on `monitor`'s floor: the same-floor span minus
 * every stretch where a window of `windowWidth` standing on the line would overlap another
 * monitor through the `hangPx` it hangs below the feet.
 */
export function floorSegments(
  _monitors: ScreenMonitor[],
  _monitor: ScreenMonitor,
  _windowWidth: number,
  _hangPx: number,
): Array<{ left: number; right: number }> {
  return [{ left: Number.NaN, right: Number.NaN }];
}

/**
 * `x` when it already lies inside one of `segments`, else the nearest segment end.
 * `x` unchanged when `segments` is empty — a travel exists precisely to cross the
 * stretches this would otherwise clamp out of.
 */
export function clampToFloorSegments(
  _segments: Array<{ left: number; right: number }>,
  _x: number,
): number {
  return Number.NaN;
}

/**
 * Clamp logical position `(x, y)` so that a window of size `(w × h)` stays
 * within the monitor's logical work area `(workX, workY, workW, workH)`.
 * All arguments in logical pixels. Returns the clamped `{ x, y }`.
 */
export function clampToWorkArea(
  _x: number,
  _y: number,
  _w: number,
  _h: number,
  _workX: number,
  _workY: number,
  _workW: number,
  _workH: number,
): { x: number; y: number } {
  return { x: Number.NaN, y: Number.NaN };
}