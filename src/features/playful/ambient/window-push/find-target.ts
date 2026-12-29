/** Choosing the window to push and where she stands: reads the windows, drops a fullscreen one (and, at idle, one the user is using) and calls planPush. */

import { usableFloorSegments } from "../../../../ambient/locomotion/walk/walker";
import type { WalkConfig } from "../../../../config/validators/avatar/types";
import type { WindowPushAction, WindowRect } from "../../../../contract";
import type { ReadFootprint } from "../../../../io/window/geometry/footprint";
import {
  floorPx,
  monitorUnderFeet,
  type ScreenMonitor,
  type ScreenWindow,
} from "../../../../io/window/geometry/screen-geometry";
import { type PlanPushResult, type PushSide, planPush, type WalkableSegment } from "./plan";

/** One target window: its real outer frame and whether the user is using it. */
export interface PushTargetWindow extends Pick<ScreenWindow, "frame" | "moveTo"> {
  isFocused(): Promise<boolean>;
  isFullscreen(): Promise<boolean>;
}

/** The window, side, standing place and slide end a push was planned for. */
export type Plan = PlanPushResult<WindowRect>;

/** A plan, the target window handle it was checked against, and that window's own label. */
interface TargetPlan {
  plan: Plan;
  target: PushTargetWindow;
  label: string;
}

interface FindTargetDeps {
  /** The OS window list front to back, YUI's own windows named. */
  listWindows(): Promise<readonly WindowRect[]>;
  /** A target window by its Tauri label, or null when it is gone. */
  windowByLabel(label: string): Promise<PushTargetWindow | null>;
  /** Her window and the monitors. */
  frame: {
    frameWindow(): ScreenWindow;
    listMonitors(): Promise<ScreenMonitor[]>;
  };
  /** Her feet and body box in screen points. */
  footprint: ReadFootprint;
  /** Her walk tuning: the floor tolerance and the least walkable segment. */
  walk(): WalkConfig;
  /** The own labels this window may push (main: settings, threads; bound: settings-<id>). */
  targets: readonly string[];
  /** Screen pixels spanning one metre on screen. */
  pxPerMetre(): number | null;
}

interface FindTargetArgs {
  clip: WindowPushAction;
  /** Idle pushes skip a window the user is using and only take a place on her floor. */
  idle: boolean;
  /** The one own label a Settings kick names; absent for an idle push. */
  onlyLabel?: string;
  /** The side to stand on; both when absent. */
  side?: PushSide;
}

/** The nearest standable place beside an allowed target window, or null when none fits. */
export async function findTarget(
  deps: FindTargetDeps,
  args: FindTargetArgs,
): Promise<TargetPlan | null> {
  const [windows, monitors, footprint, petFrame] = await Promise.all([
    deps.listWindows(),
    deps.frame.listMonitors(),
    deps.footprint(),
    deps.frame.frameWindow().frame(),
  ]);
  const pxPerMetre = deps.pxPerMetre();
  if (!footprint || pxPerMetre === null || !(pxPerMetre > 0)) return null;
  const wanted = args.onlyLabel !== undefined ? [args.onlyLabel] : deps.targets;
  const allowed: string[] = [];
  const handles = new Map<string, PushTargetWindow>();
  for (const label of wanted) {
    if (!windows.some((w) => w.ownLabel === label)) continue;
    const win = await deps.windowByLabel(label);
    if (!win) continue;
    if (await win.isFullscreen()) continue;
    if (args.idle && (await win.isFocused())) continue;
    allowed.push(label);
    handles.set(label, win);
  }
  if (allowed.length === 0) return null;
  const cfg = deps.walk();
  const monitor = monitorUnderFeet(monitors, footprint.feet, cfg.floor_tolerance_px);
  const walkable: WalkableSegment[] =
    monitor && Math.abs(footprint.feet.y - floorPx(monitor)) <= cfg.floor_tolerance_px
      ? usableFloorSegments(
          monitors,
          monitor,
          { left: footprint.box.x - petFrame.x, width: footprint.box.width },
          petFrame.width,
          petFrame.y + petFrame.height - footprint.feet.y,
          cfg,
        )
      : [];
  const plan = planPush({
    windows,
    targets: allowed,
    monitors,
    body: footprint.box,
    feet: footprint.feet,
    petFrame,
    walkable,
    pxPerMetre,
    floorOnly: args.idle,
    clip: args.clip,
    side: args.side,
  });
  if (!plan) return null;
  const label = plan.window.ownLabel;
  const target = label === null ? undefined : handles.get(label);
  return target && label !== null ? { plan, target, label } : null;
}
