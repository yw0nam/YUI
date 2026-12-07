/**
 * Ambient floor walking — the character occasionally strolls left/right along the
 * bottom of the current monitor's work area.
 *
 * Presentation only, no judgment: a stroll is a client-scheduled ambient cue. The VRM
 * stays at scene origin playing the in-place `walk` clip while a per-frame loop
 * translates the OS window along the floor line, and the root yaws toward the travel
 * direction. Speed is derived from the clip's own ground speed through the renderer's
 * world↔px projection, so the feet never slide at any window size or scale factor.
 *
 * Ownership is user > agent > ambient: a drag, an agent command, a perch placement,
 * reduced motion, or any higher-priority motion taking the clip ends the stroll at once.
 * A backend turn is not an owner: the stroll walks on through thinking, filler and the
 * response speech, and stops only when a response motion takes the clip.
 *
 * The same machinery serves `walkTo`, a directed walk to a given x that skips the interval
 * and the floor gate: the caller vouches for the surface and reports its own posture, so
 * one call walks the floor and a foreign window's top edge alike.
 *
 * Pure scheduling/geometry lives in the exported functions; createWalker owns the timer,
 * the async window reads, and the per-frame translation.
 */

import type { DescendConfig, WalkConfig } from "../../../config/validators/avatar/types";
import type { MotionKind, ScreenPoint } from "../../../contract";
import type { ReadFootprint } from "../../../io/window/geometry/footprint";
import {
  clampToFloorSegments,
  clampToWorkArea,
  type DescentEdge,
  descentEdges,
  edgeAtSegmentEnd,
  floorPx,
  floorSegments,
  monitorAtLogical,
  type ScreenMonitor,
  type ScreenWindow,
} from "../../../io/window/geometry/screen-geometry";
import type { Travel } from "../../../io/window/geometry/travel-frame";
import { createLogger } from "../../../logger";
import type { Renderer } from "../../../renderer";
import { type Rng, randRange } from "../../liveliness/cues";
import { prefersReducedMotion } from "../../liveliness/tier1";

const log = createLogger("walker");

/** Registry id of the in-place walk clip. */
export const WALK_MOTION_ID = "walk";
/** Registry id of the turn-in-flight loop — a body a stroll may take. */
const THINKING_MOTION_ID = "thinking";
/** Registry id of the free turn-in-flight stand-in, when the purchased clip is absent. */
const THINKING_FREE_MOTION_ID = "thinking_free";
/** Mixamo "Walking" advances this far per cycle at playback rate 1.0. */
const WALK_METRES_PER_CYCLE = 1.34;
/** Root yaw (rad) toward the travel direction — a quarter turn off camera-facing. */
export const WALK_YAW_RAD = Math.PI / 2;
/** Yaw ease (ms), run concurrently with the motion crossfade at both ends of a stroll. */
export const WALK_YAW_EASE_MS = 400;
/** Frame-delta cap (s) — an idle-throttled or backgrounded gap must not teleport the window. */
export const MAX_STEP_DT_S = 0.1;

/** Delay (ms) until the next stroll attempt. */
export function nextWalkDelay(cfg: WalkConfig, rng: Rng = Math.random): number {
  return randRange(cfg.interval_min_ms, cfg.interval_max_ms, rng);
}

/** Ground speed (px/s) of the walk clip: one stride per loop of the clip's own cycle. */
export function walkSpeedPxPerSec(pxPerMetre: number, cycleS: number): number {
  return (pxPerMetre * WALK_METRES_PER_CYCLE) / cycleS;
}

/** Whether the character's feet rest on the work-area bottom, within tolerance. */
export function onFloor(feetPx: number, floorPx: number, tolerancePx: number): boolean {
  return Math.abs(feetPx - floorPx) <= tolerancePx;
}

/** Everything that can keep a stroll from starting, sampled at fire time. */
interface WalkGateState {
  /** The feet, not the window bottom — the framing margin leaves headroom under the model. */
  onFloor: boolean;
  perched: boolean;
  peeking: boolean;
  dragging: boolean;
  /** Whether the body is free to take the walk clip — the caller decides what counts as free. */
  bodyFree: boolean;
  reducedMotion: boolean;
}

/** The body decides, not the pipeline: a turn in flight or speech playing is not a gate. */
export function canStartStroll(s: WalkGateState): boolean {
  return s.onFloor && !s.perched && !s.peeking && !s.dragging && s.bodyFree && !s.reducedMotion;
}

interface StrollPlan {
  /** Window left edge at the destination, clamped into the work area. */
  toX: number;
  /** -1 travels left, 1 travels right. */
  direction: -1 | 1;
}

