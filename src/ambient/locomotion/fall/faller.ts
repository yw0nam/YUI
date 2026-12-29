/**
 * Falling — a character left in mid-air drops to the first surface below her.
 *
 * Presentation only, no judgment: the client fires the fall, the backend decides
 * whether to say anything about it. The VRM stays at scene origin playing the
 * `falling` clip while a per-frame loop accelerates the OS window down to the surface
 * that catches her — a foreign window top with standing room, or the work-area floor —
 * then `landing` plays and the registry returns her to idle. The stack is re-read on the
 * perch poll cadence as she descends, so a window that slides in or out mid-fall counts.
 *
 * Anything else outranks the fall: a pickup, a pat, a backend turn's express motion all
 * keep the body, and the window keeps descending under them. The clip is best-effort and
 * only ever reclaimed from the ambient baseline, which is the one clip the descent loses
 * to itself — the drag-release envelopes return the body to it a pump into the descent.
 * Picking her up is what ends a fall, through cancel() on the drag start.
 *
 * Pure geometry/integration lives in the exported functions; createFaller owns the
 * frame hook, the async window reads and the window translation.
 */

import type { FallConfig } from "../../../config/validators/avatar/types";
import type { WindowRect } from "../../../contract";
import type { ReadFootprint } from "../../../io/window/geometry/footprint";
import { PERCH_POLL_MS, uncoveredSpan } from "../../../io/window/geometry/perch";
import {
  floorPx,
  monitorAtLogical,
  monitorWithFloorAt,
  type ScreenMonitor,
  type ScreenWindow,
} from "../../../io/window/geometry/screen-geometry";
import { createLogger } from "../../../logger";
import type { MotionClaim, Renderer } from "../../../renderer";
import { prefersReducedMotion } from "../../liveliness/tier1";
import { MAX_STEP_DT_S } from "../walk/walker";

const log = createLogger("faller");

/** Registry id of the looping descent clip. */
export const FALL_MOTION_ID = "falling";
/** Registry id of the touchdown clip. */
export const LAND_MOTION_ID = "landing";

/** Where a fall stops: a foreign window's top edge, or the work-area floor. */
export type LandingSurface =
  | { kind: "floor"; y: number }
  | { kind: "window"; y: number; target: WindowRect };

/** What the touchdown reports: how far she fell and what she came down on. */
interface FallLanding {
  heightPx: number;
  surface: LandingSurface;
  /** False for a snap: the seat still changes hands, but nothing fell worth announcing. */
  fell: boolean;
}

/**
 * The surface a fall from `x` stops on: the highest window top below the feet that she
 * could stand on, and the floor when none can be.
 *
 * A top qualifies when its uncovered stretch at `x` leaves `roomPx` of standing room
 * either side — which is also what rules out an x off the window's end or under a window
 * in front of it — and when the work area would not clamp her off the edge she landed on.
 * Ties go to the front-most window, and a top below the floor line is past the floor.
 */
export function pickLandingSurface(args: {
  /** Front-to-back, topmost first. */
  windows: WindowRect[];
  /** Global x (screen points) the feet fall down. */
  x: number;
  /** Global y of the feet anchor now. */
  feetY: number;
  floorY: number;
  roomPx: number;
  /** Highest window top she can stand on: the work-area top plus the feet offset. */
  minStandingTop: number;
}): LandingSurface {
  const { windows, x, feetY, floorY, roomPx, minStandingTop } = args;
  let best: { y: number; target: WindowRect } | null = null;
  for (const [index, candidate] of windows.entries()) {
    if (candidate.y <= feetY || candidate.y >= floorY) continue;
    if (candidate.y < minStandingTop) continue;
    if (best !== null && candidate.y >= best.y) continue;
    const span = uncoveredSpan(windows, index, x);
    if (x - roomPx < span.left || x + roomPx > span.right) continue;
    best = { y: candidate.y, target: candidate };
  }
  return best === null ? { kind: "floor", y: floorY } : { kind: "window", ...best };
}

