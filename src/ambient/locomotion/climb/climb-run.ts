/** A climb's lifecycle: its current run, travel, fall state, generation and release wait. */

import type { ScreenWindow } from "../../../io/window/geometry/screen-geometry";
import type { Travel } from "../../../io/window/geometry/travel-frame";
import type { Renderer } from "../../../renderer";
import type { createLegRunner } from "../clip-leg";
import type { ClimbTarget } from "./climb-geometry";

/** Yaw ease (ms), run concurrently with the motion crossfade at both ends of a climb. */
export const CLIMB_YAW_EASE_MS = 400;
/** How long a descent waits for the released perch to clear before giving up (ms). */
const RELEASE_WAIT_MS = 1000;

/** What a running sequence was planned against; absent between sequences. */
export interface ClimbRun {
  direction: "up" | "down";
  target: ClimbTarget;
  /** Character height and floor line the sequence was planned against. */
  charHpx: number;
  floorY: number;
  /** The wall the sequence measures itself against. */
  geo: { side: "left" | "right"; edgeX: number; topY: number };
}

export interface ClimbRunHandle {
  /** Lets captures taken from now on stay alive until a close or a cancel. */
  open(): void;
  /** Stops every capture from reporting alive, current ones included. */
  close(): void;
  /** Returns an alive check bound to the current generation. */
  capture(): () => boolean;
  begin(run: ClimbRun): void;
  current(): ClimbRun | null;
  /** Ends the sequence where it stands; idempotent, so a cancel and its unwind share it. */
  end(): void;
  /** Keeps the travel and returns its window; ends it and returns null when no longer alive. */
  adoptTravel(travel: Travel, alive: () => boolean): ScreenWindow | null;
  /** Records whether a faller drop is in flight. */
  setFalling(on: boolean): void;
  /** Whether a run exists and no fall is in flight. */
  isHanging(): boolean;
  /** Waits for a released perch to clear, or resolves true at once when none is held. */
  awaitRelease(): Promise<boolean>;
  /** Stores the frame time, then settles a pending release wait on a cleared perch or its deadline. */
  step(nowMs: number): void;
  /** Raises the generation and ends the run where it stands. */
  cancel(): void;
}

interface ClimbRunDeps {
  renderer: Pick<Renderer, "setBodyYaw" | "isPerched">;
  legs: ReturnType<typeof createLegRunner>;
  sitter: { cancel(): void };
  faller: { cancel(): void };
  walker: { cancel(): void };
  onEnd(direction: "up" | "down"): void;
}

export function createClimbRun(deps: ClimbRunDeps): ClimbRunHandle {
  const { renderer, legs } = deps;
  let stopped = true;
  /** Bumped by every cancel/stop so an in-flight sequence drops its plan. */
  let generation = 0;
  let run: ClimbRun | null = null;
  /** Parks the real window for a running monitor-wall climb; null the rest of the time. */
  let travel: Travel | null = null;
  let fallInFlight = false;
  let nowMs = 0;
  /** A descent waiting for the perch it released to actually clear. */
  let releaseWait: { until: number; settle: (cleared: boolean) => void } | null = null;

  function begin(next: ClimbRun): void {
    run = next;
  }

  function current(): ClimbRun | null {
    return run;
  }

  function open(): void {
    stopped = false;
  }

  function close(): void {
    stopped = true;
  }

  function capture(): () => boolean {
    const startedAt = generation;
    return () => !stopped && generation === startedAt;
  }

  /** End the sequence where it stands. Idempotent — a cancel and its unwind share it. */
  function end(): void {
    const ended = run;
    run = null;
    if (!ended) return;
    const dir = ended.direction;
    fallInFlight = false;
    // A looping wall clip never ends by itself, and some exits play nothing after it —
    // the faller's silent snap, a drop the hang covered whole. Hand the body back, and
    // leave a finishing oneshot to return to the baseline on its own.
    legs.releaseClaim({ loopingOnly: true });
    renderer.setBodyYaw(0, CLIMB_YAW_EASE_MS);
    if (travel) {
      const t = travel;
      travel = null;
      void t.end();
    }
    deps.onEnd(dir);
  }

  function settleReleaseWait(cleared: boolean): void {
    const w = releaseWait;
    if (!w) return;
    releaseWait = null;
    w.settle(cleared);
  }

  /**
   * A held perch drops every non-state clip, so a descent cannot walk until the exit it
   * pushed has come back around through the dispatcher.
   */
  function awaitRelease(): Promise<boolean> {
    if (!renderer.isPerched()) return Promise.resolve(true);
    return new Promise((settle) => {
      releaseWait = { until: nowMs + RELEASE_WAIT_MS, settle };
    });
  }

  function step(now: number): void {
    nowMs = now;
    if (!releaseWait) return;
    if (!renderer.isPerched()) settleReleaseWait(true);
    else if (now >= releaseWait.until) settleReleaseWait(false);
  }

  function adoptTravel(t: Travel, alive: () => boolean): ScreenWindow | null {
    if (!alive()) {
      void t.end();
      return null;
    }
    travel = t;
    return t.win;
  }

  function setFalling(on: boolean): void {
    fallInFlight = on;
  }

  function isHanging(): boolean {
    return run !== null && !fallInFlight;
  }

  function cancel(): void {
    generation += 1;
    legs.finish("lost");
    // The sitter is shared: only a climb of our own has a transition to cut short.
    if (run !== null) deps.sitter.cancel();
    settleReleaseWait(false);
    if (fallInFlight) deps.faller.cancel();
    legs.releaseClaim();
    deps.walker.cancel();
    end();
  }

  return {
    open,
    close,
    capture,
    begin,
    current,
    end,
    adoptTravel,
    setFalling,
    isHanging,
    awaitRelease,
    step,
    cancel,
  };
}
