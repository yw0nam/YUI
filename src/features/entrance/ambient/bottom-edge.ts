/**
 * bottom-edge — the launch entrance staged from her window's bottom edge: a wide canvas anchored
 * to the monitor floor, a zoomed head-on view of her feet at the bottom seam, then her landing
 * frame on the floor where the pop plays.
 */

import type { EntranceConfig } from "../../../config/validators/avatar/types";
import type { ScreenRect } from "../../../contract";
import {
  clampToWorkArea,
  floorPx,
  type ScreenMonitor,
  type ScreenWindow,
} from "../../../io/window/geometry/screen-geometry";
import { createLogger } from "../../../logger";
import type { MotionClaim, Renderer } from "../../../renderer";
import type { EntranceVariant } from "./entrance";

const log = createLogger("bottom-edge");

export const ENTRANCE_PEEK_ID = "entrance_peek";
export const ENTRANCE_POP_ID = "entrance_pop";

/** Her feet's share of her window at the stage fit: the 1.1-distance fit over her height, centred. */
const DEFAULT_STAGE_FEET_SHARE = 1 / 1.1 / 2 + 0.5;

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

export function computeBottomEdgeStaging(args: {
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
  const { normal, monitor, config, peekFeetShare, normalFeetShare } = args;
  const work = monitor.workArea;
  const width = Math.min(Math.round(normal.width * config.wide_width_ratio), work.width);
  const height = Math.min(Math.round(normal.height * config.wide_height_ratio), work.height);
  const wide = clampToWorkArea(
    Math.round(normal.x + normal.width / 2 - width / 2),
    Math.round(floorPx(monitor) - height),
    width,
    height,
    work.x,
    work.y,
    work.width,
    work.height,
  );
  const viewWidth = Math.round(width * config.peek_zoom);
  const viewHeight = Math.round(height * config.peek_zoom);
  // Her feet stay at the wide canvas's bottom edge, the seam the pop climbs through.
  const landingWidth = Math.min(normal.width, work.width);
  return {
    wideFrame: { x: wide.x, y: wide.y, width, height },
    viewWindow: {
      x: Math.round((width - viewWidth) / 2),
      y: Math.round(height - peekFeetShare * viewHeight),
      width: viewWidth,
      height: viewHeight,
    },
    landingFrame: {
      x: Math.round(clampToWorkArea(normal.x, 0, landingWidth, 0, work.x, 0, work.width, 0).x),
      y: Math.round(floorPx(monitor) - normalFeetShare * normal.height),
      width: normal.width,
      height: normal.height,
    },
  };
}

interface MotionWait {
  /** Settles when the motion ends, is replaced, or the signal fires. */
  done: Promise<void>;
  /** Stops watching without resolving `done`. */
  cancel: () => void;
}

/** Watches one played motion until its playhead reaches its duration or it stops being the committed clip. */
function waitForMotionEnd(
  renderer: BottomEdgeDeps["renderer"],
  claimOf: () => MotionClaim | null,
  id: string,
  signal: AbortSignal,
  finishAtDuration: boolean,
  onFirstTime?: () => void,
): MotionWait {
  let stop = (): void => {};
  const done = new Promise<void>((resolve) => {
    let finished = false;
    let firstTime = onFirstTime;
    const off = { tick: (): void => {}, change: (): void => {} };
    const end = (): void => {
      if (finished) return;
      finished = true;
      off.tick();
      off.change();
      signal.removeEventListener("abort", end);
      resolve();
    };
    stop = end;
    if (signal.aborted) {
      end();
      return;
    }
    off.tick = renderer.onTick(() => {
      const claim = claimOf();
      if (!claim) return;
      if (!claim.isActive()) {
        end();
        return;
      }
      const time = renderer.getCurrentMotionTime();
      if (time === null) return;
      if (firstTime) {
        firstTime();
        firstTime = undefined;
      }
      if (!finishAtDuration) return;
      const duration = renderer.getMotionDuration(id);
      if (duration === null) {
        log.warn("entrance_duration_missing", { id });
        end();
        return;
      }
      if (time >= duration) end();
    });
    off.change = renderer.onMotionChange((event) => {
      if (event.type === "ended" && event.id === id) end();
    });
    signal.addEventListener("abort", end, { once: true });
  });
  return { done, cancel: () => stop() };
}

/** Settles with `promise`, or at once when `signal` fires; the abandoned promise never throws unobserved. */
function raceAbort(promise: Promise<void>, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    promise.catch(() => {});
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = (): void => {
      promise.catch(() => {});
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      () => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}

export function createBottomEdgeEntrance(deps: BottomEdgeDeps): EntranceVariant {
  const { renderer } = deps;
  return {
    async play(monitor, signal) {
      if (signal.aborted) return;
      const win = deps.screenWindow();
      await Promise.all([
        renderer.preloadMotion(ENTRANCE_PEEK_ID),
        renderer.preloadMotion(ENTRANCE_POP_ID),
      ]);
      if (signal.aborted) return;
      const normal = await win.frame();
      if (signal.aborted) return;
      const config = deps.getConfig();
      const peekFeetShare =
        renderer.getFrameFit(
          normal.width * config.wide_width_ratio,
          normal.height * config.wide_height_ratio,
          1,
        )?.feetShare ?? DEFAULT_STAGE_FEET_SHARE;
      const normalFeetShare =
        renderer.getFrameFit(normal.width, normal.height, 0)?.feetShare ?? DEFAULT_STAGE_FEET_SHARE;
      const { wideFrame, viewWindow, landingFrame } = computeBottomEdgeStaging({
        normal,
        monitor,
        config,
        peekFeetShare,
        normalFeetShare,
      });
      let frameWrite: Promise<void> = Promise.resolve();
      const writeFrame = (rect: ScreenRect): Promise<void> => {
        frameWrite = frameWrite.then(
          () => win.setFrame(rect),
          () => win.setFrame(rect),
        );
        return frameWrite;
      };
      let activeClaim: MotionClaim | null = null;
      // Where an abort puts her back: her saved frame until the seam swap, the floor landing after it.
      let restoreTarget: ScreenRect = normal;

      try {
        renderer.setFloorClipY(config.clip_floor_y);
        await writeFrame(wideFrame);
        if (signal.aborted) return;
        await raceAbort(deps.refitTo(wideFrame.width, wideFrame.height), signal);
        if (signal.aborted) return;
        renderer.setStageFraming(1);
        renderer.setViewWindow(viewWindow);
        const peekClaim = renderer.playMotion({ id: ENTRANCE_PEEK_ID, keep: true });
        activeClaim = peekClaim;
        if (!peekClaim) {
          log.warn("entrance_peek_skipped");
          return;
        }
        await waitForMotionEnd(
          renderer,
          () => peekClaim,
          ENTRANCE_PEEK_ID,
          signal,
          true,
          () => deps.revealStage(),
        ).done;
        if (signal.aborted || !peekClaim.isActive()) return;

        // Every pixel below the seam is clipped out, so the swap to the landing frame is hidden.
        restoreTarget = landingFrame;
        renderer.setViewWindow(null);
        renderer.setStageFraming(0);
        await writeFrame(landingFrame);
        if (signal.aborted) return;
        await raceAbort(deps.refitTo(landingFrame.width, landingFrame.height), signal);
        if (signal.aborted) return;

        let popClaim: MotionClaim | null = null;
        const pop = waitForMotionEnd(renderer, () => popClaim, ENTRANCE_POP_ID, signal, false);
        popClaim = renderer.playMotion({ id: ENTRANCE_POP_ID });
        activeClaim = popClaim;
        renderer.releaseKeptMotion();
        deps.revealStage();
        if (!popClaim) {
          pop.cancel();
          return;
        }
        await pop.done;
      } finally {
        renderer.setFloorClipY(null);
        renderer.setViewWindow(null);
        renderer.setStageFraming(0);
        renderer.releaseKeptMotion();
        if (activeClaim?.isActive()) activeClaim.release();
        deps.revealStage();
        await frameWrite.catch(() => {});
        if (signal.aborted || restoreTarget !== landingFrame) {
          await win.setFrame(restoreTarget).catch((err) => {
            log.warn("entrance_restore_failed", { error: String(err) });
          });
          // A suspended frame loop would never refit, so only a live entrance waits for it.
          if (!signal.aborted) {
            await deps.refitTo(restoreTarget.width, restoreTarget.height).catch((err) => {
              log.warn("entrance_refit_failed", { error: String(err) });
            });
          }
        }
      }
    },
  };
}
