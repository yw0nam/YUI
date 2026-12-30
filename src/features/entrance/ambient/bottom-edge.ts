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

/** Her feet's share of her window at the stage fit: the 1.2-distance fit over her height, centred. */
const DEFAULT_STAGE_FEET_SHARE = 1 / 1.2 / 2 + 0.5;

/** Caps peek view height relative to canvas width so spread arms never clip on tall screens. */
const PEEK_MAX_HEIGHT_PER_WIDTH = 2;
/** Half-width (as a fraction of peek view height) kept inside the wide canvas on each side. */
const PEEK_HALF_SPAN_PER_VIEW_HEIGHT = 0.4;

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
    | "resizeWith"
    | "setStageFraming"
    | "getFrameFit"
    | "getFloorSeamShare"
    | "setBottomEdgeGrip"
    | "getCurrentMotionTime"
    | "getMotionDuration"
  >;
  getConfig: () => EntranceConfig;
  /** Settles once her page is `width` × `height` and the renderer has refit to it, or after a second. */
  refitTo: (width: number, height: number) => Promise<void>;
  /** Shows her canvas again after the clipped staging hid it. */
  revealStage: () => void;
}

function computeWideSize(
  normal: Pick<ScreenRect, "width" | "height">,
  work: Pick<ScreenRect, "width" | "height">,
  config: Pick<EntranceConfig, "wide_width_ratio" | "wide_height_ratio">,
): { width: number; height: number } {
  return {
    width: Math.min(
      work.width,
      Math.max(normal.width, Math.round(work.width * config.wide_width_ratio)),
    ),
    height: Math.min(
      work.height,
      Math.max(normal.height, Math.round(work.height * config.wide_height_ratio)),
    ),
  };
}

export function computeBottomEdgeStaging(args: {
  normal: ScreenRect;
  monitor: ScreenMonitor;
  config: EntranceConfig;
  peekFeetShare: number;
  normalFeetShare: number;
}): {
  wideFrame: ScreenRect;
  peekViewWindow: { x: number; y: number; width: number; height: number };
  popViewWindow: { x: number; y: number; width: number; height: number };
  landingFrame: ScreenRect;
} {
  const { normal, monitor, config, peekFeetShare, normalFeetShare } = args;
  const work = monitor.workArea;
  const { width, height } = computeWideSize(normal, work, config);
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
  const landingWidth = Math.min(normal.width, work.width);
  const landingFrame: ScreenRect = {
    x: Math.round(clampToWorkArea(normal.x, 0, landingWidth, 0, work.x, 0, work.width, 0).x),
    y: Math.round(floorPx(monitor) - normalFeetShare * normal.height),
    width: normal.width,
    height: normal.height,
  };
  const viewHeight = Math.min(
    Math.round(height * config.peek_zoom),
    Math.round(width * PEEK_MAX_HEIGHT_PER_WIDTH),
  );
  const viewWidth = Math.round(viewHeight * (width / height));
  const halfSpan = Math.min(width / 2, viewHeight * PEEK_HALF_SPAN_PER_VIEW_HEIGHT);
  const desiredCenterX = landingFrame.x + landingFrame.width / 2 - wide.x;
  const peekCenterX = Math.max(halfSpan, Math.min(width - halfSpan, desiredCenterX));
  // Her feet stay at the wide canvas's bottom edge, the seam the pop climbs through.
  return {
    wideFrame: { x: wide.x, y: wide.y, width, height },
    peekViewWindow: {
      x: Math.round(peekCenterX - viewWidth / 2),
      // Fractional on purpose: a rounded seam reopens a sub-point gap against the clip plane.
      y: height - peekFeetShare * viewHeight,
      width: viewWidth,
      height: viewHeight,
    },
    popViewWindow: {
      x: landingFrame.x - wide.x,
      y: landingFrame.y - wide.y,
      width: landingFrame.width,
      height: landingFrame.height,
    },
    landingFrame,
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
      const wideSize = computeWideSize(normal, monitor.workArea, config);
      const peekFeetShare =
        renderer.getFloorSeamShare(wideSize.width, wideSize.height, 1, config.clip_floor_y) ??
        DEFAULT_STAGE_FEET_SHARE;
      const normalFeetShare =
        renderer.getFrameFit(normal.width, normal.height, 0)?.feetShare ?? DEFAULT_STAGE_FEET_SHARE;
      const { wideFrame, peekViewWindow, popViewWindow, landingFrame } = computeBottomEdgeStaging({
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
      let widened = false;
      let activeClaim: MotionClaim | null = null;
      // Where an abort puts her back: her saved frame until the seam swap, the floor landing after it.
      let restoreTarget: ScreenRect = normal;

      try {
        renderer.setFloorClipY(config.clip_floor_y);
        widened = true;
        await writeFrame(wideFrame);
        if (signal.aborted) return;
        await raceAbort(deps.refitTo(wideFrame.width, wideFrame.height), signal);
        if (signal.aborted) return;
        renderer.setStageFraming(1);
        renderer.setViewWindow(peekViewWindow);
        renderer.setBottomEdgeGrip(true);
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

        // Every pixel below the seam is clipped out, so switching the camera to the landing spot
        // inside the still-wide canvas hands off seamlessly without shrinking before the jump apex.
        restoreTarget = landingFrame;
        renderer.setBottomEdgeGrip(false);
        renderer.setStageFraming(0);
        renderer.setViewWindow(popViewWindow);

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
        renderer.setBottomEdgeGrip(false);
        renderer.releaseKeptMotion();
        if (activeClaim?.isActive()) activeClaim.release();
        deps.revealStage();
        await frameWrite.catch(() => {});
        if (widened) {
          await renderer
            .resizeWith({ viewWindow: null, stageFraming: 0 }, () => win.setFrame(restoreTarget))
            .catch((err) => {
              log.warn("entrance_restore_failed", { error: String(err) });
            });
          // A suspended frame loop would never refit, so only a live entrance waits for it.
          if (!signal.aborted) {
            await deps.refitTo(restoreTarget.width, restoreTarget.height).catch((err) => {
              log.warn("entrance_refit_failed", { error: String(err) });
            });
          }
        } else {
          renderer.setViewWindow(null);
          renderer.setStageFraming(0);
        }
      }
    },
  };
}
