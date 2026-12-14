/**
 * Seat transitions — taking a window seat and leaving it. The seat entry crossfades into
 * the seated clip while the OS window eases down by the standing-feet to seated-hips
 * distance; the exit crossfades to idle while the window eases up to the standing origin.
 * Whoever seats or unseats her runs the transition first and carries on when it resolves;
 * a transition cut short by a pickup resolves "lost".
 */

import type { ReadFootprint } from "../../io/window/geometry/footprint";
import { PERCH_MOTION_ID } from "../../io/window/geometry/perch";
import type { ScreenWindow } from "../../io/window/geometry/screen-geometry";
import { createLogger } from "../../logger";
import type { MotionClaim, Renderer } from "../../renderer";
import { easeInOut } from "../../renderer/motion/yaw/body-yaw";
import type { WalkerDoc } from "./walk/walker";

const log = createLogger("sitter");

/** The motion crossfade and the window ease share this span. */
const SEAT_EASE_MS = 500;

/** The window a seat transition eases: reads its frame, writes its origin. */
export type SeatWindow = Pick<ScreenWindow, "frame" | "moveTo">;

export interface SitterDeps {
  renderer: Pick<Renderer, "onTick" | "playMotion">;
  /** Where she is on screen; the window sinks by its feet-to-seat drop. */
  footprint: ReadFootprint;
  /** Defaults to the global document; injected in tests. */
  doc?: WalkerDoc;
}

export interface Sitter {
  /** Register the frame hook. */
  start(): void;
  stop(): void;
  /**
   * Crossfade to the seated clip. With a window, it eases down by the standing seat
   * height — the feet on the edge become the hips on it; without one, or with a body the
   * renderer cannot measure, the clip fades in place.
   */
  sitDown(target: { win: SeatWindow } | null): Promise<"done" | "lost">;
  /** Crossfade to idle, the window rising to `toY` (screen points). */
  standUp(win: SeatWindow, toY: number): Promise<"done" | "lost">;
  /** End a running transition now, handing a seated clip back. */
  cancel(): void;
}

interface Ease {
  sit: boolean;
  win: SeatWindow | null;
  x: number;
  fromY: number;
  toY: number;
  elapsedMs: number;
  /** The seated clip a sit-down holds; null for a stand-up. */
  claim: MotionClaim | null;
  settle: (r: "done" | "lost") => void;
}

export function createSitter(deps: SitterDeps): Sitter {
  const { renderer } = deps;
  const doc = deps.doc ?? (typeof document === "undefined" ? null : document);
  let unsub: (() => void) | null = null;
  /** Bumped by every cancel and every new transition, so a stale one drops its plan. */
  let generation = 0;
  let ease: Ease | null = null;

  function cancel(): void {
    generation += 1;
    const e = ease;
    if (!e) return;
    ease = null;
    e.settle("lost");
    e.claim?.release();
  }

  // The renderer parks its rAF while hidden, so a transition left running would never
  // resolve and its caller would wait on it — lose it instead.
  const onVisibilityChange = (): void => {
    if (doc?.visibilityState === "hidden") cancel();
  };

  function step(dt: number): void {
    const e = ease;
    if (!e) return;
    e.elapsedMs += dt * 1000;
    const done = e.elapsedMs >= SEAT_EASE_MS;
    const y = done ? e.toY : e.fromY + (e.toY - e.fromY) * easeInOut(e.elapsedMs / SEAT_EASE_MS);
    void e.win
      ?.moveTo(e.x, y)
      .catch((err) => log.warn("move_failed", { degrade: true, error: String(err) }));
    if (done) {
      ease = null;
      e.settle("done");
    }
  }

  function startEase(
    sit: boolean,
    win: SeatWindow | null,
    from: { x: number; y: number },
    toY: number,
    claim: MotionClaim | null,
  ): Promise<"done" | "lost"> {
    log.debug("transition", { sit, fromY: Math.round(from.y), toY: Math.round(toY) });
    return new Promise((settle) => {
      ease = { sit, win, x: from.x, fromY: from.y, toY, elapsedMs: 0, claim, settle };
      // No tick runs while hidden and no visibilitychange will come: finish in one step.
      if (doc?.visibilityState === "hidden") step(SEAT_EASE_MS / 1000);
    });
  }

  return {
    start() {
      if (unsub) return;
      doc?.addEventListener("visibilitychange", onVisibilityChange);
      unsub = renderer.onTick(({ dt }) => step(dt));
    },
    stop() {
      cancel();
      unsub?.();
      unsub = null;
      doc?.removeEventListener("visibilitychange", onVisibilityChange);
    },
    async sitDown(target) {
      cancel();
      const startedAt = generation;
      // The seat sits this far above the feet while she stands; the window sinks by it.
      const footprint = target ? await deps.footprint() : null;
      if (generation !== startedAt) return "lost";
      const dropPx = target && footprint ? footprint.feet.y - footprint.seat.y : 0;
      const win = target && dropPx > 0 ? target.win : null;
      const from = win ? await win.frame() : { x: 0, y: 0 };
      if (generation !== startedAt) return "lost";
      const claim = renderer.playMotion({ id: PERCH_MOTION_ID, fade_ms: SEAT_EASE_MS });
      return startEase(true, win, from, from.y + dropPx, claim);
    },
    async standUp(win, toY) {
      cancel();
      const startedAt = generation;
      const from = await win.frame();
      if (generation !== startedAt) return "lost";
      renderer.playMotion(null);
      return startEase(false, win, from, toY, null);
    },
    cancel,
  };
}
