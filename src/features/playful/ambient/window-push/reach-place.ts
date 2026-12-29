/** Bringing her to the place beside the window, the floor placement under a held seat, and making her visible when a run ends. */

import type { DropOptions } from "../../../../ambient/locomotion/fall/faller";
import type { WalkConfig } from "../../../../config/validators/avatar/types";
import type { ReadFootprint } from "../../../../io/window/geometry/footprint";
import {
  floorPx,
  monitorUnderFeet,
  type ScreenMonitor,
  type ScreenWindow,
} from "../../../../io/window/geometry/screen-geometry";
import { createLogger } from "../../../../logger";
import type { Renderer } from "../../../../renderer";
import type { Plan } from "./find-target";

const log = createLogger("reach-place");

const WALK_MOTION = "walk";
const IDLE_MOTION = "idle";

type ReachOutcome = "arrived" | "lost";

interface ReachPlaceDeps {
  /** Her window frame, origin moves and the monitors her feet read. */
  frame: { frameWindow(): ScreenWindow; listMonitors(): Promise<ScreenMonitor[]> };
  walker: {
    walkTo(toX: number, onAccepted?: () => void): Promise<"arrived" | "lost">;
    cancel(): void;
  };
  renderer: Pick<Renderer, "vanish" | "appear" | "onMotionChange">;
  hitTest: { setMoving(moving: boolean): void };
  footprint: ReadFootprint;
  walk(): WalkConfig;
  /** Drops her from where she hangs: a plain drop falls; `place` puts her on the floor as at launch. */
  drop(opts?: DropOptions): Promise<void>;
  /** Whether a screen lock, Step aside or presentation holds her away. */
  suspended(): boolean;
}

interface ReachPlace {
  /** Vanishes her where a held seat or a peek has her, so letting her go and placing her are unseen. */
  vanishHeld(): Promise<void>;
  /** Places her on the floor below where she sat. */
  placeHome(): Promise<void>;
  /** Walks, or vanishes and appears, at the plan's standing place. */
  go(plan: Plan, abort: AbortController): Promise<ReachOutcome>;
  /** Makes her visible when a run ends; a hidden one is placed on the floor below first. */
  finish(takenByMover: () => boolean, releaseHold: () => void): Promise<void>;
}

export function createReachPlace(deps: ReachPlaceDeps): ReachPlace {
  /** Her canvas is faded out by a vanish no appear has undone yet. */
  let hidden = false;

  async function walkTo(standX: number, abort: AbortController): Promise<"arrived" | "lost"> {
    const { signal } = abort;
    if (signal.aborted) return "lost";
    const cancel = (): void => deps.walker.cancel();
    // A motion other than the walk clip or the baseline it returns to took the body.
    const offMotion = deps.renderer.onMotionChange((event) => {
      if (signal.aborted || event.type !== "started") return;
      const id = event.motion.id;
      if (id === WALK_MOTION || id === IDLE_MOTION) return;
      abort.abort("lost_clip");
    });
    signal.addEventListener("abort", cancel, { once: true });
    try {
      const outcome = await deps.walker.walkTo(standX, () => {
        if (!signal.aborted) deps.hitTest.setMoving(true);
      });
      if (signal.aborted) return "lost";
      return outcome;
    } finally {
      offMotion();
      signal.removeEventListener("abort", cancel);
    }
  }

  async function show(): Promise<void> {
    if (!hidden) return;
    hidden = false;
    try {
      await deps.renderer.appear();
    } catch (err) {
      log.warn("window_push_show_failed", { error: String(err) });
    }
  }

  async function placeOnFloor(): Promise<void> {
    try {
      await deps.drop({ place: true });
    } catch (err) {
      log.warn("window_push_place_failed", { error: String(err) });
    }
  }

  /** Whether her feet hang above the floor of the monitor under them. */
  async function aboveFloor(): Promise<boolean> {
    try {
      const [footprint, monitors] = await Promise.all([
        deps.footprint(),
        deps.frame.listMonitors(),
      ]);
      if (!footprint) return false;
      const tolerancePx = deps.walk().floor_tolerance_px;
      const monitor = monitorUnderFeet(monitors, footprint.feet, tolerancePx);
      return monitor !== null && floorPx(monitor) - footprint.feet.y > tolerancePx;
    } catch (err) {
      log.warn("window_push_finish_failed", { error: String(err) });
      return false;
    }
  }

  return {
    async vanishHeld() {
      deps.hitTest.setMoving(true);
      hidden = true;
      await deps.renderer.vanish();
    },

    async placeHome() {
      await placeOnFloor();
    },

    async go(plan, abort) {
      const { signal } = abort;
      if (signal.aborted) return "lost";
      if (plan.walk && !hidden) {
        const outcome = await walkTo(plan.standX, abort);
        return signal.aborted ? "lost" : outcome;
      }
      if (!hidden) {
        if (signal.aborted) return "lost";
        deps.hitTest.setMoving(true);
        hidden = true;
        await deps.renderer.vanish();
        if (signal.aborted) return "lost";
      }
      await deps.frame.frameWindow().moveTo(plan.standX, plan.standY);
      if (signal.aborted) return "lost";
      hidden = false;
      await deps.renderer.appear();
      if (signal.aborted) return "lost";
      return "arrived";
    },

    async finish(takenByMover, releaseHold) {
      if (takenByMover()) {
        await show();
        return;
      }
      if (hidden) {
        // She vanished and the run ended before she appeared: put her on the floor below, then show her.
        await placeOnFloor();
        await show();
        return;
      }
      if (!(await aboveFloor())) return;
      // A hold cuts a fall, so it is released before the drop; the kick already gave its turn.
      releaseHold();
      try {
        // A suspended renderer gives a fall no frames: she is placed on the floor at once.
        await deps.drop(deps.suspended() ? { place: true } : { suppressCue: true });
      } catch (err) {
        log.warn("window_push_finish_failed", { error: String(err) });
      }
    },
  };
}
