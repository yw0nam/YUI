/**
 * tauri-frame-window — the one adapter from Tauri's physical window, monitor and cursor geometry to screen points.
 */

import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow, type Window } from "@tauri-apps/api/window";
import { isTauri } from "../../../tauri-env";
import type { ScreenRect } from "../../../contract";
import type { ScreenMonitor, ScreenWindow } from "./screen-geometry";
import type { FrameWindow } from "./travel-frame";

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

/** This window, or the window `win` when given. */
export function screenWindow(win: Window = getCurrentWindow()): TauriScreenWindow {
  void win;
  return {
    frame: async () => undefined as unknown as ScreenRect,
    moveTo: async () => {},
    setFrame: async () => {},
    contentFrame: async () => undefined as unknown as ScreenRect,
    resize: async () => {},
    onMoved: async () => undefined as unknown as () => void,
    backingScale: async () => undefined as unknown as number,
  };
}

export async function listScreenMonitors(): Promise<ScreenMonitor[]> {
  return [];
}

export async function primaryScreenMonitor(): Promise<ScreenMonitor | null> {
  return null;
}

/** The cursor. `point(true)` reads the scale it divides by again; `point(false)` reuses the last one. */
export function screenCursor(win: Window = getCurrentWindow()): {
  point(fresh: boolean): Promise<Point>;
} {
  void win;
  return { point: async (_fresh: boolean) => undefined as unknown as Point };
}

/** A screen point as `capture_screen_at` reads it, given the scale of the monitor that holds it. */
export function toCapturePoint(point: Point, scale: number): Point {
  void point;
  void scale;
  return undefined as unknown as Point;
}

/** Windows: sets this window's frame to `rect` times `scale` in physical px; resolves false when it is already there. */
export async function placeFrameAtScale(rect: ScreenRect, scale: number): Promise<boolean> {
  void rect;
  void scale;
  return undefined as unknown as boolean;
}

/** The real window's frame seam; null outside Tauri (Vite dev), where no window moves. */
export async function tauriFrameWindow(): Promise<FrameWindow | null> {
  if (!isTauri()) return null;
  const { LogicalPosition } = await import("@tauri-apps/api/dpi");
  const win = getCurrentWindow();
  return {
    outerPosition: () => win.outerPosition(),
    outerSize: () => win.outerSize(),
    scaleFactor: () => win.scaleFactor(),
    setPositionLogical: (x, y) => win.setPosition(new LogicalPosition(x, y)),
    setFrameLogical: (x, y, width, height) =>
      invoke("set_frame_logical", { x, y, width, height }) as Promise<void>,
  };
}