/** Window push plan: the slide's screen limit and choosing a window, side and standing place. */
import type { ScreenRect, WindowPushAction } from "../../../../contract";
import { keepOnScreen } from "../../../../io/window/geometry/keep-on-screen";
import {
  clampToWorkArea,
  floorPx,
  floorSegments,
  monitorAtLogical,
  type ScreenMonitor,
} from "../../../../io/window/geometry/screen-geometry";
import { staysWholeOnScreen } from "./own-window";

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

/** Contact height above her feet in metres, per clip: push palms span 1.018–1.193 m, kick foot 0.908–1.013 m on the default VRM. */
const CONTACT_HEIGHTS: Readonly<Record<WindowPushAction, number>> = { kick: 0.96, push: 1.08 };

/** Slide distance before the screen limit cuts it: kick 420 pt, shove 300 pt. */
const SLIDE_DISTANCE_PT: Readonly<Record<WindowPushAction, number>> = { kick: 420, push: 300 };

/** Her feet stand 0.68 m from the window edge (the clips' x = -0.680 m contact plane). */
const CONTACT_PLANE_M = 0.68;

/** Strip just inside the window edge that must stay uncovered at the contact height. */
const EDGE_STRIP_PT = 24;

/** Share of her height a kick's foot may pass below a window's lower edge and still count as a hit. */
const KICK_MISS_FRAC = 0.15;

/** The walker writes `Math.round(x)`, so her window can sit half a point outside the segment she walked in. */
const WALK_ROUNDING_PT = 0.5;

/** Least travel for the window to count as movable. */
const MIN_TRAVEL_PT = 40;

/** Window-origin x range she can walk to on her floor; a place outside it is taken only by appearing beside the window. */
export type WalkableSegment = { left: number; right: number };

/** Where a slide of `distance` ends: moved at most that far towards its centre monitor's work area when `whole` (unmoved without one), else its centre kept on screen. */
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
  const pushed = keepOnScreen(
    monitors,
    { x: wanted, y: frame.y },
    { width: frame.width, height: frame.height },
  );
  return pushed ? pushed.x : wanted;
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

/** The top and bottom y of the contact range on a window's edge. */
const stripTop = (win: ListedWindow): number => win.y + EDGE_STRIP_PT;
const stripBottom = (win: ListedWindow): number => win.y + win.height - EDGE_STRIP_PT;

/** The lowest contact height that still hits `win`: a kick's foot may pass 15 % of her height below the lower edge; a push's palms stay inside its bottom strip. */
function contactBottom(win: ListedWindow, clip: WindowPushAction, bodyHeight: number): number {
  return clip === "kick" ? win.y + win.height + KICK_MISS_FRAC * bodyHeight : stripBottom(win);
}

/** Whether her body box sits inside `area`'s sides and top when she stands at `standFeetX` on `feetY`. */
function bodyFits(
  area: ScreenRect,
  standFeetX: number,
  feetY: number,
  body: ScreenRect,
  feet: { x: number; y: number },
): boolean {
  const boxX = body.x + standFeetX - feet.x;
  const boxY = body.y + feetY - feet.y;
  return boxX >= area.x && boxY >= area.y && boxX + body.width <= area.x + area.width;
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

/** The nearest place she can stand to reach a target window's visible edge, and where the slide takes it: a walkable place beats any place she appears at, then the nearest; null when no target fits. */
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
  /** Only a place on her floor inside a walkable segment counts; false also takes places she appears at. */
  floorOnly: boolean;
  clip: WindowPushAction;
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
    floorOnly,
    clip,
  } = args;
  const offsetX = feet.x - petFrame.x;
  const offsetY = feet.y - petFrame.y;
  const hang = petFrame.height - offsetY;
  const contactAboveFeet = CONTACT_HEIGHTS[clip] * pxPerMetre;
  const distance = SLIDE_DISTANCE_PT[clip];
  // The floor segment she stands in now; she only walks within it.
  const here = walkable.find(
    (s) => petFrame.x >= s.left - WALK_ROUNDING_PT && petFrame.x <= s.right + WALK_ROUNDING_PT,
  );
  let best: (PlanPushResult<W> & { away: number; clear: boolean }) | null = null;

  for (let i = 0; i < windows.length; i++) {
    const win = windows[i];
    const label = win.ownLabel;
    if (label === null || !targets.includes(label)) continue;
    for (const side of ["left", "right"] as const) {
      const direction: -1 | 1 = side === "left" ? 1 : -1;
      const edgeX = side === "left" ? win.x : win.x + win.width;
      const standFeetX = edgeX - direction * CONTACT_PLANE_M * pxPerMetre;
      const standX = standFeetX - offsetX;
      const bottom = contactBottom(win, clip, body.height);
      // A walk is measured from the floor she stands on.
      const walkContactY = feet.y - contactAboveFeet;
      const walk =
        here !== undefined &&
        standX >= here.left &&
        standX <= here.right &&
        walkContactY >= stripTop(win) &&
        walkContactY <= bottom;
      let feetY: number;
      let contactY: number;
      let clear = true;
      if (walk) {
        feetY = feet.y;
        contactY = walkContactY;
      } else {
        if (floorOnly) continue;
        // Otherwise she appears on the floor of the monitor at the window.
        const monitor = monitorAtLogical(monitors, standFeetX, win.y + win.height / 2);
        if (!monitor) continue;
        feetY = floorPx(monitor);
        contactY = feetY - contactAboveFeet;
        if (contactY < stripTop(win) || contactY > bottom) continue;
        // The walker's floor segments already keep a walked body box in the work area.
        if (!bodyFits(monitor.workArea, standFeetX, feetY, body, feet)) continue;
        const segments = floorSegments(
          monitors,
          monitor,
          { left: body.x - petFrame.x, width: body.width },
          petFrame.width,
          hang,
        );
        clear = segments.some((s) => standX >= s.left && standX <= s.right);
      }
      const standY = feetY - offsetY;
      // A foot or palm below the window's own bottom strip reads against that strip, not the air below it.
      const edgeY = Math.min(contactY, stripBottom(win));
      if (edgeCovered(windows, i, side, edgeY)) continue;
      const whole = staysWholeOnScreen(label);
      const endX = slideEnd({ frame: win, direction, distance, monitors, whole });
      if (direction * (endX - win.x) < MIN_TRAVEL_PT) continue;
      const away = Math.hypot(standFeetX - feet.x, feetY - feet.y);
      if (
        best === null ||
        (walk && !best.walk) ||
        (walk === best.walk && clear && !best.clear) ||
        (walk === best.walk && clear === best.clear && away < best.away)
      ) {
        best = { window: win, side, standX, standY, endX, walk, away, clear };
      }
    }
  }
  if (best === null) return null;
  const { window, side, standX, standY, endX, walk } = best;
  return { window, side, standX, standY, endX, walk };
}