/** What a drop resolves to: nothing to do, a silent snap, or a fall. */
type FallPlan =
  | { kind: "none" }
  | { kind: "snap"; toY: number; heightPx: number }
  | { kind: "fall"; toY: number; heightPx: number };

/**
 * One drop: how far the feet are above the surface below decides between nothing, a snap
 * and a fall. Feet hanging below the surface snap back up onto it. All arguments and
 * results are screen points; `toY` is the window y that grounds the feet.
 */
export function planFall(args: {
  /** Window origin y. */
  windowY: number;
  /** Global y of the feet anchor. */
  feetY: number;
  /** Global y of the surface that catches the fall. */
  surfaceY: number;
  /** On-screen character height — the min-drop threshold scales with the framing. */
  charHpx: number;
  cfg: FallConfig;
  tolerancePx: number;
}): FallPlan {
  const { windowY, feetY, surfaceY, charHpx, cfg, tolerancePx } = args;
  const drop = surfaceY - feetY;
  if (Math.abs(drop) <= tolerancePx) return { kind: "none" };
  const toY = windowY + drop;
  const kind = drop < charHpx * cfg.min_drop_frac ? "snap" : "fall";
  return { kind, toY, heightPx: drop };
}

/** A descent in flight: where it is, how fast, and where it stops. */
interface FallState {
  y: number;
  v: number;
  toY: number;
}

/** One dt of gravity, capped at the terminal velocity and clamped at the floor. */
export function stepFall(
  state: FallState,
  dt: number,
  cfg: FallConfig,
): { y: number; v: number; landed: boolean } {
  const v = Math.min(state.v + cfg.gravity_px_s2 * dt, cfg.max_speed_px_s);
  const y = state.y + v * dt;
  return y >= state.toY ? { y: state.toY, v, landed: true } : { y, v, landed: false };
}

export interface FallerDeps {
  renderer: Pick<Renderer, "onTick" | "playMotion" | "getCurrentMotion">;
  getWindow(): Pick<ScreenWindow, "frame" | "moveTo">;
  /** Where she is on screen, in screen points. */
  footprint: ReadFootprint;
  listMonitors(): Promise<ScreenMonitor[]>;
  /** Foreign windows, front-to-back — re-read on the poll cadence while she descends. */
  listWindows(): Promise<WindowRect[]>;
  getConfig(): FallConfig;
  /** How far the feet may sit from the floor and still count as grounded (screen points). */
  getFloorTolerancePx(): number;
  /** Defaults to the OS setting; injected in tests. */
  reducedMotion?: () => boolean;
  /** Injectable clock for the cue cooldown; defaults to Date.now. */
  now?: () => number;
  /** The descent began — the hit test follows the moving window. */
  onStart(): void;
  /** Touchdown, carrying the height fallen in screen points and the surface she is on. */
  onLand(landing: FallLanding): void;
  /** Touchdown outside the cue cooldown — the speech candidate the backend judges; byUser says the drop followed the user's own drag release. */
  onCue(heightPx: number, byUser: boolean, surface: LandingSurface): void;
  /** The descent landed, was cancelled, or lost the clip. */
  onEnd(): void;
}

export interface DropOptions {
  /**
   * A release whose feet hang just below the floor line of a monitor above them — within
   * the snap threshold — lands on that line rather than falling down the monitor below.
   * Off by default: a step-off standing exactly on the seam falls through it.
   */
  landOnSeam?: boolean;
  /** The drop follows the user's own drag release. */
  byUser?: boolean;
  /** The caller already gave a turn: the touchdown is reported, but no speech cue is offered. */
  suppressCue?: boolean;
  /**
   * Put her on the floor line where she stands, as at launch: no fall clip, no window top
   * to catch her, no landing report. Nothing fell, so there is nothing to tell the backend.
   */
  place?: boolean;
}

/**
 * The monitor a fall happens on: the one under the feet, or with `landOnSeam` the monitor
 * whose floor line the feet hang just below, when there is one over them. Feet under no
 * monitor that stand on the bottom edge of one are on that one.
 */
