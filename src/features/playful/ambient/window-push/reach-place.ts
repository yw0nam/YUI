/** Bringing her to the place beside the window, the floor placement under a held seat, and the way home. */

import type { ScreenRect } from "../../../../contract";
import type { ScreenWindow } from "../../../../io/window/geometry/screen-geometry";
import { createLogger } from "../../../../logger";
import type { Renderer } from "../../../../renderer";
import type { Plan } from "./find-target";

const log = createLogger("reach-place");

const WALK_MOTION = "walk";
const IDLE_MOTION = "idle";

type ReachOutcome = "arrived" | "lost";

interface ReachPlaceDeps {
  /** Her window frame and origin moves of her window. */
  frame: { frameWindow(): ScreenWindow };
  walker: {
    walkTo(toX: number, onAccepted?: () => void): Promise<"arrived" | "lost">;
    cancel(): void;
  };
  renderer: Pick<Renderer, "vanish" | "appear" | "onMotionChange">;
  hitTest: { setMoving(moving: boolean): void };
  /** Places her window on the floor below where she stands, as at launch: no fall, no event. */
  dropToFloor(): Promise<void>;
}

interface ReachPlace {
  /** Vanishes her where a held seat or a peek has her, so letting her go and placing her are unseen. */
  vanishHeld(): Promise<void>;
  /** Places her on the floor below where she sat and remembers it as home. */
  placeHome(): Promise<void>;
  /** Walks, or vanishes and appears, at the plan's standing place. */
  go(plan: Plan, abort: AbortController): Promise<ReachOutcome>;
  /** Takes her back where she stood before a vanish, unless a drag or an agent move took her; leaves her visible either way. */
  back(takenByMover: () => boolean): Promise<void>;
}

export function createReachPlace(deps: ReachPlaceDeps): ReachPlace {
  /** Her window frame where she stood before she vanished to reach the window, or on the floor after a seat. */
  let home: ScreenRect | null = null;
  /** Her window sits at the place she vanished to and must go back to `home`. */
  let away = false;
  /** Her canvas is faded out by a vanish no appear has undone yet. */
  let hidden = false;
  /** She vanished for a held seat or peek and has not been placed on the floor yet. */
  let seatVanished = false;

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
      await deps.dropToFloor();
      home = await deps.frame.frameWindow().frame();
    } catch (err) {
      log.warn("window_push_place_failed", { error: String(err) });
    }
  }

  return {
    async vanishHeld() {
      seatVanished = true;
      deps.hitTest.setMoving(true);
      hidden = true;
      await deps.renderer.vanish();
    },

    async placeHome() {
      await placeOnFloor();
      seatVanished = false;
    },

    async go(plan, abort) {
      const { signal } = abort;
      if (signal.aborted) return "lost";
      if (plan.walk) {
        // After a held vanish she appears on the floor first, then walks.
        if (hidden) {
          await show();
          if (signal.aborted) return "lost";
        }
        const outcome = await walkTo(plan.standX, abort);
        return signal.aborted ? "lost" : outcome;
      }
      if (!hidden) {
        home = await deps.frame.frameWindow().frame();
        if (signal.aborted) return "lost";
        deps.hitTest.setMoving(true);
        hidden = true;
        await deps.renderer.vanish();
        if (signal.aborted) return "lost";
      }
      await deps.frame.frameWindow().moveTo(plan.standX, plan.standY);
      away = true;
      if (signal.aborted) return "lost";
      hidden = false;
      await deps.renderer.appear();
      if (signal.aborted) return "lost";
      return "arrived";
    },

    async back(takenByMover) {
      if (takenByMover()) {
        away = false;
        seatVanished = false;
        await show();
        return;
      }
      if (seatVanished) {
        // She vanished for a held seat and was not placed yet: put her on the floor, then show her.
        await placeOnFloor();
        seatVanished = false;
      }
      if (away && home !== null) {
        try {
          if (!hidden) {
            hidden = true;
            await deps.renderer.vanish();
          }
          if (!takenByMover()) {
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
