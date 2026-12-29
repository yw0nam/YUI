/** Bringing her to the place beside the window, and the way home after a vanish. */

import type { ScreenRect } from "../../../../contract";
import type { ScreenWindow } from "../../../../io/window/geometry/screen-geometry";
import { createLogger } from "../../../../logger";
import type { Renderer } from "../../../../renderer";
import type { Plan } from "./find-target";

const log = createLogger("reach-place");

const WALK_MOTION = "walk";
const IDLE_MOTION = "idle";

export type ReachOutcome = "arrived" | "lost" | "unreachable";

export interface ReachPlaceDeps {
  /** Her window frame and origin moves of her window. */
  frame: { frameWindow(): ScreenWindow };
  walker: {
    walkTo(toX: number, onAccepted?: () => void): Promise<"arrived" | "lost">;
    cancel(): void;
  };
  renderer: Pick<Renderer, "vanish" | "appear" | "onMotionChange">;
  hitTest: { setMoving(moving: boolean): void };
}

export interface ReachPlace {
  /** Walks, or vanishes and appears, at the plan's standing place; `canVanish` allows the vanish route. */
  go(plan: Plan, canVanish: boolean, abort: AbortController): Promise<ReachOutcome>;
  /** Takes her back where she stood before a vanish, unless a drag or an agent move has her; leaves her visible either way. */
  back(signal: AbortSignal): Promise<void>;
}

/** Whether a drag or an agent move took her. */
function takenByMover(signal: AbortSignal): boolean {
  return signal.aborted && (signal.reason === "drag" || signal.reason === "agent");
}

export function createReachPlace(deps: ReachPlaceDeps): ReachPlace {
  /** Her window frame where she stood before she vanished to reach the window. */
  let home: ScreenRect | null = null;
  /** Her window sits at the place she vanished to and must go back to `home`. */
  let away = false;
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

  return {
    async go(plan, canVanish, abort) {
      const { signal } = abort;
      if (signal.aborted) return "lost";
      if (plan.walk) {
        const outcome = await walkTo(plan.standX, abort);
        return signal.aborted ? "lost" : outcome;
      }
      if (!canVanish) return "unreachable";
      home = await deps.frame.frameWindow().frame();
      if (signal.aborted) return "lost";
      deps.hitTest.setMoving(true);
      hidden = true;
      await deps.renderer.vanish();
      if (signal.aborted) return "lost";
      await deps.frame.frameWindow().moveTo(plan.standX, plan.standY);
      away = true;
      if (signal.aborted) return "lost";
      hidden = false;
      await deps.renderer.appear();
      if (signal.aborted) return "lost";
      return "arrived";
    },

    async back(signal) {
      if (away && home !== null && !takenByMover(signal)) {
        try {
          if (!hidden) {
            hidden = true;
            await deps.renderer.vanish();
          }
          if (!takenByMover(signal)) {
            await deps.frame.frameWindow().moveTo(home.x, home.y);
            away = false;
            hidden = false;
            await deps.renderer.appear();
          }
        } catch (err) {
          log.warn("window_push_return_failed", { error: String(err) });
        }
      }
      await show();
    },
  };
}
