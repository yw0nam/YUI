/** The one adapter from Tauri's physical window, monitor and cursor geometry to screen points. */
// concept-owner: screen-points

import { invoke } from "@tauri-apps/api/core";
import { LogicalPosition, LogicalSize, PhysicalPosition, PhysicalSize } from "@tauri-apps/api/dpi";
import {
  availableMonitors,
  cursorPosition,
  getCurrentWindow,
  type Monitor,
  primaryMonitor,
  type Window,
} from "@tauri-apps/api/window";
import type { ScreenPoint, ScreenRect } from "../../../contract";
import { isMacOS, isWindows } from "../../../tauri-env";
import type { ScreenMonitor, ScreenWindow } from "./screen-geometry";

type Point = { x: number; y: number };

/** A real Tauri window in screen points. */
export interface TauriScreenWindow extends ScreenWindow {
  /** The webview's content area. */
  contentFrame(): Promise<ScreenRect>;
  /** Sets the outer size and keeps the origin. */
  resize(width: number, height: number): Promise<void>;
  /** Calls back with the new top-left after each move. */
  onMoved(cb: (origin: Point) => void): Promise<() => void>;
  /** This window's backing scale, for a peer that frames itself in this window's physical px (the Windows dock). */
  backingScale(): Promise<number>;
}

/** A non-positive scale counts as 1, the only factor a divide can use. */
function usableScale(scale: number): number {
  return scale > 0 ? scale : 1;
}

/** The outer frame in points: position, size and scale read together. */
async function outerFrame(win: Window): Promise<ScreenRect> {
  const [pos, size, sf] = await Promise.all([
    win.outerPosition(),
    win.outerSize(),
    win.scaleFactor(),
  ]);
  const scale = usableScale(sf);
  return {
    x: pos.x / scale,
    y: pos.y / scale,
    width: size.width / scale,
    height: size.height / scale,
  };
}

/** The webview's content area in points. */
async function innerFrame(win: Window): Promise<ScreenRect> {
  const [pos, size, sf] = await Promise.all([
    win.innerPosition(),
    win.innerSize(),
    win.scaleFactor(),
  ]);
  const scale = usableScale(sf);
  return {
    x: pos.x / scale,
    y: pos.y / scale,
    width: size.width / scale,
    height: size.height / scale,
  };
}

/** A Tauri monitor in screen points, each value divided by that monitor's own scale. */
function screenMonitorOf(monitor: Monitor): ScreenMonitor {
  const scale = monitor.scaleFactor;
  return {
    bounds: {
      x: monitor.position.x / scale,
      y: monitor.position.y / scale,
      width: monitor.size.width / scale,
      height: monitor.size.height / scale,
    },
    workArea: {
      x: monitor.workArea.position.x / scale,
      y: monitor.workArea.position.y / scale,
      width: monitor.workArea.size.width / scale,
      height: monitor.workArea.size.height / scale,
    },
    scaleFactor: monitor.scaleFactor,
  };
}

/** This window, or the window `win` when given. */
export function screenWindow(win: Window = getCurrentWindow()): TauriScreenWindow {
  return {
    frame: () => outerFrame(win),
    moveTo: (x, y) => win.setPosition(new LogicalPosition(x, y)),
    setFrame: (rect) => {
      if (win.label === getCurrentWindow().label) {
        return invoke("set_frame_logical", {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        }) as Promise<void>;
      }
      return win
        .setSize(new LogicalSize(rect.width, rect.height))
        .then(() => win.setPosition(new LogicalPosition(rect.x, rect.y)));
    },
    contentFrame: () => innerFrame(win),
    resize: (width, height) => win.setSize(new LogicalSize(width, height)),
    onMoved: (cb) =>
      win.onMoved(() => {
        outerFrame(win).then(
          (f) => cb({ x: f.x, y: f.y }),
          () => {},
        );
      }),
    backingScale: () => win.scaleFactor(),
  };
}

export function listScreenMonitors(): Promise<ScreenMonitor[]> {
  return availableMonitors().then((monitors) => monitors.map(screenMonitorOf));
}

/** A point in this window's client CSS px, converted to screen points over the window's content origin. */
export async function clientToScreen(point: ScreenPoint): Promise<ScreenPoint> {
  const content = await screenWindow().contentFrame();
  return { x: content.x + point.x, y: content.y + point.y };
}

export function primaryScreenMonitor(): Promise<ScreenMonitor | null> {
  return primaryMonitor().then((monitor) => (monitor ? screenMonitorOf(monitor) : null));
}

/** The cursor. `point(true)` reads the scale it divides by again; `point(false)` reuses the last one. */
export function screenCursor(win: Window = getCurrentWindow()): {
  point(fresh: boolean): Promise<Point>;
} {
  let scale: number | null = null;
  async function readScale(): Promise<number> {
    if (isMacOS()) {
      const primary = await primaryScreenMonitor();
      if (primary) return primary.scaleFactor;
    }
    return win.scaleFactor();
  }
  return {
    async point(fresh) {
      if (scale === null || fresh) scale = usableScale(await readScale());
      const point = await cursorPosition();
      return { x: point.x / scale, y: point.y / scale };
    },
  };
}

/** A screen point as `capture_screen_at` reads it, given the scale of the monitor that holds it. */
export function toCapturePoint(point: Point, scale: number): Point {
  if (isWindows()) return { x: point.x * scale, y: point.y * scale };
  return point;
}

/** Windows: sets this window's frame to `rect` times `scale` in physical px; resolves false when it is already there. */
export async function placeFrameAtScale(rect: ScreenRect, scale: number): Promise<boolean> {
  const to = {
    x: Math.round(rect.x * scale),
    y: Math.round(rect.y * scale),
    width: Math.round(rect.width * scale),
    height: Math.round(rect.height * scale),
  };
  const win = getCurrentWindow();
  const [pos, size] = await Promise.all([win.outerPosition(), win.outerSize()]);
  if (pos.x === to.x && pos.y === to.y && size.width === to.width && size.height === to.height) {
    return false;
  }
  await win.setSize(new PhysicalSize(to.width, to.height));
  await win.setPosition(new PhysicalPosition(to.x, to.y));
  return true;
}
