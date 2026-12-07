/**
 * keep-on-screen — pushes a window back so its center lands on some monitor.
 *
 * A window passes when its center point sits inside the full bounds (position+size,
 * not workArea) of any monitor — partial overhang past an edge is allowed on purpose.
 * Otherwise it is pushed by the minimum distance: for each monitor, clamp the center
 * into that monitor's bounds, then take the monitor whose clamp moves the center least.
 */

import { createLogger } from "../../../logger";
import { monitorAt, type ScreenMonitor } from "./screen-geometry-physical";

const log = createLogger("keep-on-screen");

/** Idle time after the last move event before the guard evaluates. */
const IDLE_MS = 300;

/** Physical px kept between a pushed center and the monitor's far edge. */
const EDGE_INSET_PX = 2;

/** Window accessors the guard reads and writes. Positions/sizes are physical px. */
export interface KeepOnScreenWindow {
  outerPosition(): Promise<{ x: number; y: number }>;
  outerSize(): Promise<{ width: number; height: number }>;
  setPositionPhysical(x: number, y: number): Promise<void>;
  onMoved(cb: () => void): Promise<() => void>;
  onResized(cb: () => void): Promise<() => void>;
}

/**
 * The origin that lands the center on the nearest monitor, or null when already on screen.
 * `inset` shrinks every monitor's bounds by that much on each side before the check — passing
 * half the window's size requires the whole window (not just its center) to end up on screen.
 */
export function keepOnScreen(
  monitors: ScreenMonitor[],
  pos: { x: number; y: number },
  size: { width: number; height: number },
  inset: { x: number; y: number } = { x: 0, y: 0 },
): { x: number; y: number } | null {
  const centerX = pos.x + size.width / 2;
  const centerY = pos.y + size.height / 2;
  const bounds = monitors.map((m) => ({
    position: { x: m.position.x + inset.x, y: m.position.y + inset.y },
    size: { width: m.size.width - 2 * inset.x, height: m.size.height - 2 * inset.y },
    workArea: m.workArea,
    scaleFactor: m.scaleFactor,
  }));
  if (monitorAt(bounds, centerX, centerY)) return null;

  let nearest: { x: number; y: number } | null = null;
  let nearestDist = Number.POSITIVE_INFINITY;
  for (const m of bounds) {
    // monitorAt's upper bound is exclusive, and the OS rounds the origin to whole logical points,
    // so stay EDGE_INSET_PX inside the far edge or the pushed center can land back on it.
    const maxX = m.position.x + m.size.width - EDGE_INSET_PX;
    const maxY = m.position.y + m.size.height - EDGE_INSET_PX;
    const clampedX = Math.min(Math.max(centerX, m.position.x), maxX);
    const clampedY = Math.min(Math.max(centerY, m.position.y), maxY);
    const dist = (clampedX - centerX) ** 2 + (clampedY - centerY) ** 2;
    if (dist < nearestDist) {
      nearestDist = dist;
      nearest = {
        x: Math.round(clampedX - size.width / 2),
        y: Math.round(clampedY - size.height / 2),
      };
    }
  }
  return nearest;
}

/** Who pauses the guard: a travel parking the window, a perch follow carrying it, a locomotion hold. */
type KeepOnScreenHolder = "travel" | "perch_follow" | "hold";

/** The guard's pause: held while any holder holds it, and usable before the guard attaches. */
export function createKeepOnScreenPause() {
  const holders = new Set<KeepOnScreenHolder>();
  let onChange: () => void = () => {};
  return {
    /** The last release lets the guard evaluate once right away. */
    setPaused(holder: KeepOnScreenHolder, paused: boolean): void {
      if (paused) holders.add(holder);
      else holders.delete(holder);
      onChange();
    },
    isPaused: () => holders.size > 0,
    /** The guard binds here when it attaches. */
    bind(listener: () => void): void {
      onChange = listener;
    },
  };
}

export type KeepOnScreenPause = ReturnType<typeof createKeepOnScreenPause>;

export interface KeepOnScreenHandle {
  dispose(): void;
}

/** Debounced onMoved/onResized evaluation plus one startup pass, since opening emits neither. */
export async function attachKeepOnScreen(
  win: KeepOnScreenWindow,
  listMonitors: () => Promise<ScreenMonitor[]>,
  opts: { wholeWindow?: boolean; pause?: KeepOnScreenPause } = {},
): Promise<KeepOnScreenHandle> {
  const pause = opts.pause ?? createKeepOnScreenPause();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  let running = false;

  const evaluate = async (): Promise<void> => {
    if (disposed || running || pause.isPaused()) return;
    running = true;
    try {
      const [monitors, pos, size] = await Promise.all([
        listMonitors(),
        win.outerPosition(),
        win.outerSize(),
      ]);
      // Re-checked here, not just on entry: a pause can arrive while this evaluation is
      // already mid-flight, and it must not push the window a travel just parked.
      if (disposed || pause.isPaused()) return;
      // Content-driven size, so the inset is recomputed from the current outerSize every pass.
      const inset = opts.wholeWindow ? { x: size.width / 2, y: size.height / 2 } : undefined;
      const pushed = keepOnScreen(monitors, pos, size, inset);
      if (!pushed) return;
      log.info("keep_on_screen_push", { fromX: pos.x, fromY: pos.y, toX: pushed.x, toY: pushed.y });
      await win.setPositionPhysical(pushed.x, pushed.y);
    } finally {
      running = false;
    }
  };

  const run = (): void => {
    if (pause.isPaused()) return;
    void evaluate().catch((error) =>
      log.warn("keep_on_screen_eval_failed", { error: String(error) }),
    );
  };

  const schedule = (): void => {
    if (disposed || pause.isPaused()) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      run();
    }, IDLE_MS);
  };

  // ponytail: holding the window still off-screen mid-drag past IDLE_MS fires the guard during
  // the drag; gate on drag start/end if that bites.
  const unlistenMoved = await win.onMoved(schedule);
  const unlistenResized = await win.onResized(schedule);
  pause.bind(() => {
    if (pause.isPaused()) {
      if (timer) clearTimeout(timer);
      timer = null;
      return;
    }
    run();
  });
  run();

  return {
    dispose() {
      disposed = true;
      if (timer) clearTimeout(timer);
      unlistenMoved();
      unlistenResized();
    },
  };
}