/**
 * One stroll: a random direction and distance, clamped to the work area.
 * All arguments and results are screen points. null when the drawn direction leaves no room.
 */
export function planStroll(args: {
  x: number;
  width: number;
  workX: number;
  workWidth: number;
  cfg: WalkConfig;
  rng?: Rng;
}): StrollPlan | null {
  const { x, width, workX, workWidth, cfg } = args;
  const rng = args.rng ?? Math.random;
  const distance = randRange(cfg.distance_min_px, cfg.distance_max_px, rng);
  const drawnDirection: -1 | 1 = rng() < 0.5 ? -1 : 1;
  if (width > workWidth) return null;
  const toX = clampToWorkArea(x + drawnDirection * distance, 0, width, 0, workX, 0, workWidth, 0).x;
  // The clamp can pull the destination past the drawn direction — starting inside a
  // cut-out, for instance — so the reported direction is the actual travel, not the draw.
  return toX === x ? null : { toX, direction: toX > x ? 1 : -1 };
}

/** Window x after one dt step toward the destination, never past it. */
export function advanceX(x: number, toX: number, speedPxPerSec: number, dt: number): number {
  const remaining = toX - x;
  const step = speedPxPerSec * dt;
  return Math.abs(remaining) <= step ? toX : x + Math.sign(remaining) * step;
}

/**
 * The segment containing x, else the one whose nearer edge sits closest to it, paired
 * with that distance — 0 when x already sits inside it.
 */
function nearestSegment(
  segments: Array<{ left: number; right: number }>,
  x: number,
): { seg: { left: number; right: number }; distance: number } | null {
  let best: { left: number; right: number } | null = null;
  let bestDist = Infinity;
  for (const seg of segments) {
    const dist = x < seg.left ? seg.left - x : x > seg.right ? x - seg.right : 0;
    if (dist < bestDist) {
      bestDist = dist;
      best = seg;
    }
  }
  return best ? { seg: best, distance: bestDist } : null;
}

/**
 * The floor segments a stroll may use: wide enough for even the shortest stroll
 * distance, so a sliver too narrow to plan a move in never wins `nearestSegment` on raw
 * proximity alone. Shared by the ambient stroll and a directed `walkTo`'s own clamp.
 */
function usableFloorSegments(
  monitors: ScreenMonitor[],
  monitor: ScreenMonitor,
  body: { left: number; width: number },
  windowWidth: number,
  hangPx: number,
  cfg: WalkConfig,
): Array<{ left: number; right: number }> {
  return floorSegments(monitors, monitor, body, windowWidth, hangPx).filter(
    (s) => s.right - s.left >= cfg.distance_min_px,
  );
}

/** The monitor whose floor line her feet stand on within `tolerancePx`, else the one whose bounds contain them. */
function monitorUnderFeet(
  monitors: ScreenMonitor[],
  feet: ScreenPoint,
  tolerancePx: number,
): ScreenMonitor | null {
  const onFloor = monitors.find((m) => {
    const wa = m.workArea;
    return (
      feet.x >= wa.x && feet.x < wa.x + wa.width && Math.abs(feet.y - floorPx(m)) <= tolerancePx
    );
  });
  return onFloor ?? monitorAtLogical(monitors, feet.x, feet.y);
}

/** Document seam for the hidden-window guard — the renderer parks its rAF while hidden. */
export interface WalkerDoc {
  visibilityState: string;
  addEventListener(type: "visibilitychange", cb: () => void): void;
  removeEventListener(type: "visibilitychange", cb: () => void): void;
}

export interface WalkerDeps {
  renderer: Pick<
    Renderer,
    | "onTick"
    | "playMotion"
    | "getCurrentMotion"
    | "setBodyYaw"
    | "getPxPerMetre"
    | "getMotionDuration"
    | "isPerched"
  >;
  /** Her feet, body box and seat in screen points. */
  footprint: ReadFootprint;
  getWindow(): Pick<ScreenWindow, "frame" | "moveTo">;
  /** Parks the real window once for a stroll that starts outside every floor segment. */
  travel: {
    begin(end: { x: number; y: number }): Promise<Travel>;
    current(): Pick<ScreenWindow, "frame" | "moveTo"> | null;
  };
  listMonitors(): Promise<ScreenMonitor[]>;
  getConfig(): WalkConfig;
  getDescendConfig(): DescendConfig;
  /** Registry kind of the committed motion. null when nothing is playing. */
  currentMotionKind(): MotionKind | null;
  isPeeking(): boolean;
  isDragging(): boolean;
  /** Defaults to the global document; injected in tests. */
  doc?: WalkerDoc;
  /** A stroll began — posture goes walking and the hit test follows the moving window. */
  onStart(): void;
  /** The stroll arrived, was cancelled, or lost the clip. bodyReleased is true only when the
   * walker itself handed the clip back (nothing else had already taken it). */
  onEnd(bodyReleased: boolean): void;
  /** A planned monitor descent starts after its stroll reaches the edge. */
  onDescend(edge: DescentEdge): void;
  rng?: Rng;
}