function pickFallMonitor(args: {
  monitors: ScreenMonitor[];
  /** Screen points of the feet. */
  feetX: number;
  feetY: number;
  /** How far below a floor line the feet may hang and still land on it (screen points). */
  seamSnapPx: number | null;
  /** How far past a screen's bottom edge feet standing on its floor may read (screen points). */
  groundedPx: number;
}): ScreenMonitor | null {
  const { monitors, feetX, feetY, seamSnapPx, groundedPx } = args;
  if (seamSnapPx !== null) {
    const above = monitorWithFloorAt(
      monitors,
      { x: feetX, y: feetY },
      (below) => below > 0 && below <= seamSnapPx,
    );
    if (above) return above;
  }
  // A floor line on the screen's bottom edge lies one past the monitor's bounds.
  return (
    monitorAtLogical(monitors, feetX, feetY) ??
    monitorAtLogical(monitors, feetX, feetY - groundedPx)
  );
}

export interface Faller {
  /**
   * Drop from where the character hangs. Ignored while a fall is already running. Settles true
   * when she was put on a surface or found standing on one, false when the drop was ignored,
   * skipped or cancelled, and false for a fall (its landing is reported through `onLand`).
   */
  drop(opts?: DropOptions): Promise<boolean>;
  /** End a running fall now. */
  cancel(): void;
  stop(): void;
}

/** A descent in flight and everything the surface refresh re-decides it against. */
interface Fall {
  x: number;
  y: number;
  v: number;
  toY: number;
  cfg: FallConfig;
  win: Pick<ScreenWindow, "frame" | "moveTo">;
  /** Feet offset inside the mover window, points. */
  anchorY: number;
  /** Global x the feet fall down, screen points. */
  feetX: number;
  /** Global y the feet left, screen points — the height fallen is measured from it. */
  startFeetY: number;
  floorY: number;
  /** Standing room a window top needs either side of her, null when the width is unreadable. */
  roomPx: number | null;
  minStandingTop: number;
  surface: LandingSurface;
  /** The drop followed the user's own drag release. */
  byUser: boolean;
  /** No speech cue on touchdown: the caller already gave a turn. */
  suppressCue: boolean;
  /** Seconds since the last stack read, against the poll cadence. */
  sinceReadS: number;
  /** A stack read is out; the next cadence tick leaves it alone. */
  reading: boolean;
  /** The fall clip she holds, or null while the pickup clip still holds the body. */
  claim: MotionClaim | null;
  /** Resolves the drop call when this fall leaves the frame loop. */
  settle: () => void;
}

/** How a surface reads in a log line. */
function surfaceLabel(surface: LandingSurface): string {
  return surface.kind === "floor" ? "floor" : `window:${surface.target.windowNumber}`;
}

/** Whether two picks name the same edge in the same place. */
function sameSurface(a: LandingSurface, b: LandingSurface): boolean {
  if (a.kind !== b.kind || a.y !== b.y) return false;
  return (
    a.kind === "floor" || b.kind === "floor" || a.target.windowNumber === b.target.windowNumber
  );
}

