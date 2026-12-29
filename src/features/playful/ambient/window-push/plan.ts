/** Window push plan: the slide's screen limit and choosing a window, side and standing place. */
import type { ScreenRect } from "../../../../contract";
import {
  clampToWorkArea,
  floorPx,
  monitorAtLogical,
  type ScreenMonitor,
} from "../../../../io/window/geometry/screen-geometry";

/** Clip that plays the push; kick travels further than push. */
export type PushClip = "kick" | "push";

/** The side of the window she stands on and pushes from. */
export type PushSide = "left" | "right";

/** A window from the front-to-back OS list, with the fields the plan reads. */
export interface ListedWindow {
  x: number;
  y: number;
  width: number;
  height: number;
  /** YUI's own window label, or null for a foreign window. */
  ownLabel: string | null;
}

/** Contact height above her feet in metres, per clip. */
export interface ContactHeights {
  kick: number;
  push: number;
}

/** Read from the clips at their contact frame on the default VRM: push palms span 1.018–1.193 m, kick foot 0.908–1.013 m. */
export const CONTACT_HEIGHTS: ContactHeights = { kick: 0.96, push: 1.08 };

/** Slide distance before the screen limit cuts it: kick 420 pt, shove 300 pt. */
export const SLIDE_DISTANCE_PT: Readonly<Record<PushClip, number>> = { kick: 420, push: 300 };

/** Her feet stand 0.68 m from the window edge (the clips' x = -0.680 m contact plane). */
const CONTACT_PLANE_M = 0.68;

/** Strip just inside the window edge that must stay uncovered at the contact height. */
const EDGE_STRIP_PT = 24;

/** Least travel for the window to count as movable. */
const MIN_TRAVEL_PT = 40;

/** Window-origin x range she can walk to on her floor; a place outside it is taken only by appearing beside the window. */
export type WalkableSegment = { left: number; right: number };

/** Whether the window stays wholly on its monitor's work area; Settings does, Threads may leave half off. */
export function staysWholeOnScreen(ownLabel: string): boolean {
  return ownLabel === "settings" || ownLabel.startsWith("settings-");
}

/**
 * Where the window ends after sliding `distance` in `direction`: the whole frame stays inside
 * the work area of the monitor holding its centre, or else its centre stays inside the bounds
 * of a monitor at its centre height (a monitor beside it receives it, up to half off screen).
 */
export function slideEnd(args: {
  frame: Pick<ScreenRect, "x" | "y" | "width" | "height">;
  /** 1 slides right, -1 slides left. */
  direction: -1 | 1;
  distance: number;
  monitors: ScreenMonitor[];
  whole: boolean;
}): number {
  const { frame, direction, distance, monitors, whole } = args;
  const wanted = frame.x + direction * distance;
  const centreY = frame.y + frame.height / 2;
  if (whole) {
    const monitor = monitorAtLogical(monitors, frame.x + frame.width / 2, centreY);
    if (!monitor) return frame.x;
    const area = monitor.workArea;
    const clamped = clampToWorkArea(
      wanted,
      frame.y,
      frame.width,
      frame.height,
      area.x,
      area.y,
      area.width,
      area.height,
    ).x;
    return Math.min(Math.max(clamped, Math.min(frame.x, wanted)), Math.max(frame.x, wanted));
  }
  const centreX = wanted + frame.width / 2;
  if (monitorAtLogical(monitors, centreX, centreY)) return wanted;
  // Clamp the centre into the nearest monitor bounds at that height.
  let limit = wanted;
  let leastShift = Number.POSITIVE_INFINITY;
  for (const { bounds } of monitors) {
    if (centreY < bounds.y || centreY >= bounds.y + bounds.height) continue;
    const clamped = Math.min(Math.max(centreX, bounds.x), bounds.x + bounds.width);
    const shift = Math.abs(clamped - centreX);
    if (shift < leastShift) {
      leastShift = shift;
      limit = clamped - frame.width / 2;
    }
  }
  return limit;
}

/** Whether a window in front of `targetIndex` covers the strip inside the target's edge at `contactY`. */
function edgeCovered(
  windows: readonly ListedWindow[],
  targetIndex: number,
  side: PushSide,
  contactY: number,
): boolean {
  const target = windows[targetIndex];
  const inner = side === "left" ? target.x : target.x + target.width - EDGE_STRIP_PT;
  const outer = side === "left" ? target.x + EDGE_STRIP_PT : target.x + target.width;
  for (let i = 0; i < targetIndex; i++) {
    const front = windows[i];
    if (contactY < front.y || contactY > front.y + front.height) continue;
    if (front.x < outer && front.x + front.width > inner) return true;
  }
  return false;
}

/** The highest and lowest contact point on a window's edge. */
const stripTop = (win: ListedWindow): number => win.y + EDGE_STRIP_PT;
const stripBottom = (win: ListedWindow): number => win.y + win.height - EDGE_STRIP_PT;

