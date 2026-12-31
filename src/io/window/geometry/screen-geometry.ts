/**
 * screen-geometry — the monitor and floor math every window mover shares.
 *
 * The ambient stroll, the drag-release fall and the agent's `move_to` all place the
 * same OS window against the same floor line, so the containment test and the
 * work-area bottom live here once.
 *
 * The floor is the work-area bottom of the monitor holding the window origin, and the
 * character stands on it with her *feet* — the anchor the renderer projects, not the
 * window box, which hangs below the floor by the framing margin.
 *
 * Every position and size here is in screen points: global logical points, top-left
 * origin, y down.
 */

import type { AvatarPosition, ScreenPoint, ScreenRect } from "../../../contract";
import { createLogger } from "../../../logger";
import type { Footprint, ReadFootprint } from "./footprint";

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
export function overlaps(a: ScreenRect, b: ScreenRect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/** The monitor whose bounds contain the point, or null. */
export function monitorAtLogical(
  monitors: ScreenMonitor[],
  x: number,
  y: number,
): ScreenMonitor | null {
  return (
    monitors.find(
      (m) =>
        x >= m.bounds.x &&
        x < m.bounds.x + m.bounds.width &&
        y >= m.bounds.y &&
        y < m.bounds.y + m.bounds.height,
    ) ?? null
  );
}

/** How far apart two floor lines may read and still count as the same one, float rounding included. */
export const FLOOR_LINE_TOLERANCE_PX = 1;

/** The floor line — the monitor's work-area bottom in screen points. */
export function floorPx(monitor: ScreenMonitor): number {
  return monitor.workArea.y + monitor.workArea.height;
}

/** The first monitor whose work area spans her feet's x and whose floor `accepts` her feet's offset below it, a dockless floor included. */
export function monitorWithFloorAt(
  monitors: ScreenMonitor[],
  feet: ScreenPoint,
  accepts: (belowFloor: number) => boolean,
): ScreenMonitor | null {
  return (
    monitors.find((m) => {
      const wa = m.workArea;
      return feet.x >= wa.x && feet.x < wa.x + wa.width && accepts(feet.y - floorPx(m));
    }) ?? null
  );
}

/** The monitor under her feet: a floor within `tolerancePx` first, else its bounds. */
export function monitorUnderFeet(
  monitors: ScreenMonitor[],
  feet: ScreenPoint,
  tolerancePx: number,
): ScreenMonitor | null {
  return (
    monitorWithFloorAt(monitors, feet, (below) => Math.abs(below) <= tolerancePx) ??
    monitorAtLogical(monitors, feet.x, feet.y)
  );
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
export function descentEdges(monitors: ScreenMonitor[], monitor: ScreenMonitor): DescentEdge[] {
  const topY = floorPx(monitor);
  const left = monitor.workArea.x;
  const right = left + monitor.workArea.width;
  const edges: DescentEdge[] = [];

  for (const lower of monitors) {
    if (lower === monitor) continue;
    const lowerTop = lower.bounds.y;
    if (Math.abs(lowerTop - topY) > FLOOR_LINE_TOLERANCE_PX) continue;
    const lowerLeft = lower.bounds.x;
    const lowerRight = lower.bounds.x + lower.bounds.width;
    const bottomY = floorPx(lower);
    if (lowerLeft > left && lowerLeft < right) {
      edges.push({ side: "right", edgeX: lowerLeft, topY, bottomY });
    }
    if (lowerRight > left && lowerRight < right) {
      edges.push({ side: "left", edgeX: lowerRight, topY, bottomY });
    }
  }

  return edges;
}

/** The descent edge at either end of `segment`, preferring the end nearest `x`; a scale-seam end meets it by the window edge. */
export function edgeAtSegmentEnd(
  edges: DescentEdge[],
  segment: { left: number; right: number },
  body: { left: number; width: number },
  windowWidth: number,
  x: number,
): DescentEdge | null {
  let nearest: { edge: DescentEdge; distance: number } | null = null;
  for (const edge of edges) {
    const end = edge.side === "right" ? segment.right : segment.left;
    const bodyEdge =
      edge.side === "right" ? segment.right + body.left + body.width : segment.left + body.left;
    const windowEdge = edge.side === "right" ? segment.right + windowWidth : segment.left;
    if (
      Math.abs(bodyEdge - edge.edgeX) > FLOOR_LINE_TOLERANCE_PX &&
      Math.abs(windowEdge - edge.edgeX) > FLOOR_LINE_TOLERANCE_PX
    )
      continue;
    const distance = Math.abs(x - end);
    if (!nearest || distance < nearest.distance) nearest = { edge, distance };
  }
  return nearest?.edge ?? null;
}

/** Window-origin x ranges her body box may use on `monitor`'s floor, minus the stretches a window of `windowWidth` hangs over another monitor. */
export function floorSegments(
  monitors: ScreenMonitor[],
  monitor: ScreenMonitor,
  body: { left: number; width: number },
  windowWidth: number,
  hangPx: number,
): Array<{ left: number; right: number }> {
  const floor = floorPx(monitor);
  const start = monitor.workArea;
  let left = start.x;
  let right = start.x + start.width;
  const absorbed = new Set([monitor]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const candidate of monitors) {
      if (absorbed.has(candidate)) continue;
      if (candidate.scaleFactor !== monitor.scaleFactor) continue;
      if (Math.abs(floorPx(candidate) - floor) > FLOOR_LINE_TOLERANCE_PX) continue;
      const wa = candidate.workArea;
      const candLeft = wa.x;
      const candRight = wa.x + wa.width;
      if (candRight < left - 1 || candLeft > right + 1) continue;
      left = Math.min(left, candLeft);
      right = Math.max(right, candRight);
      absorbed.add(candidate);
      grew = true;
    }
  }
  let segments = [{ left: left - body.left, right: right - body.left - body.width }];
  for (const other of monitors) {
    if (absorbed.has(other)) continue;
    // The flash this guards against is a backing-scale mismatch, not overlap on its own —
    // a same-scale monitor stacked below redraws cleanly and never needs the cut.
    if (other.scaleFactor === monitor.scaleFactor) continue;
    const top = other.bounds.y;
    const bottom = top + other.bounds.height;
    if (bottom <= floor || top >= floor + hangPx) continue;
    const cutLeft = other.bounds.x - windowWidth;
    const cutRight = other.bounds.x + other.bounds.width;
    segments = segments.flatMap((seg) => cutSegment(seg, cutLeft, cutRight));
  }
  return segments.filter((seg) => seg.left <= seg.right);
}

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

/** `seg` with the window-origin stretch [cutLeft, cutRight) removed. */
function cutSegment(
  seg: { left: number; right: number },
  cutLeft: number,
  cutRight: number,
): Array<{ left: number; right: number }> {
  if (cutRight <= seg.left || cutLeft >= seg.right) return [seg];
  const pieces: Array<{ left: number; right: number }> = [];
  if (cutLeft > seg.left) pieces.push({ left: seg.left, right: cutLeft });
  if (cutRight < seg.right) pieces.push({ left: cutRight, right: seg.right });
  return pieces;
}

/**
 * Clamp logical position `(x, y)` so that a window of size `(w × h)` stays
 * within the monitor's logical work area `(workX, workY, workW, workH)`.
 * All arguments in screen points. Returns the clamped `{ x, y }`.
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

/** Keeps `frame`'s x, y and width, fits `height` inside the work area less `inset`, and clamps it into that area. */
export function clampFrameInPlace({
  frame,
  height,
  workArea,
  inset,
}: {
  frame: ScreenRect;
  height: number;
  workArea: ScreenRect | null;
  inset: number;
}): ScreenRect {
  if (!workArea) return { ...frame, height };
  const bounds = {
    x: workArea.x + inset,
    y: workArea.y + inset,
    width: Math.max(0, workArea.width - 2 * inset),
    height: Math.max(0, workArea.height - 2 * inset),
  };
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

const log = createLogger("screen-geometry");

/** Index of the monitor whose bounds contain the point, or null. */
function monitorIndexAt(monitors: ScreenMonitor[], x: number, y: number): number | null {
  const monitor = monitorAtLogical(monitors, x, y);
  return monitor === null ? null : monitors.indexOf(monitor);
}

/** Index of the monitor under her feet, else of the one holding the window's origin, or null. */
export function monitorIndexOf(
  monitors: ScreenMonitor[],
  frame: { x: number; y: number },
  footprint: Footprint | null,
  tolerancePx: number,
): number | null {
  const byFeet = footprint ? monitorUnderFeet(monitors, footprint.feet, tolerancePx) : null;
  return byFeet ? monitors.indexOf(byFeet) : monitorIndexAt(monitors, frame.x, frame.y);
}

/** The pet window's screen-point origin and monitor, or null when the window or footprint cannot be read. */
export async function readAvatarPosition(deps: {
  getWindow: () => Pick<ScreenWindow, "frame">;
  footprint: ReadFootprint;
  listMonitors: () => Promise<ScreenMonitor[]>;
  floorTolerancePx: () => number;
}): Promise<AvatarPosition | null> {
  try {
    const [frame, footprint] = await Promise.all([deps.getWindow().frame(), deps.footprint()]);
    const monitors = await deps.listMonitors().catch((): ScreenMonitor[] => []);
    return {
      x: frame.x,
      y: frame.y,
      monitor: monitorIndexOf(monitors, frame, footprint, deps.floorTolerancePx()),
    };
  } catch (err) {
    log.debug("position_unavailable", { degrade: true, error: String(err) });
    return null;
  }
}
