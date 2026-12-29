/** Choosing the window to push and where she stands: reads the windows, drops a fullscreen or focused one and calls planPush. */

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
import { pushWindowOf } from "./own-window";
import { type PlanPushResult, planPush, type WalkableSegment } from "./plan";

/** The native check's verdict for a foreign window. */
export type ForeignWindowCheck = "movable" | "in_use" | "fixed";

/** One target window: its real outer frame, whether the user is using it, and how it moves. */
export interface PushTargetWindow extends Pick<ScreenWindow, "frame"> {
  /** Moves the window; true when written, false when the move was skipped (busy). */
  moveTo(x: number, y: number): Promise<boolean>;
  /** Why the window may not move, or null when it may: "focused" (idle only), "fullscreen", or a foreign check's reason. */
  blockedReason(idle: boolean): Promise<string | null>;
}

/** The window, side, standing place and slide end a push was planned for. */
export type Plan = PlanPushResult<WindowRect>;

/** A chosen target's identity: an own Tauri label, or a foreign pid with its window number. */
export type PushTargetId =
  | { kind: "own"; label: string }
  | { kind: "foreign"; pid: number; windowNumber: number };

/** A plan, the target window handle it was checked against, and how the fact names it. */
export interface TargetPlan {
  plan: Plan;
  target: PushTargetWindow;
  /** The one chosen target, for the look after the walk. */
  id: PushTargetId;
  /** The log name: the own label, or "other_app" for a foreign window. */
  label: string;
  /** The body-fact window name: an own window name or the foreign app's owner name; null outside. */
  fact: string | null;
}

/** Foreign windows when the other-apps switch and excluded list allow one; absent for a bound character. */
export interface ForeignTargets {
  /** Whether the switch is on and the app is not excluded, read at each look. */
  allowed(app: string): boolean;
  /** The native check for one chosen foreign window. */
  check(pid: number, windowNumber: number): Promise<ForeignWindowCheck>;
  /** The target port for one foreign window. */
  window(pid: number, windowNumber: number, app: string): PushTargetWindow;
}

interface FindTargetDeps {
  /** The OS window list front to back, YUI's own windows named. */
  listWindows(): Promise<readonly WindowRect[]>;
  /** A target window by its Tauri label, or null when it is gone. */
  windowByLabel(label: string): Promise<PushTargetWindow | null>;
  /** Foreign windows when the other-apps port exists. */
  foreign?: ForeignTargets;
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
  /** The one target the look keeps to: a Settings label or the window chosen before the walk. */
  only?: PushTargetId;
  /** Whether the permission allows a foreign target this run. */
  foreignAllowed: boolean;
}

/** Most foreign windows one look checks and leaves out before giving up. */
const MAX_FOREIGN_CHECKS = 5;

const foreignKey = (win: WindowRect): string => `${win.pid}:${win.windowNumber}`;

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
  const wanted =
    args.only?.kind === "own"
      ? [args.only.label]
      : args.only?.kind === "foreign"
        ? []
        : deps.targets;
  const allowedOwn = new Set<string>();
  const handles = new Map<string, PushTargetWindow>();
  for (const label of wanted) {
    if (!windows.some((w) => w.ownLabel === label)) continue;
    const win = await deps.windowByLabel(label);
    if (!win) continue;
    if ((await win.blockedReason(args.idle)) !== null) continue;
    allowedOwn.add(label);
    handles.set(label, win);
  }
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
  const appOf = (win: WindowRect): string | null => {
    const app = win.ownerName?.trim();
    return app ? app : null;
  };
  const foreignOk = (win: WindowRect): boolean => {
    if (!deps.foreign || !args.foreignAllowed || win.ownLabel !== null) return false;
    const app = appOf(win);
    return app !== null && deps.foreign.allowed(app);
  };
  const rejected = new Set<string>();
  for (let check = 0; check < MAX_FOREIGN_CHECKS; check++) {
    const plan = planPush({
      windows,
      canPush: (win) => {
        if (rejected.has(foreignKey(win))) return false;
        if (args.only) {
          if (args.only.kind === "own") {
            return win.ownLabel === args.only.label && allowedOwn.has(args.only.label);
          }
          return (
            win.ownLabel === null &&
            win.pid === args.only.pid &&
            win.windowNumber === args.only.windowNumber &&
            foreignOk(win)
          );
        }
        if (win.ownLabel !== null) return allowedOwn.has(win.ownLabel);
        return foreignOk(win);
      },
      monitors,
      body: footprint.box,
      feet: footprint.feet,
      petFrame,
      walkable,
      pxPerMetre,
      floorOnly: args.idle,
      clip: args.clip,
    });
    if (!plan) return null;
    const win = plan.window;
    if (win.ownLabel !== null) {
      const target = handles.get(win.ownLabel);
      if (!target) return null;
      return {
        plan,
        target,
        id: { kind: "own", label: win.ownLabel },
        label: win.ownLabel,
        fact: pushWindowOf(win.ownLabel),
      };
    }
    const app = appOf(win);
    if (!deps.foreign || app === null) return null;
    if ((await deps.foreign.check(win.pid, win.windowNumber)) === "movable") {
      return {
        plan,
        target: deps.foreign.window(win.pid, win.windowNumber, app),
        id: { kind: "foreign", pid: win.pid, windowNumber: win.windowNumber },
        label: "other_app",
        fact: app,
      };
    }
    rejected.add(foreignKey(win));
  }
  return null;
}