/** Where she appears beside `win`: on the floor of its monitor, or higher when the window ends above her reach. */
function appearPlace(
  win: ListedWindow,
  feetX: number,
  contactAboveFeet: number,
  monitors: ScreenMonitor[],
): { contactY: number; feetY: number } | null {
  const monitor = monitorAtLogical(monitors, feetX, win.y + win.height / 2);
  if (!monitor) return null;
  const contactY = Math.min(floorPx(monitor) - contactAboveFeet, stripBottom(win));
  return contactY < stripTop(win) ? null : { contactY, feetY: contactY + contactAboveFeet };
}

/** Whether `box` sits wholly inside the work area of some monitor. */
function insideWorkArea(box: ScreenRect, monitors: readonly ScreenMonitor[]): boolean {
  return monitors.some(
    ({ workArea: area }) =>
      box.x >= area.x &&
      box.y >= area.y &&
      box.x + box.width <= area.x + area.width &&
      box.y + box.height <= area.y + area.height,
  );
}

export interface PlanPushResult<W extends ListedWindow> {
  window: W;
  side: PushSide;
  /** Origin of her window at the standing place, as walkTo and moveTo take it. */
  standX: number;
  standY: number;
  /** Window x where the slide ends. */
  endX: number;
  /** Whether she can walk to the place: on her floor inside a walkable segment; else she vanishes and appears there. */
  walk: boolean;
}

/**
 * The nearest place she can stand to reach a target window's visible edge at the contact
 * height, and where the slide takes that window: null when no target fits. A walkable place
 * wins over every place she would appear at; inside each group the nearest place wins.
 */
export function planPush<W extends ListedWindow>(args: {
  /** OS windows front to back. */
  windows: readonly W[];
  /** Own window labels allowed as targets. */
  targets: readonly string[];
  monitors: ScreenMonitor[];
  /** Her body box in screen points where she is now. */
  body: ScreenRect;
  /** Her feet in screen points where she is now. */
  feet: { x: number; y: number };
  /** Her window frame in screen points where she is now. */
  petFrame: ScreenRect;
  /** Window-origin x ranges she can walk to on her floor; with floorOnly false, a place outside them counts with walk false. */
  walkable: readonly WalkableSegment[];
  pxPerMetre: number;
  contactHeights: ContactHeights;
  /** Only a place on her floor inside a walkable segment counts; false also takes places she appears at. */
  floorOnly: boolean;
  clip: PushClip;
}): PlanPushResult<W> | null {
  const {
    windows,
    targets,
    monitors,
    body,
    feet,
    petFrame,
    walkable,
    pxPerMetre,
    contactHeights,
    floorOnly,
    clip,
  } = args;
  const offsetX = feet.x - petFrame.x;
  const offsetY = feet.y - petFrame.y;
  const contactAboveFeet = contactHeights[clip] * pxPerMetre;
  const distance = SLIDE_DISTANCE_PT[clip];
  let best: (PlanPushResult<W> & { away: number }) | null = null;

  for (let i = 0; i < windows.length; i++) {
    const win = windows[i];
    const label = win.ownLabel;
    if (label === null || !targets.includes(label)) continue;
    for (const side of ["left", "right"] as const) {
      const direction: -1 | 1 = side === "left" ? 1 : -1;
      const edgeX = side === "left" ? win.x : win.x + win.width;
      const standFeetX = edgeX - direction * CONTACT_PLANE_M * pxPerMetre;
      const standX = standFeetX - offsetX;
      const walkContactY = feet.y - contactAboveFeet;
      const walk =
        walkContactY >= stripTop(win) &&
        walkContactY <= stripBottom(win) &&
        walkable.some((s) => standX >= s.left && standX <= s.right);
      if (floorOnly && !walk) continue;
      const place = walk
        ? { contactY: walkContactY, feetY: feet.y }
        : appearPlace(win, standFeetX, contactAboveFeet, monitors);
      if (!place) continue;
      const standY = place.feetY - offsetY;
      if (edgeCovered(windows, i, side, place.contactY)) continue;
      const whole = staysWholeOnScreen(label);
      const endX = slideEnd({ frame: win, direction, distance, monitors, whole });
      if (direction * (endX - win.x) < MIN_TRAVEL_PT) continue;
      const atStand: ScreenRect = {
        x: body.x + standX - petFrame.x,
        y: body.y + standY - petFrame.y,
        width: body.width,
        height: body.height,
      };
      // A walkable segment already keeps her body box inside the work area.
      if (!walk && !insideWorkArea(atStand, monitors)) continue;
      const away = Math.hypot(standFeetX - feet.x, place.feetY - feet.y);
      if (best === null || (walk && !best.walk) || (walk === best.walk && away < best.away)) {
        best = { window: win, side, standX, standY, endX, walk, away };
      }
    }
  }
  if (best === null) return null;
  const { window, side, standX, standY, endX, walk } = best;
  return { window, side, standX, standY, endX, walk };
}
