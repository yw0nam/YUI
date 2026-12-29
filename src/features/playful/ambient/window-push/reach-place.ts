/** Bringing her to the place beside the window, and the way home after a vanish. */

import type { ScreenRect } from "../../../../contract";
import type { ScreenWindow } from "../../../../io/window/geometry/screen-geometry";
import { createLogger } from "../../../../logger";
import type { Renderer } from "../../../../renderer";
import type { Plan } from "./find-target";

const log = createLogger("reach-place");

export type ReachOutcome = "arrived" | "lost" | "unreachable";

export interface ReachPlaceDeps {
  /** Her window frame and origin moves of her window. */
  frame: { frameWindow(): ScreenWindow };
  walker: {
    walkTo(toX: number, onAccepted?: () => void): Promise<"arrived" | "lost">;
    cancel(): void;
  };
  renderer: Pick<Renderer, "vanish" | "appear">;
  hitTest: { setMoving(moving: boolean): void };
}

export interface ReachPlace {
  /** Walks, or vanishes and appears, at the plan's standing place; `canVanish` allows the vanish route. */
  go(plan: Plan, canVanish: boolean, signal: AbortSignal): Promise<ReachOutcome>;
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

  async function walkTo(standX: number, signal: AbortSignal): Promise<"arrived" | "lost"> {
    if (signal.aborted) return "lost";
    const cancel = (): void => deps.walker.cancel();
    signal.addEventListener("abort", cancel, { once: true });
    try {
      const outcome = await deps.walker.walkTo(standX, () => {
        if (!signal.aborted) deps.hitTest.setMoving(true);
      });
      if (signal.aborted) return "lost";
      return outcome;
    } finally {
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
    async go(plan, canVanish, signal) {
      if (signal.aborted) return "lost";
      if (plan.walk) {
        const outcome = await walkTo(plan.standX, signal);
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
