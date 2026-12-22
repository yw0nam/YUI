/**
 * Climbing — the character occasionally scales a foreign window, sits on its top edge
 * for a while, then climbs back down.
 *
 * Presentation only, no judgment: the climb is a client-scheduled ambient cue and the
 * backend only ever sees the posture it produces. The VRM stays at scene origin playing
 * the in-place climb clips while a per-frame loop translates the OS window along the
 * chosen wall; speeds come from each clip's own displacement through the renderer's
 * world↔px projection, so the hands never slide at any window size or scale factor.
 *
 * A climb is: walk to the wall → face it → `climb_up` up the wall → `climb_up_done`
 * over the ledge → sit. A climb-origin sit later descends by releasing the perch, walking
 * to the nearer edge, facing the wall, and playing `climb_down` then
 * `climb_down_landing`. A window whose bottom hangs above the floor hands the last stretch
 * to the faller.
 *
 * Ownership is user > agent > ambient, but only a pickup or an agent move cancels: an
 * express clip taking the body holds the window where it is and the climb clip is
 * reclaimed once the ambient baseline returns. The target window is re-checked while the
 * sequence runs; losing it drops the character rather than stranding her on a wall.
 *
 * Pure planning/geometry lives in climb-geometry.ts, the async window reads in
 * climb-survey.ts, a climb's lifecycle in climb-run.ts, and the sequences in
 * climb-sequences.ts; createClimber owns the two timers and the per-frame translation.
 */

import type { DescentEdge } from "../../../io/window/geometry/screen-geometry";
import { createLogger } from "../../../logger";
import { prefersReducedMotion } from "../../liveliness/tier1";
import { createLegRunner } from "../clip-leg";
import { climbGeometrySample, climbTargetLost, nextClimbDelay, nextDwell } from "./climb-geometry";
import { createClimbRun } from "./climb-run";
import {
  type ClimbContext,
  type ClimberDeps,
  climbDown,
  climbUp,
  descendMonitor,
} from "./climb-sequences";

export type { ClimberDeps } from "./climb-sequences";
export {
  CLIMB_DOWN_LANDING_MOTION_ID,
  CLIMB_DOWN_MOTION_ID,
  CLIMB_UP_DONE_MOTION_ID,
  CLIMB_UP_MOTION_ID,
  CLIMB_YAW_EASE_MS,
  CLIMB_YAW_RAD,
  PULL_HANDOFF_S,
} from "./climb-sequences";

const log = createLogger("climber");

/** Cadence (ms) of the target re-check while a sequence runs. */
const TARGET_WATCH_MS = 700;
/** Cadence (ms) of the diagnostic geometry sample while a leg runs. */
const GEOMETRY_LOG_MS = 500;

export interface Climber {
  /** Register the frame hook and arm the first interval. */
  start(): void;
  /** End a running climb now, leaving the character where she hangs. */
  cancel(): void;
  /** Descend from an upper monitor onto the lower monitor at this edge. */
  descend(edge: DescentEdge): Promise<void>;
  /** Off takes her off the wall and stops scheduling; on starts scheduling again. */
  setEnabled(enabled: boolean): void;
  stop(): void;
}

