/** Window push plan: the slide's screen limit and choosing a window, side and standing place. */
import type { ScreenRect } from "../../../../contract";
import type { ScreenMonitor } from "../../../../io/window/geometry/screen-geometry";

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

/** Window-origin x range she can walk to on her floor. */
export type WalkableSegment = { left: number; right: number };

export const CONTACT_HEIGHTS: ContactHeights = { kick: 0, push: 0 };

export function slideEnd(_args: {
  frame: Pick<ScreenRect, "x" | "y" | "width" | "height">;
  direction: -1 | 1;
  distance: number;
  monitors: ScreenMonitor[];
  whole: boolean;
}): number {
  return Number.NaN;
}

export function planPush<W extends ListedWindow>(_args: {
  windows: readonly W[];
  targets: readonly string[];
  monitors: ScreenMonitor[];
  body: ScreenRect;
  feet: { x: number; y: number };
  petFrame: ScreenRect;
  walkable: readonly WalkableSegment[];
  pxPerMetre: number;
  contactHeights: ContactHeights;
  floorOnly: boolean;
  clip: PushClip;
}): { window: W; side: PushSide; standX: number; standY: number; endX: number } | null {
  return undefined as never;
}
