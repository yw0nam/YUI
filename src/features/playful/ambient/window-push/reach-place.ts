/** Bringing her to the place beside the window, the floor placement under a held seat, and the way home. */

import type { ScreenPoint, ScreenRect, WindowRect } from "../../../../contract";
import {
  hasMoved,
  type PlacementOptions,
  type PlacementRequest,
  type PlacementResult,
} from "../../../../io/window/geometry/perch";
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
  /** The window she sits on and who owns the seat, or null. */
  armedSit(): { windowNumber: number; origin: "commit" | "adopt" } | null;
  /** Foreign windows front to back, naming the window she sits on and where it is. */
  listWindows(): Promise<readonly WindowRect[]>;
  /** Places her on a named window through the drop placement. */
  placeOn(request: PlacementRequest, opts?: PlacementOptions): Promise<PlacementResult>;
  /** Whether a screen lock, Step aside or presentation holds her away. */
  suspended(): boolean;
}

/** Where she sat: the window, who owns the seat, and her window origin and the host's rect then. */
interface Seat {
  windowNumber: number;
  origin: "commit" | "adopt";
  at: ScreenPoint;
  rect: ScreenRect;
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
  /** The window she sat on and where it was when she vanished from it. */
  let seat: Seat | null = null;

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

  async function captureSeat(): Promise<Seat | null> {
    const armed = deps.armedSit();
    if (!armed) return null;
    try {
      const [frame, windows] = await Promise.all([
        deps.frame.frameWindow().frame(),
        deps.listWindows(),
      ]);
      const host = windows.find((w) => w.windowNumber === armed.windowNumber);
      if (!host) return null;
      return {
        windowNumber: armed.windowNumber,
        origin: armed.origin,
        at: { x: frame.x, y: frame.y },
        rect: { x: host.x, y: host.y, width: host.width, height: host.height },
      };
    } catch (err) {
      log.warn("window_push_seat_failed", { error: String(err) });
      return null;
    }
  }

  async function returnToSeat(takenByMover: () => boolean): Promise<boolean> {
    const target = seat;
    if (target === null || takenByMover()) return false;
    let host: WindowRect | undefined;
    try {
      host = (await deps.listWindows()).find((w) => w.windowNumber === target.windowNumber);
    } catch (err) {
      log.warn("window_push_seat_failed", { error: String(err) });
      return false;
    }
    if (!host || hasMoved(host, target.rect) || takenByMover() || deps.suspended()) return false;
    // A host within the move threshold carries her seat place along with it.
    const at = {
      x: target.at.x + (host.x - target.rect.x),
      y: target.at.y + (host.y - target.rect.y),
    };
    try {
      if (!hidden) {
        hidden = true;
        await deps.renderer.vanish();
      }
      if (takenByMover() || deps.suspended()) return false;
      // The sit moves her window before it can fail, so she is away from home from here.
      away = true;
      const placed = await deps.placeOn(
        { kind: "sit", windowNumber: target.windowNumber, at, origin: target.origin },
        { shouldAbort: () => takenByMover() || deps.suspended() },
      );
      if (!placed.ok) return false;
      away = false;
      seatVanished = false;
      hidden = false;
      await deps.renderer.appear();
      return true;
    } catch (err) {
      log.warn("window_push_seat_failed", { error: String(err) });
      return false;
    }
  }

  return {
    async vanishHeld() {
      seatVanished = true;
      seat = await captureSeat();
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
      if (plan.walk && !hidden) {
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
        seat = null;
        await show();
        return;
      }
      if (seat !== null) {
        // A suspended renderer gives the sitter no frames, so she goes to the floor at once.
        const sat = deps.suspended() ? false : await returnToSeat(takenByMover);
        seat = null;
        if (sat) return;
        if (takenByMover()) {
          away = false;
          seatVanished = false;
          await show();
          return;
        }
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