export function createClimber(deps: ClimberDeps): Climber {
  const { renderer } = deps;
  const rng = deps.rng ?? Math.random;
  const reducedMotion = deps.reducedMotion ?? prefersReducedMotion;
  const doc = deps.doc ?? (typeof document === "undefined" ? null : document);

  let unsub: (() => void) | null = null;
  /** A sequence is between onStart and onEnd. */
  let running = false;
  /** Frame-clock deadlines (ms); negative = needs arming. */
  let nextUpAtMs = -1;
  let dwellAtMs = -1;
  let nextWatchAtMs = -1;
  let nextGeoAtMs = -1;
  let watching = false;
  let nowMs = 0;
  /** The window legs, each paced by its wall clip. */
  const legs = createLegRunner({ renderer });
  const run = createClimbRun({
    renderer,
    legs,
    sitter: deps.sitter,
    faller: deps.faller,
    walker: deps.walker,
    onEnd: deps.onEnd,
  });

  function resetDeadlines(): void {
    nextUpAtMs = -1;
    dwellAtMs = -1;
  }

  // The renderer parks its rAF while hidden, so a climb left running would strand her
  // on the wall — take her off it the same way a lost target does.
  const onVisibilityChange = (): void => {
    if (doc?.visibilityState !== "hidden") return;
    const hanging = run.isHanging();
    run.cancel(resetDeadlines);
    if (hanging) void deps.faller.drop();
  };

  /**
   * Sample where the hands and feet actually sit against the climbed edge. Diagnostic
   * only: the stand-off distance is tuned from these numbers, nothing reads them back.
   */
  function logGeometry(phase: string, win: { x: number; y: number }): void {
    const g = run.current()?.geo;
    if (!g) return;
    void deps
      .footprint()
      .then((footprint) => {
        const hands = renderer.getHandAnchors();
        if (!footprint || !hands) return;
        log.debug(
          "climb.geometry",
          climbGeometrySample({
            phase,
            side: g.side,
            edgeX: g.edgeX,
            topY: g.topY,
            win,
            feet: footprint.feet,
            hands,
            hipsY: renderer.getTapPoints()?.hips?.y ?? footprint.feet.y - win.y,
            clipT: renderer.getCurrentMotionTime(),
            charHpx: footprint.box.height,
          }),
        );
      })
      .catch(() => {});
  }

  const climbCtx: ClimbContext = {
    deps: { ...deps, rng, reducedMotion },
    legs,
    run,
    log,
    logGeometry,
  };

  function launch(start: () => Promise<void>): Promise<void> {
    running = true;
    nextWatchAtMs = nowMs + TARGET_WATCH_MS;
    nextGeoAtMs = nowMs;
    return start()
      .catch((err) => log.warn("climb_failed", { degrade: true, error: String(err) }))
      .finally(() => {
        running = false;
      });
  }

  /** Re-read the stack while the character is committed to a wall she cannot see. */
  function pumpWatch(): void {
    // A monitor wall can never be lost, so there is nothing worth polling the stack for.
    const current = run.current();
    if (!current || current.target.kind === "monitor" || watching || nowMs < nextWatchAtMs) return;
    nextWatchAtMs = nowMs + TARGET_WATCH_MS;
    watching = true;
    const alive = run.capture();
    void deps
      .listWindows()
      .then((windows) => {
        const active = run.current();
        if (!alive() || !active) return;
        const lost = climbTargetLost({
          windows,
          target: active.target,
          charHpx: active.charHpx,
          floor: active.floorY,
          cfg: deps.getConfig(),
          direction: active.direction,
        });
        if (!lost) return;
        const { target } = active;
        log.debug("target.lost", { kind: target.kind, side: target.side, edgeX: target.edgeX });
        run.cancel(resetDeadlines);
        void deps.faller.drop();
      })
      .catch((err) => log.warn("target_watch_failed", { degrade: true, error: String(err) }))
      .finally(() => {
        watching = false;
      });
  }

  function tick(ctx: { dt: number; elapsed: number }): void {
    nowMs = ctx.elapsed * 1000;
    run.setNow(nowMs);
    legs.step(ctx.dt);
    const leg = legs.current();
    if (leg && nowMs >= nextGeoAtMs) {
      nextGeoAtMs = nowMs + GEOMETRY_LOG_MS;
      logGeometry(leg.phase, { x: leg.x, y: leg.y });
    }
    run.stepReleaseWait(nowMs);
    if (running) {
      pumpWatch();
      return;
    }
    // The dwell belongs to a climb-origin sit; the interval belongs to the floor.
    if (renderer.isPerched()) {
      nextUpAtMs = -1;
      if (deps.dropSource.armedSit()?.origin !== "adopt") {
        dwellAtMs = -1;
        return;
      }
      if (dwellAtMs < 0) {
        dwellAtMs = nowMs + nextDwell(deps.getConfig(), rng);
        return;
      }
      if (nowMs < dwellAtMs) return;
      dwellAtMs = -1;
      void launch(() => climbDown(climbCtx));
      return;
    }
    dwellAtMs = -1;
    if (nextUpAtMs < 0) {
      nextUpAtMs = nowMs + nextClimbDelay(deps.getConfig(), rng);
      return;
    }
    if (nowMs < nextUpAtMs) return;
    nextUpAtMs = nowMs + nextClimbDelay(deps.getConfig(), rng);
    void launch(() => climbUp(climbCtx));
  }

  const handle: Climber = {
    start() {
      if (unsub) return;
      run.open();
      nextUpAtMs = -1;
      dwellAtMs = -1;
      doc?.addEventListener("visibilitychange", onVisibilityChange);
      unsub = renderer.onTick(tick);
    },
    cancel() {
      run.cancel(resetDeadlines);
    },
    descend(edge) {
      if (running) return Promise.resolve();
      return launch(() => descendMonitor(climbCtx, edge));
    },
    setEnabled(enabled) {
      if (enabled) {
        handle.start();
        return;
      }
      // Switching off while she hangs strands her on the wall — take her off it.
      const hanging = run.isHanging();
      handle.stop();
      if (hanging) void deps.faller.drop();
    },
    stop() {
      run.close();
      run.cancel(resetDeadlines);
      unsub?.();
      unsub = null;
      doc?.removeEventListener("visibilitychange", onVisibilityChange);
    },
  };
  return handle;
}
