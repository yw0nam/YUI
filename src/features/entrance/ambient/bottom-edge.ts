/**
 * bottom-edge — the launch entrance staged from her window's bottom edge: a wide canvas anchored
 * to the monitor floor, a zoomed head-on view of her feet at the bottom seam, then her landing
 * frame on the floor where the pop plays.
 */

import type { EntranceConfig } from "../../../config/validators/avatar/types";
import type { ScreenRect } from "../../../contract";
import type { ScreenMonitor, ScreenWindow } from "../../../io/window/geometry/screen-geometry";
import type { Renderer } from "../../../renderer";
import type { EntranceVariant } from "./entrance";

export const ENTRANCE_PEEK_ID = "entrance_peek";
export const ENTRANCE_POP_ID = "entrance_pop";

/** How a launch entrance stages the bottom edge on her window. */
export interface BottomEdgeDeps {
  screenWindow: () => Pick<ScreenWindow, "frame" | "setFrame">;
  renderer: Pick<
    Renderer,
    | "preloadMotion"
    | "playMotion"
    | "releaseKeptMotion"
    | "onTick"
    | "onMotionChange"
    | "setFloorClipY"
    | "setViewWindow"
    | "setStageFraming"
    | "getFrameFit"
    | "getCurrentMotionTime"
    | "getMotionDuration"
  >;
  getConfig: () => EntranceConfig;
  /** Settles once her page is `width` × `height` and the renderer has refit to it. */
  refitTo: (width: number, height: number) => Promise<void>;
  /** Shows her canvas again after the clipped staging hid it. */
  revealStage: () => void;
}

export function computeBottomEdgeStaging(_args: {
  normal: ScreenRect;
  monitor: ScreenMonitor;
  config: EntranceConfig;
  peekFeetShare: number;
  normalFeetShare: number;
}): {
  wideFrame: ScreenRect;
  viewWindow: { x: number; y: number; width: number; height: number };
  landingFrame: ScreenRect;
} {
  return {
    wideFrame: { x: 0, y: 0, width: 0, height: 0 },
    viewWindow: { x: 0, y: 0, width: 0, height: 0 },
    landingFrame: { x: 0, y: 0, width: 0, height: 0 },
  };
}

export function createBottomEdgeEntrance(_deps: BottomEdgeDeps): EntranceVariant {
  return {
    async play() {},
  };
}