export function createFaller(deps: FallerDeps): Faller {
  const { renderer } = deps;
  const now = deps.now ?? Date.now;
  const reducedMotion = deps.reducedMotion ?? prefersReducedMotion;

  let unsub: (() => void) | null = null;
  /** Live descent; every position is in screen points. */
  let fall: Fall | null = null;
  /** True while the async drop-time reads are in flight. */
  let starting = false;
  /** Generation the start in flight began at; a cancel bumps it, so the next drop waits that start out. */
  let startGeneration = 0;
  /** Resolves when the start in flight returns, whatever it came to. */
  let startDone: Promise<void> | null = null;
  /** Bumped by every cancel/stop so an in-flight begin() drops its plan. */
  let generation = 0;
  let stopped = false;
  let lastCueAtMs = Number.NEGATIVE_INFINITY;

  /**
   * Report the touchdown: the signal always, the speech candidate on its own cooldown and
   * only for a drop long enough to have been a fall.
   */
  function reportLanding(
    heightPx: number,
    surface: LandingSurface,
    fell: boolean,
    byUser: boolean,
    suppressCue: boolean,
  ): void {
    log.info("fall_landed", {
      landed_on: surface.kind,
      windowNumber: surface.kind === "window" ? surface.target.windowNumber : null,
      heightPx: Math.round(heightPx),
      fell,
    });
    deps.onLand({ heightPx, surface, fell });
    if (!fell || suppressCue) return;
    const t = now();
    if (t - lastCueAtMs < deps.getConfig().cue_cooldown_ms) return;
    lastCueAtMs = t;
    deps.onCue(heightPx, byUser, surface);
  }

  /** Drop the descent and its frame hook; false when none was running. */
  function clear(): boolean {
    generation += 1;
    if (!fall) return false;
    const settle = fall.settle;
    fall = null;
    unsub?.();
    unsub = null;
    settle();
    return true;
  }

  /** End the descent short of the floor. Leaves the clip alone when something else took it. */
  function endFall(): void {
    const claim = fall?.claim ?? null;
    if (!clear()) return;
    claim?.release();
    deps.onEnd();
  }

  /**
   * Re-pick the surface under the descent on the poll cadence. One read at a time, and a
   * result that outlives its fall is dropped. A surface that moved away simply stops
   * catching her; the fall carries on to the next one or the floor.
   */
  function refreshSurface(s: Fall, dt: number): void {
    const roomPx = s.roomPx;
    if (roomPx === null) return;
    s.sinceReadS += dt;
    if (s.sinceReadS * 1000 < PERCH_POLL_MS || s.reading) return;
    s.sinceReadS = 0;
    s.reading = true;
    const startedAt = generation;
    void deps
      .listWindows()
      .then((windows) => {
        if (generation !== startedAt || fall !== s) return;
        const next = pickLandingSurface({
          windows,
          x: s.feetX,
          feetY: s.y + s.anchorY,
          floorY: s.floorY,
          roomPx,
          minStandingTop: s.minStandingTop,
        });
        if (sameSurface(next, s.surface)) return;
        log.debug("fall_retarget", { from: surfaceLabel(s.surface), to: surfaceLabel(next) });
        s.surface = next;
        s.toY = next.y - s.anchorY;
      })
      .catch((err) => log.warn("surface_read_failed", { degrade: true, error: String(err) }))
      .finally(() => {
        s.reading = false;
      });
  }

  /** One frame of descent. Only the ambient baseline hands the clip back. */
  function step(dt: number): void {
    const s = fall;
    if (!s) return;
    if (!s.claim?.isActive() && renderer.getCurrentMotion()?.kind === "ambient") {
      const reclaimed = renderer.playMotion({ id: FALL_MOTION_ID });
      if (reclaimed) s.claim = reclaimed;
    }
    refreshSurface(s, dt);
    const next = stepFall(s, Math.min(dt, MAX_STEP_DT_S), s.cfg);
    s.y = next.y;
    s.v = next.v;
    void s.win
      .moveTo(s.x, s.y)
      .catch((err) => log.warn("move_failed", { degrade: true, error: String(err) }));
    if (!next.landed) return;
    const surface = s.surface;
    const heightPx = surface.y - s.startFeetY;
    clear();
    renderer.playMotion({ id: LAND_MOTION_ID });
    reportLanding(heightPx, surface, true, s.byUser, s.suppressCue);
    deps.onEnd();
  }

  /** What a drop's setup came to: a fall under way, her put on a surface, or nothing done. */
  type Begun = "falling" | "settled" | "skipped";

  async function begin(settle: () => void, opts: DropOptions): Promise<Begun> {
    const startedAt = generation;
    const cfg = deps.getConfig();
    // Her feet, body and seat in screen points; a body the renderer cannot read ends the drop.
    const footprint = await deps.footprint();
    if (stopped || generation !== startedAt) return "skipped";
    if (!footprint) return "skipped";
    const win = deps.getWindow();
    // A place reads no window stack, so only the floor is in play.
    const roomPx = opts.place ? null : cfg.land_room_frac * footprint.box.width;
    const [frame, monitors, windows] = await Promise.all([
      win.frame(),
      deps.listMonitors(),
      roomPx === null ? Promise.resolve([]) : deps.listWindows(),
    ]);
    if (stopped || generation !== startedAt) return "skipped";
    const feetX = footprint.feet.x;
    const feetY = footprint.feet.y;
    // The feet are what stands on a surface, and a window straddling a screen edge has its
    // origin off every monitor while the character is fully on one.
    const monitor = pickFallMonitor({
      monitors,
      feetX,
      feetY,
      seamSnapPx: opts.landOnSeam ? footprint.box.height * cfg.min_drop_frac : null,
      groundedPx: deps.getFloorTolerancePx(),
    });
    if (!monitor) {
      log.warn("fall_skipped", {
        reason: "no_monitor",
        x: Math.round(feetX),
        y: Math.round(feetY),
      });
      return "skipped";
    }
    const floorY = floorPx(monitor);
    const minStandingTop = monitor.workArea.y + (feetY - frame.y);
    const surface = pickLandingSurface({
      windows,
      x: feetX,
      feetY,
      floorY,
      roomPx: roomPx ?? 0,
      minStandingTop,
    });
    const plan = planFall({
      windowY: frame.y,
      feetY,
      surfaceY: surface.y,
      charHpx: footprint.box.height,
      cfg,
      tolerancePx: deps.getFloorTolerancePx(),
    });
    if (plan.kind === "none") return "settled";
    log.debug("fall_surface", {
      kind: surface.kind,
      windowNumber: surface.kind === "window" ? surface.target.windowNumber : null,
      toY: Math.round(plan.toY),
    });
    // A drop too short to read as a fall, or a user who asked for no motion: land her there.
    // A window top still owes the hand-off that puts her back on a perch.
    if (opts.place || plan.kind === "snap" || reducedMotion()) {
      await win.moveTo(frame.x, plan.toY);
      if (!opts.place && (plan.kind === "fall" || surface.kind === "window")) {
        reportLanding(
          plan.heightPx,
          surface,
          plan.kind === "fall",
          opts.byUser ?? false,
          opts.suppressCue ?? false,
        );
      }
      return "settled";
    }
    // The pickup clip may still hold the body this early after the release; the descent
    // starts anyway and step() takes the clip once the body is back on the baseline.
    const claim = renderer.playMotion({ id: FALL_MOTION_ID });
    fall = {
      x: frame.x,
      y: frame.y,
      v: 0,
      toY: plan.toY,
      win,
      anchorY: feetY - frame.y,
      feetX,
      startFeetY: feetY,
      floorY,
      roomPx,
      minStandingTop,
      surface,
      byUser: opts.byUser ?? false,
      suppressCue: opts.suppressCue ?? false,
      sinceReadS: 0,
      reading: false,
      claim,
      settle,
      cfg,
    };
    unsub = renderer.onTick((ctx) => step(ctx.dt));
    deps.onStart();
    return "falling";
  }

  return {
    async drop(opts = {}) {
      if (starting && generation !== startGeneration) {
        const awaitedAt = generation;
        await startDone;
        if (generation !== awaitedAt) return false;
      }
      if (stopped || fall || starting) return false;
      let settle!: () => void;
      const done = new Promise<void>((resolve) => {
        settle = resolve;
      });
      starting = true;
      startGeneration = generation;
      let finishStart!: () => void;
      startDone = new Promise<void>((resolve) => {
        finishStart = resolve;
      });
      let begun: Begun = "skipped";
      try {
        begun = await begin(settle, opts);
        if (begun !== "falling") settle();
      } catch (err) {
        log.warn("fall_start_failed", { degrade: true, error: String(err) });
        settle();
      } finally {
        starting = false;
        finishStart();
      }
      await done;
      return begun === "settled";
    },
    cancel() {
      endFall();
    },
    stop() {
      stopped = true;
      endFall();
    },
  };
}
