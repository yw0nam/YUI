/**
 * keep-on-screen — pushes a window back so its center lands on some monitor.
 *
 * A window passes when its center point sits inside any monitor's full bounds
 * (not its work area) — partial overhang past an edge is allowed on purpose.
 * Otherwise it is pushed by the minimum distance: for each monitor, clamp the center
 * into that monitor's bounds, then take the monitor whose clamp moves the center least.
 */

import type { ScreenRect } from "../../../contract";
import { createLogger } from "../../../logger";
import { monitorAtLogical, type ScreenMonitor, type ScreenWindow } from "./screen-geometry";

const log = createLogger("keep-on-screen");

/** Idle time after the last move event before the guard evaluates. */
const IDLE_MS = 300;

/** Screen points kept between a pushed center and the monitor's far edge. */
const EDGE_INSET_PX = 2;

/** Window accessors the guard reads and writes. Positions/sizes are screen points. */
export type KeepOnScreenWindow = Pick<ScreenWindow, "frame" | "moveTo"> & {
  onMoved(cb: () => void): Promise<() => void>;
  onResized(cb: () => void): Promise<() => void>;
};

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
  const bounds: ScreenMonitor[] = monitors.map((m) => ({
    bounds: {
      x: m.bounds.x + inset.x,
      y: m.bounds.y + inset.y,
      width: m.bounds.width - 2 * inset.x,
      height: m.bounds.height - 2 * inset.y,
    },
    workArea: m.workArea,
    scaleFactor: m.scaleFactor,
  }));
  if (monitorAtLogical(bounds, centerX, centerY)) return null;

  let nearest: { x: number; y: number } | null = null;
  let nearestDist = Number.POSITIVE_INFINITY;
  for (const m of bounds) {
    // monitorAtLogical's upper bound is exclusive: stay EDGE_INSET_PX inside the far edge.
    const maxX = m.bounds.x + m.bounds.width - EDGE_INSET_PX;
    const maxY = m.bounds.y + m.bounds.height - EDGE_INSET_PX;
    const clampedX = Math.min(Math.max(centerX, m.bounds.x), maxX);
    const clampedY = Math.min(Math.max(centerY, m.bounds.y), maxY);
    const dist = (clampedX - centerX) ** 2 + (clampedY - centerY) ** 2;
    if (dist < nearestDist) {
      nearestDist = dist;
      nearest = {
        x: clampedX - size.width / 2,
        y: clampedY - size.height / 2,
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
  opts: {
    wholeWindow?: boolean;
    pause?: KeepOnScreenPause;
    body?: () => Promise<ScreenRect | null>;
  } = {},
): Promise<KeepOnScreenHandle> {
  const pause = opts.pause ?? createKeepOnScreenPause();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  let running = false;

  const evaluate = async (): Promise<void> => {
    if (disposed || running || pause.isPaused()) return;
    running = true;
    try {
      const [monitors, frame, body] = await Promise.all([
        listMonitors(),
        win.frame(),
        opts.body ? opts.body() : Promise.resolve(null),
      ]);
      // Re-checked here, not just on entry: a pause can arrive while this evaluation is
      // already mid-flight, and it must not push the window a travel just parked.
      if (disposed || pause.isPaused()) return;
      const rect = body ?? frame;
      // The size follows the column's content, so the inset is read from the current frame.
      const inset = opts.wholeWindow ? { x: rect.width / 2, y: rect.height / 2 } : undefined;
      const pushed = keepOnScreen(
        monitors,
        { x: rect.x, y: rect.y },
        { width: rect.width, height: rect.height },
        inset,
      );
      if (!pushed) return;
      const toX = frame.x + (pushed.x - rect.x);
      const toY = frame.y + (pushed.y - rect.y);
      log.info("keep_on_screen_push", {
        fromX: frame.x,
        fromY: frame.y,
        toX,
        toY,
      });
      await win.moveTo(toX, toY);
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
