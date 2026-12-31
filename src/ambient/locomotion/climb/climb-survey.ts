/** Reads the window, monitor and footprint state a climb is planned from. */

import type { WalkConfig } from "../../../config/validators/avatar/types";
import type { WindowRect } from "../../../contract";
import type { ReadFootprint } from "../../../io/window/geometry/footprint";
import {
  floorPx,
  monitorUnderFeet,
  type ScreenMonitor,
  type ScreenWindow,
} from "../../../io/window/geometry/screen-geometry";
import type { Renderer } from "../../../renderer";
import type { Box } from "./climb-geometry";

interface ClimbSurveyDeps {
  renderer: Pick<Renderer, "getPxPerMetre">;
  getWindow(): Pick<ScreenWindow, "frame" | "moveTo">;
  getWalkConfig(): WalkConfig;
  listMonitors(): Promise<ScreenMonitor[]>;
  listWindows(): Promise<WindowRect[]>;
  footprint: ReadFootprint;
}

export interface ClimbSurvey {
  win: Pick<ScreenWindow, "frame" | "moveTo">;
  floor: number;
  workTop: number;
  feetX: number;
  feetY: number;
  /** Feet offset inside the pet window (points) — inverts a wall edge into a window origin. */
  anchorX: number;
  anchorY: number;
  charHpx: number;
  /** How wide she stands on screen — the room a monitor-wall landing has to offer. */
  charWpx: number;
  pxPerMetre: number;
  /** The monitor the pet window sits on — what the pickers measure walls against. */
  bounds: Box;
  /** The same monitor, raw — what a monitor-wall pick measures against its neighbours. */
  monitor: ScreenMonitor;
  /** Every monitor — what a monitor-wall pick searches for the one above. */
  monitors: ScreenMonitor[];
  windows: WindowRect[];
}

/** Everything both sequences read at plan time, or null when the world is not ready. */
export async function readClimbSurvey(
  deps: ClimbSurveyDeps,
  alive: () => boolean,
): Promise<ClimbSurvey | null> {
  const pxPerMetre = deps.renderer.getPxPerMetre();
  const win = deps.getWindow();
  const walkCfg = deps.getWalkConfig();
  const [frame, monitors, windows, footprint] = await Promise.all([
    win.frame(),
    deps.listMonitors(),
    deps.listWindows(),
    deps.footprint(),
  ]);
  if (!alive()) return null;
  if (!footprint || pxPerMetre === null || !(pxPerMetre > 0)) return null;
  const feetX = footprint.feet.x;
  const feetY = footprint.feet.y;
  // The monitor under her feet, because a window straddling a screen edge is off every monitor.
  const monitor = monitorUnderFeet(monitors, footprint.feet, walkCfg.floor_tolerance_px);
  if (!monitor) return null;
  return {
    win,
    floor: floorPx(monitor),
    workTop: monitor.workArea.y,
    feetX,
    feetY,
    anchorX: feetX - frame.x,
    anchorY: feetY - frame.y,
    charHpx: footprint.box.height,
    charWpx: footprint.box.width,
    pxPerMetre,
    bounds: monitor.bounds,
    monitor,
    monitors,
    windows,
  };
}