export interface Walker {
  /** Register the frame hook and arm the first interval. */
  start(): void;
  /**
   * Walk to a window x (screen points), no interval and no floor/perch gate — the caller
   * vouches for the surface and owns the posture, so the same call walks the work-area
   * floor and a foreign window's top edge. Cancels a running stroll first.
   * onAccepted fires once the frame loop owns the walk, so a caller can hold its own
   * start cue back until the clip is actually running. `holdClip` leaves the walk clip
   * playing on arrival for the caller's next clip to crossfade out of.
   */
  walkTo(toX: number, onAccepted?: () => void, holdClip?: boolean): Promise<"arrived" | "lost">;
  /** End a running stroll now and rearm the interval. */
  cancel(): void;
  /** An ambient stroll is moving the window — a directed walk belongs to its caller. */
  isStrolling(): boolean;
  stop(): void;
}

export function createWalker(deps: WalkerDeps): Walker {
  const { renderer } = deps;
  const rng = deps.rng ?? Math.random;

  let unsub: (() => void) | null = null;
  /** Frame-clock deadline (ms) for the next attempt; negative = needs arming. */
  let nextAtMs = -1;
  /** Live stroll, all in screen points — the window may cross onto a different-scale
   *  monitor mid-stroll, so physical px would not stay a fixed distance underfoot. */
  let stroll: {
    x: number;
    y: number;
    toX: number;
    pxPerMetre: number;
    win: Pick<ScreenWindow, "frame" | "moveTo">;
    /** A walkTo the caller owns: it reports the outcome itself and holds the posture. */
    directed: boolean;
    /** Arrival leaves the walk clip to the caller's next clip. */
    holdClip: boolean;
    /** Monitor descent to start only when this ambient stroll arrives. */
    descend?: DescentEdge;
  } | null = null;
  /** Settles the walkTo promise when a directed walk ends. */
  let resolveWalk: ((outcome: "arrived" | "lost") => void) | null = null;
  /** Parks the real window for a running stroll that starts outside every segment. */
  let travel: Travel | null = null;
  /** True while the async fire-time reads are in flight. */
  let starting = false;
  /** Bumped by every cancel/stop so an in-flight begin() drops its plan. */
  let generation = 0;
  let stopped = true;
  let reduce = false;
  let mql: MediaQueryList | null = null;
  const doc = deps.doc ?? (typeof document === "undefined" ? null : document);

  const onReduceChange = (e: MediaQueryListEvent): void => {
    reduce = e.matches;
    if (reduce) endStroll();
  };
  // The renderer parks its rAF while hidden, so a stroll left running would strand
  // the posture at walking and hold the hit test in per-tick mode.
  const onVisibilityChange = (): void => {
    if (doc?.visibilityState === "hidden") endStroll();
  };

  /** End the stroll and rearm. Leaves the clip alone when something else already took it. */
  function endStroll(outcome: "arrived" | "lost" = "lost"): void {
    generation += 1;
    const s = stroll;
    if (!s) return;
    stroll = null;
    nextAtMs = -1;
    const held = s.holdClip && outcome === "arrived";
    const bodyReleased = !held && renderer.getCurrentMotion()?.id === WALK_MOTION_ID;
    if (bodyReleased) renderer.playMotion(null);
    renderer.setBodyYaw(0, WALK_YAW_EASE_MS);
    if (travel) {
      const t = travel;
      travel = null;
      void t.end();
    }
    const settle = resolveWalk;
    resolveWalk = null;
    if (!s.directed) {
      deps.onEnd(bodyReleased);
      if (outcome === "arrived" && s.descend) deps.onDescend(s.descend);
    }
    settle?.(outcome);
  }

  async function begin(): Promise<void> {
    const startedAt = generation;
    const cfg = deps.getConfig();
    const pxPerMetre = renderer.getPxPerMetre();
    const win = deps.getWindow();
    const [f, monitors, footprint] = await Promise.all([
      win.frame(),
      deps.listMonitors(),
      deps.footprint(),
    ]);
    if (stopped || generation !== startedAt) return;
    const monitor = footprint && monitorUnderFeet(monitors, footprint.feet, cfg.floor_tolerance_px);
    if (!monitor || pxPerMetre === null || !(pxPerMetre > 0)) return;
    const floor = floorPx(monitor);
    const bodyId = renderer.getCurrentMotion()?.id;
    const gate: WalkGateState = {
      onFloor: footprint !== null && onFloor(footprint.feet.y, floor, cfg.floor_tolerance_px),
      perched: renderer.isPerched(),
      peeking: deps.isPeeking(),
      dragging: deps.isDragging(),
      bodyFree:
        deps.currentMotionKind() === "ambient" ||
        bodyId === THINKING_MOTION_ID ||
        bodyId === THINKING_FREE_MOTION_ID ||
        bodyId === WALK_MOTION_ID,
      reducedMotion: reduce,
    };
    if (!canStartStroll(gate) || !footprint) return;
    const x = f.x;
    const body = { left: footprint.box.x - f.x, width: footprint.box.width };
    // The window's bottom margin can overlap a lower monitor even while the feet rest
    // on this one's floor, and a stroll through that stretch flashes a stale frame every
    // time AppKit redraws the window across the scale boundary underneath it.
    const hangPx = f.y + f.height - footprint.feet.y;
    const usable = usableFloorSegments(monitors, monitor, body, f.width, hangPx, cfg);
    const found = nearestSegment(usable, x);
    if (!found) return;
    const { seg, distance } = found;
    const plan = planStroll({
      x,
      width: f.width,
      workX: seg.left,
      workWidth: seg.right - seg.left + f.width,
      cfg,
      rng,
    });
    if (!plan) return;
    let descend: DescentEdge | undefined;
    if (distance === 0) {
      const edge = edgeAtSegmentEnd(descentEdges(monitors, monitor), seg, body, f.width, x);
      if (edge && rng() < deps.getDescendConfig().chance) {
        plan.toX = edge.side === "right" ? seg.right : seg.left;
        plan.direction = edge.side === "right" ? 1 : -1;
        descend = edge;
      }
    }

    renderer.playMotion({ id: WALK_MOTION_ID });
    // A dropped request (perch suppression, dead clip) must not leave a walk_start/walk_end
    // blip, and checking it before the travel below means a suppressed clip never parks
    // and unparks the window for a stroll that was never going to happen.
    if (renderer.getCurrentMotion()?.id !== WALK_MOTION_ID) return;

    // Starting outside every usable segment, the whole stroll crosses a seam: park the
    // real window once at the destination and draw every step into it, instead of
    // moving the real window across the seam a frame at a time.
    let strollWin = win;
    let started: Travel | null = null;
    if (distance > 0) {
      try {
        started = await deps.travel.begin({ x: plan.toX, y: f.y });
      } catch (err) {
        // The clip was already claimed above; a rejected park must not strand it playing.
        if (renderer.getCurrentMotion()?.id === WALK_MOTION_ID) renderer.playMotion(null);
        throw err;
      }
      if (stopped || generation !== startedAt) {
        if (renderer.getCurrentMotion()?.id === WALK_MOTION_ID) renderer.playMotion(null);
        void started.end();
        return;
      }
      strollWin = started.win;
    }

    travel = started;
    stroll = {
      x,
      y: f.y,
      toX: plan.toX,
      pxPerMetre,
      win: strollWin,
      directed: false,
      holdClip: false,
      ...(descend ? { descend } : {}),
    };
    renderer.setBodyYaw(plan.direction * WALK_YAW_RAD, WALK_YAW_EASE_MS);
    deps.onStart();
  }

  /** Set up a directed walk. "running" means the frame loop owns it from here. */
  async function beginWalkTo(
    toX: number,
    onAccepted: (() => void) | undefined,
    holdClip: boolean,
  ): Promise<"arrived" | "lost" | "running"> {
    const startedAt = generation;
    const cfg = deps.getConfig();
    const pxPerMetre = renderer.getPxPerMetre();
    const win = deps.getWindow();
    const [f, monitors, footprint] = await Promise.all([
      win.frame(),
      deps.listMonitors(),
      deps.footprint(),
    ]);
    if (stopped || generation !== startedAt) return "lost";
    if (pxPerMetre === null || !(pxPerMetre > 0)) return "lost";
    const x = f.x;

    // A travel exists precisely to cross a cut-out stretch, so a walk inside one is left
    // alone; a perched ledge walk targets a foreign window's edge, not the floor, so only
    // a floor-standing target is confined to the segments a per-frame move would flicker
    // across.
    let target = toX;
    const monitor = footprint && monitorUnderFeet(monitors, footprint.feet, cfg.floor_tolerance_px);
    if (
      monitor &&
      footprint &&
      deps.travel.current() === null &&
      onFloor(footprint.feet.y, floorPx(monitor), cfg.floor_tolerance_px)
    ) {
      const body = { left: footprint.box.x - f.x, width: footprint.box.width };
      const hangPx = f.y + f.height - footprint.feet.y;
      const usable = usableFloorSegments(monitors, monitor, body, f.width, hangPx, cfg);
      const clamped = clampToFloorSegments(usable, toX);
      if (clamped !== target) {
        log.info("walk_target_clamped", { toX: target, clamped });
        target = clamped;
      }
    }

    if (x === target) return "arrived";
    renderer.playMotion({ id: WALK_MOTION_ID });
    if (renderer.getCurrentMotion()?.id !== WALK_MOTION_ID) return "lost";
    stroll = {
      x,
      y: f.y,
      toX: target,
      pxPerMetre,
      win,
      directed: true,
      holdClip,
    };
    renderer.setBodyYaw(Math.sign(target - x) * WALK_YAW_RAD, WALK_YAW_EASE_MS);
    onAccepted?.();
    return "running";
  }

  /** One frame of translation. A replaced clip means a reactive motion took the body. */
  function step(dt: number): void {
    const s = stroll;
    if (!s) return;
    if (renderer.getCurrentMotion()?.id !== WALK_MOTION_ID) {
      // An ambient stroll yields the body the moment anything else takes the clip. A
      // directed walk is one leg of the caller's sequence, so it holds where it is and
      // reclaims the clip once the ambient baseline hands it back — ending it instead
      // would strand a caller that has already committed to the walk.
      if (!s.directed) {
        endStroll();
        return;
      }
      if (deps.currentMotionKind() === "ambient") renderer.playMotion({ id: WALK_MOTION_ID });
      return;
    }
    // The clip paces the feet — until it is cached there is no cycle to walk at.
    const cycleS = renderer.getMotionDuration(WALK_MOTION_ID);
    if (cycleS === null || !(cycleS > 0)) return;
    const speed = walkSpeedPxPerSec(s.pxPerMetre, cycleS);
    s.x = advanceX(s.x, s.toX, speed, Math.min(dt, MAX_STEP_DT_S));
    void s.win
      .moveTo(Math.round(s.x), s.y)
      .catch((err) => log.warn("move_failed", { degrade: true, error: String(err) }));
    if (s.x === s.toX) endStroll("arrived");
  }

  function tick(ctx: { dt: number; elapsed: number }): void {
    const tMs = ctx.elapsed * 1000;
    if (stroll) {
      step(ctx.dt);
      return;
    }
    if (nextAtMs < 0) {
      nextAtMs = tMs + nextWalkDelay(deps.getConfig(), rng);
      return;
    }
    if (tMs < nextAtMs || starting) return;
    nextAtMs = tMs + nextWalkDelay(deps.getConfig(), rng);
    starting = true;
    void begin()
      .catch((err) => log.warn("stroll_start_failed", { degrade: true, error: String(err) }))
      .finally(() => {
        starting = false;
      });
  }

  return {
    start() {
      if (unsub) return;
      stopped = false;
      nextAtMs = -1;
      reduce = prefersReducedMotion();
      try {
        if (typeof matchMedia === "function") {
          mql = matchMedia("(prefers-reduced-motion: reduce)");
          mql.addEventListener("change", onReduceChange);
        }
      } catch {
        /* matchMedia unavailable (tests, etc.) — ignore */
      }
      doc?.addEventListener("visibilitychange", onVisibilityChange);
      unsub = renderer.onTick(tick);
    },
    async walkTo(toX, onAccepted, holdClip = false) {
      endStroll();
      starting = true;
      let outcome: "arrived" | "lost" | "running";
      try {
        outcome = await beginWalkTo(toX, onAccepted, holdClip);
      } finally {
        starting = false;
      }
      if (outcome !== "running") return outcome;
      return new Promise((resolve) => {
        resolveWalk = resolve;
      });
    },
    cancel() {
      endStroll();
    },
    isStrolling() {
      return stroll !== null && !stroll.directed;
    },
    stop() {
      stopped = true;
      endStroll();
      unsub?.();
      unsub = null;
      doc?.removeEventListener("visibilitychange", onVisibilityChange);
      if (mql) {
        mql.removeEventListener("change", onReduceChange);
        mql = null;
      }
    },
  };
}
