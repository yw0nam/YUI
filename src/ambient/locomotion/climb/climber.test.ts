import { describe, expect, it, vi } from "vitest";

const { log } = vi.hoisted(() => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock(
  "../../../logger",
  () => ({ createLogger: () => log }) satisfies Partial<typeof import("../../../logger")>,
);

import type {
  DescendConfig,
  FallConfig,
  WalkConfig,
} from "../../../config/validators/avatar/types";
import type { MotionKind, WindowRect } from "../../../contract";
import type { DescentEdge, ScreenMonitor } from "../../../io/window/geometry/screen-geometry";
import type { MotionClaim, RenderMotionSignal, TickContext, TickFn } from "../../../renderer";
import { WALK_MOTION_ID } from "../walk/walker";
import type { ClimbTarget } from "./climb-geometry";
import {
  CLIMB_DOWN_LANDING_MOTION_ID,
  CLIMB_DOWN_MOTION_ID,
  CLIMB_UP_DONE_MOTION_ID,
  CLIMB_UP_MOTION_ID,
  CLIMB_YAW_EASE_MS,
  CLIMB_YAW_RAD,
  type ClimberDeps,
  createClimber,
  PULL_HANDOFF_S,
} from "./climber";
import {
  ANCHOR,
  CFG,
  CHAR_HPX,
  COLUMN_COVER,
  RIGHT_COLUMN_COVER,
  TARGET,
  TARGET_WINDOW,
  win,
} from "./test-helpers";

const WALK_CFG: WalkConfig = {
  interval_min_ms: 30_000,
  interval_max_ms: 60_000,
  distance_min_px: 200,
  distance_max_px: 600,
  floor_tolerance_px: 24,
};

const DESCEND_CFG: DescendConfig = { chance: 0.5, climb_down_chance: 0.5 };

const FALL_CFG: FallConfig = {
  gravity_px_s2: 1600,
  max_speed_px_s: 1200,
  min_drop_frac: 0.2,
  cue_cooldown_ms: 60_000,
  land_room_frac: 0.5,
  step_off_probability: 0.1,
};

/** Two monitors whose seam sits at x 1600: screen x 1500 and 1800 sit on different screens. */
const SEAM_LEFT: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1600, height: 720 },
  workArea: { x: 0, y: 0, width: 1600, height: 720 },
  scaleFactor: 1,
};
const SEAM_RIGHT: ScreenMonitor = {
  bounds: { x: 1600, y: 0, width: 1600, height: 720 },
  workArea: { x: 1600, y: 0, width: 1600, height: 720 },
  scaleFactor: 1,
};
/** A wall whose edges sit within the stroll's reach of screen x 1500, and out of 1800's. */
const SEAM_WINDOW = win({ x: 1000, y: 520, width: 100, height: 250, windowNumber: 9 });

/** Work area 100..1500 on a 1920×1600 screen ⇒ floor 1500, work top 100. */
const MONITOR: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1920, height: 1600 },
  workArea: { x: 0, y: 100, width: 1920, height: 1400 },
  scaleFactor: 1,
};

const PX_PER_METRE = 300;
/** Pet window whose feet (500 + 200, 1080 + 420) stand at (700, 1500) — on the floor. */
const WINDOW_POS = { x: 500, y: 1080 };
/** Hand reach off the wall: the character stands this far outside the edge she climbs. */
const WALL_OFFSET = CFG.wall_offset_frac * CHAR_HPX;
/** Window x that stands her outside the target's left edge — 1000 - 75 - 200. */
const CLIMB_X = 1000 - WALL_OFFSET - ANCHOR.x;
/** The descent clip reaches further, so she stands 150 px out to climb down. */
const DESCENT_OFFSET = CFG.descent_wall_offset_frac * CHAR_HPX;
/** Window x that stands her outside the target's left edge for the descent — 1000 - 150 - 200. */
const DESCENT_X = 1000 - DESCENT_OFFSET - ANCHOR.x;
/** Window x that stands her feet on the target's top-left corner — 1000 - 200. */
const CORNER_X = 1000 - ANCHOR.x;
/** How far in along the ledge she walks before sitting, at rng () => 0. */
const LEDGE_WALK = CFG.ledge_walk_min_frac * CHAR_HPX;
/** Window x with her feet on the seat, that far in from the target's left edge. */
const SEAT_WIN_X = 1000 + LEDGE_WALK - ANCHOR.x;
/** Where the up sequence leaves the window: seated in from the corner, level with the top. */
const PERCHED_POS = { x: SEAT_WIN_X, y: 480 };

// ── runtime loop ──────────────────────────────────────────────────────────────

/** Source clip lengths the renderer reports once the clips are cached. */
const MOTION_S: Record<string, number> = {
  walk: 1.267,
  climb_up: 2.967,
  climb_up_done: 3.8,
  climb_down: 2.0,
  climb_down_landing: 1.383,
};

/** Hips travel (m, signed) the renderer detrended out of each clip, measured off the assets. */
const MOTION_TRAVEL_M: Record<string, number> = {
  climb_up: 0.843,
  climb_up_done: 1.413,
  climb_down: -1.054,
  climb_down_landing: -0.237,
};

/** What the window has to supply for each transition clip, in px at PX_PER_METRE. */
const PULL_PX = PX_PER_METRE * MOTION_TRAVEL_M.climb_up_done;
const LAND_PX = PX_PER_METRE * -MOTION_TRAVEL_M.climb_down_landing;

/** Which clips loop, so the harness clock wraps them the way the mixer would. */
const MOTION_LOOPS = new Set(["climb_up", "climb_down", "walk", "idle"]);

const MOTION_KINDS: Record<string, MotionKind> = {
  idle: "ambient",
  walk: "reactive",
  climb_up: "reactive",
  climb_up_done: "oneshot",
  climb_down: "reactive",
  climb_down_landing: "oneshot",
  window_sit: "state",
  drag: "reactive",
  happy: "oneshot",
};

/** What the climber published: the start, sit and end of each sequence, in order. */
type Outcome =
  | { kind: "start"; direction: "up" | "down"; target: ClimbTarget }
  | { kind: "sit"; target: ClimbTarget; edgeLocalYpx: number }
  | { kind: "end"; direction: "up" | "down" };

function makeHarness(
  over: {
    position?: { x: number; y: number };
    windows?: WindowRect[];
    perched?: boolean;
    peeking?: boolean;
    dragging?: boolean;
    busy?: boolean;
    reducedMotion?: boolean;
    /** null models an unloaded VRM. */
    anchor?: { x: number; y: number } | null;
    /** null models a probe the renderer cannot take. */
    charHpx?: number | null;
    pxPerMetre?: number | null;
    /** What the injected walker reports for every walk. */
    walkResult?: "arrived" | "lost";
    /** Per-walk outcomes in call order, for a sequence with more than one walk. */
    walkResults?: Array<"arrived" | "lost">;
    /** Models a release whose exit envelope has not come back through the dispatcher yet. */
    holdPerchOnRelease?: boolean;
    /** Holds a travel begin until the test settles it, modeling one that lands late. */
    holdTravelBegin?: boolean;
    /** Which scheduler owns an already-held perch. */
    perchOrigin?: "commit" | "adopt";
    /** Models the OS clamping the window origin to the work-area top. */
    minY?: number;
    /** A clip the renderer can never measure — a dead asset, or one with no baked travel. */
    unmeasurable?: string;
    /** Overrides a clip's hips curve; default is a linear rise across the clip. */
    travelCurve?: (id: string, t: number) => number;
    /** What the injected sitter reports for the sit-down and the stand-up. */
    sitResult?: "done" | "lost";
    /** The injected walker leaves a real walk clip playing after a `holdClip` walk arrives. */
    walkerHoldsClip?: boolean;
    /** The sit-down never lands by itself; only a sitter cancel settles it "lost". */
    stallSit?: boolean;
    standResult?: "done" | "lost";
    /** How far the injected sit-down sinks the window it is given. */
    sitDropPx?: number;
    /** All monitors, for a monitor-wall climb. Defaults to the single MONITOR fixture. */
    monitors?: ScreenMonitor[];
    /** On-screen character width in canvas px. */
    charWpx?: number | null;
    /** Random draw for descent choices. */
    rng?: () => number;
    /** Feet in screen points, for a case whose window origin does not carry them. */
    feet?: { x: number; y: number };
  } = {},
) {
  let tick: TickFn | null = null;
  /** Clips the renderer has loaded — nothing is measurable before it is in here. */
  const cached = new Set<string>();
  /** Clip-local playhead, reset by a fresh request and wrapped for looping clips. */
  let clipT = 0;
  const preloads: string[] = [];
  const motions: Array<RenderMotionSignal | null> = [];
  const yaws: Array<{ rad: number; easeMs: number }> = [];
  const positions: Array<{ x: number; y: number }> = [];
  const pointCalls: Array<{ x: number; y: number }> = [];
  const walkTargets: number[] = [];
  const walkTravelActive: boolean[] = [];
  /** Clip-local time of the current motion when each walkTo arrived. */
  const walkClipTimes: number[] = [];
  /** Whether each walkTo asked the walker to keep its clip on arrival. */
  const walkHolds: boolean[] = [];
  let pos = { ...(over.position ?? WINDOW_POS) };
  // Fake travel frame: begin() hands back a virtual window that shares `pos` with the
  // real one (so at()/pointCalls/positions keep reading the true window state) but
  // logs its own calls separately, proving a leg moved through the travel and not the
  // real window directly.
  const travelBeginCalls: Array<{ x: number; y: number }> = [];
  const travelBeginVia: Array<Array<{ x: number; y: number }> | undefined> = [];
  const travelPointCalls: Array<{ x: number; y: number }> = [];
  let travelEndCalls = 0;
  let travelWin: ReturnType<typeof makeRealWindow> | null = null;
  let settleTravelBegin: (() => void) | null = null;
  function makeRealWindow(onSet?: (x: number, y: number) => void) {
    return {
      frame: async () => ({ x: pos.x, y: pos.y, width: 400, height: 600 }),
      moveTo: async (x: number, y: number) => {
        onSet?.(x, y);
        pointCalls.push({ x, y });
        pos = { x, y: over.minY === undefined ? y : Math.max(y, over.minY) };
        positions.push({ ...pos });
      },
    };
  }
  const realWindow = makeRealWindow();
  const fakeTravel = {
    begin: async (end: { x: number; y: number }, via?: Array<{ x: number; y: number }>) => {
      travelBeginCalls.push(end);
      travelBeginVia.push(via);
      if (over.holdTravelBegin) await new Promise<void>((resolve) => (settleTravelBegin = resolve));
      const win = {
        ...makeRealWindow((x, y) => travelPointCalls.push({ x, y })),
        setFrame: async () => {},
      };
      travelWin = win;
      return {
        win,
        end: async () => {
          travelEndCalls++;
          travelWin = null;
        },
      };
    },
    current: () => travelWin,
  };
  let windows = over.windows ?? [TARGET_WINDOW];
  let windowReads = 0;
  let perched = over.perched ?? false;
  let currentMotion: { id: string; vrma_path: string } | null = {
    id: "idle",
    vrma_path: "/motions/calm.vrma",
  };
  /** The claim of the clip a `playMotion` started; anything else taking the body drops it. */
  let claim: MotionClaim | null = null;
  const playMotion = (m: RenderMotionSignal | null): MotionClaim | null => {
    motions.push(m);
    if (m) cached.add(m.id);
    currentMotion = m ? { id: m.id, vrma_path: `/motions/${m.id}.vrma` } : null;
    clipT = 0;
    if (!m) {
      claim = null;
      return null;
    }
    const own: MotionClaim = {
      id: m.id,
      isActive: () => claim === own,
      release: () => {
        if (claim !== own) return false;
        playMotion(null);
        return true;
      },
    };
    claim = own;
    return own;
  };
  const outcomes: Outcome[] = [];
  const adoptSit = (
    windowNumber: number,
    rect: { x: number; y: number },
    charHpx: number,
    origin: "commit" | "adopt",
  ) => {
    armed = { windowNumber, rect, origin, charHpx };
  };
  const handAnchors = () => ({ left: { x: 260, y: 300 }, right: { x: 280, y: 260 } });
  let settleDrop!: () => void;
  const dropDone = new Promise<void>((resolve) => {
    settleDrop = resolve;
  });
  /** Drops the faller was asked for — a cancel of a running fall is not a new drop. */
  let falls = 0;
  const drop = () => {
    falls++;
    return dropDone;
  };
  /** Cancels of the running fall; a cancel settles the drop the descent awaits. */
  let fallerCancels = 0;
  const fallerCancel = () => {
    fallerCancels++;
    settleDrop();
  };
  /** The walk clip an arrived `holdClip` walk leaves playing; a walker cancel hands it back. */
  let heldWalk: MotionClaim | null = null;
  const walkerCancel = () => {
    heldWalk?.release();
    heldWalk = null;
  };
  /** Cancels the shared sitter was asked for. */
  let sitterCancels = 0;
  let settleStalledSit: ((r: "lost") => void) | null = null;
  const sitterCancel = () => {
    sitterCancels++;
    settleStalledSit?.("lost");
    settleStalledSit = null;
  };
  const sitDown = async (
    target: { win: { moveTo(x: number, y: number): Promise<void> } } | null,
  ) => {
    if (over.stallSit) {
      return new Promise<"done" | "lost">((resolve) => {
        settleStalledSit = resolve;
      });
    }
    if (target && over.sitDropPx) await target.win.moveTo(pos.x, pos.y + over.sitDropPx);
    return over.sitResult ?? ("done" as const);
  };
  /** Stand-ups the descent ran before walking to the wall. */
  let standUps = 0;
  const standUp = async (w: { moveTo(x: number, y: number): Promise<void> }, toY: number) => {
    standUps++;
    await w.moveTo(pos.x, toY);
    return over.standResult ?? ("done" as const);
  };
  // The seat is armed with the window, rect and height she stood at, whatever the probe reads.
  let armed: {
    windowNumber: number;
    rect: { x: number; y: number };
    origin: "commit" | "adopt";
    charHpx: number;
  } | null = over.perched
    ? {
        windowNumber: 42,
        rect: { x: 1000, y: 900 },
        origin: over.perchOrigin ?? "adopt",
        charHpx: CHAR_HPX,
      }
    : null;
  const armedSit = () => armed;
  /** Perch releases asked for; a released perch that is re-adopted releases again. */
  let releases = 0;
  const release = () => {
    releases++;
    armed = null;
    if (!over.holdPerchOnRelease) perched = false;
  };
  const visibilityListeners = new Set<() => void>();
  const doc = {
    visibilityState: "visible",
    addEventListener: (_t: "visibilitychange", cb: () => void) => {
      visibilityListeners.add(cb);
    },
    removeEventListener: (_t: "visibilitychange", cb: () => void) => {
      visibilityListeners.delete(cb);
    },
  };

  const deps: ClimberDeps = {
    renderer: {
      onTick: (fn) => {
        tick = fn;
        return () => {
          tick = null;
        };
      },
      playMotion,
      getCurrentMotion: () =>
        currentMotion
          ? {
              ...currentMotion,
              kind: MOTION_KINDS[currentMotion.id] ?? ("oneshot" as MotionKind),
              transient: false,
            }
          : null,
      getCurrentMotionTime: () => (currentMotion ? clipT : null),
      getMotionTravelAt: (id, t) => {
        if (!cached.has(id) || id === over.unmeasurable) return null;
        if (over.travelCurve) return over.travelCurve(id, t);
        // Default: the clip rises at a constant rate across its own length.
        const total = MOTION_TRAVEL_M[id] ?? 0;
        const duration = MOTION_S[id] ?? 1;
        return total * Math.min(Math.max(t, 0) / duration, 1);
      },
      getTapPoints: () => ({
        head: { x: 200, y: 100 },
        chest: { x: 200, y: 200 },
        hips: { x: 200, y: 320 },
        charHpx: over.charHpx ?? CHAR_HPX,
      }),
      // Both measurements read the clip cache, so they answer null until it is warm.
      getMotionDuration: (id) => (cached.has(id) ? (MOTION_S[id] ?? null) : null),
      getMotionTravelY: (id) =>
        cached.has(id) && id !== over.unmeasurable ? (MOTION_TRAVEL_M[id] ?? 0) : null,
      preloadMotion: async (id) => {
        preloads.push(id);
        cached.add(id);
      },
      setBodyYaw: (rad, easeMs) => {
        yaws.push({ rad, easeMs });
      },
      getPxPerMetre: () => (over.pxPerMetre === undefined ? PX_PER_METRE : over.pxPerMetre),
      getHandAnchors: handAnchors,
      isPerched: () => perched,
    },
    getWindow: () => travelWin ?? realWindow,
    footprint: async () => {
      const anchor = over.anchor === undefined ? ANCHOR : over.anchor;
      const charHpx = over.charHpx === undefined ? CHAR_HPX : over.charHpx;
      const charWpx = over.charWpx === undefined ? 160 : over.charWpx;
      if (!anchor || charHpx === null || charWpx === null) return null;
      const feet = over.feet ?? { x: pos.x + anchor.x, y: pos.y + anchor.y };
      return {
        feet,
        box: { x: feet.x - charWpx / 2, y: feet.y - charHpx, width: charWpx, height: charHpx },
        seat: { x: feet.x, y: feet.y - 120 },
      };
    },
    travel: fakeTravel,
    listMonitors: async () => over.monitors ?? [MONITOR],
    listWindows: async () => {
      windowReads++;
      return windows;
    },
    getConfig: () => CFG,
    getWalkConfig: () => WALK_CFG,
    getDescendConfig: () => DESCEND_CFG,
    getFallConfig: () => FALL_CFG,
    isPeeking: () => over.peeking ?? false,
    isDragging: () => over.dragging ?? false,
    isBusy: () => over.busy ?? false,
    reducedMotion: () => over.reducedMotion ?? false,
    walker: {
      walkTo: async (toX: number, _onAccepted?: () => void, holdClip?: boolean) => {
        cached.add(WALK_MOTION_ID);
        const outcome =
          over.walkResults?.[walkTargets.length] ?? over.walkResult ?? ("arrived" as const);
        walkTargets.push(toX);
        walkTravelActive.push(travelWin !== null);
        walkClipTimes.push(clipT);
        walkHolds.push(holdClip === true);
        if (outcome === "arrived") pos = { x: toX, y: pos.y };
        if (outcome === "arrived" && holdClip && over.walkerHoldsClip)
          heldWalk = playMotion({ id: WALK_MOTION_ID });
        return outcome;
      },
      cancel: walkerCancel,
    },
    faller: { drop, cancel: fallerCancel },
    sitter: { sitDown, standUp, cancel: sitterCancel },
    dropSource: { adoptSit, armedSit, release },
    doc,
    onStart: (direction, target) => outcomes.push({ kind: "start", direction, target }),
    onSit: (target, edgeLocalYpx) => outcomes.push({ kind: "sit", target, edgeLocalYpx }),
    onEnd: (direction) => outcomes.push({ kind: "end", direction }),
    rng: over.rng ?? (() => 0),
  };

  const climber = createClimber(deps);
  let elapsed = 0;
  const frame = async (dt = 0.1): Promise<void> => {
    elapsed += dt;
    if (currentMotion) {
      clipT += dt;
      const duration = MOTION_S[currentMotion.id];
      if (duration && MOTION_LOOPS.has(currentMotion.id) && clipT >= duration) clipT -= duration;
    }
    tick?.({ vrm: {} as never, dt, elapsed } as TickContext);
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };
  /** One frame to arm the interval, then one that lands past it. */
  const skipInterval = async (): Promise<void> => {
    await frame();
    await frame(91);
  };
  /** One frame to arm the dwell, then one that lands past it. */
  const skipDwell = async (): Promise<void> => {
    await frame();
    await frame(61);
  };
  const runFrames = async (n: number): Promise<void> => {
    for (let i = 0; i < n; i++) await frame();
  };
  /** Frames until the sequence reports its end, or give up. */
  const runToEnd = async (): Promise<void> => {
    for (let i = 0; i < 400 && !outcomes.some((o) => o.kind === "end"); i++) await frame();
  };

  return {
    climber,
    motions,
    yaws,
    positions,
    pointCalls,
    windowReads: () => windowReads,
    walkTargets,
    walkTravelActive,
    walkClipTimes,
    walkHolds,
    preloads,
    outcomes,
    armed: () => armed,
    falls: () => falls,
    fallerCancels: () => fallerCancels,
    releases: () => releases,
    sitterCancels: () => sitterCancels,
    standUps: () => standUps,
    settleDrop,
    frame,
    skipInterval,
    skipDwell,
    runFrames,
    runToEnd,
    at: () => ({ ...pos }),
    travelBeginCalls,
    travelBeginVia,
    travelPointCalls,
    travelEndCalls: () => travelEndCalls,
    settleTravelBegin: () => {
      const settle = settleTravelBegin;
      settleTravelBegin = null;
      settle?.();
    },
    setPos: (next: { x: number; y: number }) => {
      pos = { ...next };
    },
    setWindows: (next: WindowRect[]) => {
      windows = next;
    },
    setPerched: (next: boolean) => {
      perched = next;
      armed = next
        ? {
            windowNumber: 42,
            rect: { x: 1000, y: 900 },
            origin: "adopt",
            charHpx: CHAR_HPX,
          }
        : null;
    },
    setCurrentMotion: (m: { id: string; vrma_path: string } | null) => {
      currentMotion = m;
      claim = null;
    },
    hide: () => {
      doc.visibilityState = "hidden";
      for (const cb of visibilityListeners) cb();
    },
    hasTick: () => tick !== null,
  };
}

type Harness = ReturnType<typeof makeHarness>;

describe("createClimber — up", () => {
  it("registers a tick hook on start and unregisters it on stop", () => {
    const h = makeHarness();
    expect(h.hasTick()).toBe(false);
    h.climber.start();
    expect(h.hasTick()).toBe(true);
    h.climber.stop();
    expect(h.hasTick()).toBe(false);
  });

  it("holds still until the armed interval elapses", async () => {
    const h = makeHarness();
    h.climber.start();
    await h.frame();
    await h.frame(60);
    expect(h.outcomes).toEqual([]);
  });

  it("walks to a hand's reach outside the wall, not onto the edge line", async () => {
    // Standing with the feet on the edge straddles it and puts the hands inside the
    // window's face; the reach is what decides where she stands.
    const h = makeHarness();
    h.climber.start();
    await h.skipInterval();
    expect(h.outcomes).toEqual([{ kind: "start", direction: "up", target: TARGET }]);
    expect(h.at()).toEqual({ x: CLIMB_X, y: WINDOW_POS.y });
    expect(h.yaws[0]).toEqual({ rad: CLIMB_YAW_RAD, easeMs: CLIMB_YAW_EASE_MS });
  });

  it("stands outside the other way for a right-hand wall", async () => {
    const h = makeHarness({ position: { x: 1300, y: 1080 } });
    h.climber.start();
    await h.skipInterval();
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "up", target: { ...TARGET, side: "right", edgeX: 1400 } },
    ]);
    // Outside means to the RIGHT of a right edge: 1400 + 75 - 200.
    expect(h.at().x).toBe(1400 + WALL_OFFSET - ANCHOR.x);
    expect(h.yaws[0]).toEqual({ rad: -CLIMB_YAW_RAD, easeMs: CLIMB_YAW_EASE_MS });
  });

  it("finds the wall under her feet when her window's origin is off every monitor", async () => {
    // The window origin (400, 1080) hangs left of a screen that starts at x 500, while her
    // feet (600, 1500) stand on its floor.
    const shifted: ScreenMonitor = {
      bounds: { x: 500, y: 0, width: 2500, height: 1600 },
      workArea: { x: 500, y: 100, width: 2500, height: 1400 },
      scaleFactor: 1,
    };
    const h = makeHarness({ position: { x: 400, y: 1080 }, monitors: [shifted] });
    h.climber.start();
    await h.skipInterval();

    expect(h.outcomes).toEqual([{ kind: "start", direction: "up", target: TARGET }]);
  });

  it("climbs the wall, pulls over the ledge and sits on the top edge", async () => {
    const h = makeHarness();
    h.climber.start();
    await h.skipInterval();
    await h.runToEnd();

    expect(h.motions).toEqual([{ id: CLIMB_UP_MOTION_ID }, { id: CLIMB_UP_DONE_MOTION_ID }]);
    expect(h.at().x).toBe(PERCHED_POS.x);
    expect(h.at().y).toBeCloseTo(PERCHED_POS.y, 6);
    for (const p of h.positions) {
      expect(p.x).toBeGreaterThanOrEqual(CLIMB_X);
      expect(p.x).toBeLessThanOrEqual(CORNER_X);
      expect(p.y).toBeGreaterThanOrEqual(PERCHED_POS.y);
      expect(p.y).toBeLessThanOrEqual(WINDOW_POS.y);
    }
    expect(h.yaws.at(-1)).toEqual({ rad: 0, easeMs: CLIMB_YAW_EASE_MS });
    // Feet on the ledge: the top edge sits exactly the feet offset below the window origin.
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "up", target: TARGET },
      { kind: "end", direction: "up" },
      { kind: "sit", target: TARGET, edgeLocalYpx: expect.closeTo(ANCHOR.y, 6) },
    ]);
    expect(h.armed()).toEqual({
      windowNumber: 42,
      rect: { x: 1000, y: 900 },
      origin: "adopt",
      charHpx: CHAR_HPX,
    });
  });

  it("hands the last stretch of the wall to the pull-over clip", async () => {
    const h = makeHarness();
    h.climber.start();
    await h.skipInterval();
    await h.runToEnd();
    // The pull-over covers exactly the travel the renderer detrended out of its clip;
    // the loop covers the rest of the 600 px rise.
    expect(h.preloads).toContain(CLIMB_UP_DONE_MOTION_ID);
    expect(h.positions.some((p) => Math.abs(p.y - (PERCHED_POS.y + PULL_PX)) < 1)).toBe(true);
  });

  it("paces the wall loop at the clip's own detrended travel per cycle", async () => {
    const h = makeHarness();
    h.climber.start();
    await h.skipInterval();
    // First frame of the loop leg: travel 0.843 m over a 2.967 s cycle at 300 px/m.
    const before = h.at().y;
    await h.frame(0.1);
    const expected = (PX_PER_METRE * MOTION_TRAVEL_M.climb_up) / MOTION_S.climb_up;
    expect(before - h.at().y).toBeCloseTo(expected * 0.1, 0);
  });

  it("reads the ledge offset off where the window actually landed, not where it aimed", async () => {
    // The OS refuses to move the window above 600, so the intended 480 never happens.
    const h = makeHarness({ minY: 600 });
    h.climber.start();
    await h.skipInterval();
    await h.runToEnd();

    expect(h.at()).toEqual({ x: SEAT_WIN_X, y: 600 });
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "up", target: TARGET },
      { kind: "end", direction: "up" },
      { kind: "sit", target: TARGET, edgeLocalYpx: 300 },
    ]);
  });

  it("takes a transition leg's remaining travel when its oneshot clip ends first", async () => {
    const h = makeHarness();
    h.climber.start();
    await h.skipInterval();
    // Into the pull-over, then let the clip finish before its linear travel does.
    for (let i = 0; i < 400 && h.motions.length < 2; i++) await h.frame();
    expect(h.motions).toEqual([{ id: CLIMB_UP_MOTION_ID }, { id: CLIMB_UP_DONE_MOTION_ID }]);
    await h.runFrames(2);

    h.setCurrentMotion({ id: "idle", vrma_path: "/motions/calm.vrma" });
    await h.runFrames(1);
    // The leg completes instead of replaying the clip that just ended.
    expect(h.motions).toEqual([{ id: CLIMB_UP_MOTION_ID }, { id: CLIMB_UP_DONE_MOTION_ID }]);
    expect(h.at().x).toBe(PERCHED_POS.x);
    expect(h.at().y).toBeCloseTo(PERCHED_POS.y, 6);
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "up", target: TARGET },
      { kind: "end", direction: "up" },
      { kind: "sit", target: TARGET, edgeLocalYpx: expect.closeTo(ANCHOR.y, 6) },
    ]);
    expect(h.armed()).toEqual({
      windowNumber: 42,
      rect: { x: 1000, y: 900 },
      origin: "adopt",
      charHpx: CHAR_HPX,
    });
  });

  it("pulls in over the corner during the pull-over so the sit lands on it", async () => {
    // She climbs the outer face a hand's reach out, then the pull-over carries her back
    // in over the edge — the mirror of the hang on the way down.
    const h = makeHarness();
    h.climber.start();
    await h.skipInterval();

    // Still out on the wall while the loop leg runs.
    await h.runFrames(2);
    expect(h.at().x).toBe(CLIMB_X);

    // Into the pull-over: x eases in and finishes on the corner.
    for (let i = 0; i < 400 && h.motions.length < 2; i++) await h.frame();
    await h.runFrames(2);
    const midway = h.at().x;
    expect(midway).toBeGreaterThan(CLIMB_X);
    expect(midway).toBeLessThan(CORNER_X);

    await h.runToEnd();
    // The last frame the leg moved: the ledge walk that follows is the walker's.
    expect(h.positions.at(-1)?.x).toBe(CORNER_X);
  });

  it("hands the body to the ledge walk before the pull-over clip ends", async () => {
    // The walk crossfades out of the pull-over's settled last stretch; letting the oneshot
    // run out would drop the body through idle first.
    const h = makeHarness();
    h.climber.start();
    await h.skipInterval();
    await h.runToEnd();

    expect(h.motions).toEqual([{ id: CLIMB_UP_MOTION_ID }, { id: CLIMB_UP_DONE_MOTION_ID }]);
    expect(h.walkTargets).toEqual([CLIMB_X, SEAT_WIN_X]);
    const handoff = MOTION_S.climb_up_done - PULL_HANDOFF_S;
    expect(h.walkClipTimes[1]).toBeGreaterThanOrEqual(handoff - 1e-6);
    expect(h.walkClipTimes[1]).toBeLessThan(handoff + 0.1);
    expect(h.at().x).toBe(PERCHED_POS.x);
    expect(h.at().y).toBeCloseTo(PERCHED_POS.y, 6);
  });

  it("keeps the walk clip through the ledge walk so the sit blends straight out of it", async () => {
    const h = makeHarness();
    h.climber.start();
    await h.skipInterval();
    await h.runToEnd();

    // The approach hands its clip back as usual; the ledge walk holds it for the sit.
    expect(h.walkHolds).toEqual([false, true]);
    expect(h.motions.at(-1)).toEqual({ id: CLIMB_UP_DONE_MOTION_ID });
  });

  it("releases a held walk clip when the climb is cancelled before the sit lands", async () => {
    const h = makeHarness({
      walkResults: ["arrived", "arrived"],
      walkerHoldsClip: true,
      stallSit: true,
    });
    h.climber.start();
    await h.skipInterval();
    await h.runToEnd();
    // The ledge walk arrived and left its clip playing; the sit-down has not claimed the body.
    expect(h.walkHolds).toEqual([false, true]);
    expect(h.motions.at(-1)).toEqual({ id: WALK_MOTION_ID });

    h.climber.cancel();
    expect(h.motions.at(-1)).toBeNull();
  });

  it("walks in the other way along a right-hand ledge", async () => {
    const h = makeHarness({ position: { x: 1300, y: 1080 } });
    h.climber.start();
    await h.skipInterval();
    await h.runToEnd();
    // In from a right edge is leftward: 1400 - 150 - 200.
    expect(h.walkTargets.at(-1)).toBe(1400 - LEDGE_WALK - ANCHOR.x);
  });

  it("ends the climb without a sit when the ledge walk is lost", async () => {
    const h = makeHarness({ walkResults: ["arrived", "lost"] });
    h.climber.start();
    await h.skipInterval();
    await h.runToEnd();

    expect(h.walkTargets).toHaveLength(2);
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "up", target: TARGET },
      { kind: "end", direction: "up" },
    ]);
    expect(h.armed()).toBeNull();
  });

  it("follows the clip's own hips curve, not a straight line through it", async () => {
    // A pull-over that lifts 80% of its rise in the first third: the window has to be
    // front-loaded too, or the hands lead the ledge through the middle of the clip.
    const frontLoaded = (id: string, t: number): number => {
      const total = MOTION_TRAVEL_M[id] ?? 0;
      const duration = MOTION_S[id] ?? 1;
      const p = Math.min(Math.max(t, 0) / duration, 1);
      return total * (p <= 1 / 3 ? 0.8 * (p * 3) : 0.8 + 0.2 * ((p - 1 / 3) * 1.5));
    };
    const h = makeHarness({ travelCurve: frontLoaded });
    h.climber.start();
    await h.skipInterval();
    // Run to the start of the pull-over leg.
    for (let i = 0; i < 400 && h.motions.length < 2; i++) await h.frame();
    const startY = h.at().y;

    // A third of the way through the 3.8 s clip, 80% of the 423.9 px is already spent.
    await h.runFrames(13);
    const spent = startY - h.at().y;
    expect(spent).toBeGreaterThan(PULL_PX * 0.7);
    expect(spent).toBeLessThan(PULL_PX * 0.95);
  });

  it("accumulates travel across loop restarts so a long wall still lands", async () => {
    // A 980 px rise against a 253 px cycle: the loop leg spans more than two restarts.
    const tall = win({ y: 520, height: 980 });
    const h = makeHarness({ position: { x: 300, y: 1080 }, windows: [tall] });
    h.climber.start();
    await h.skipInterval();
    await h.runToEnd();

    // Feet on the ledge: window y = topY - anchor.y.
    expect(h.at().y).toBeCloseTo(tall.y - ANCHOR.y, 6);
    expect(h.outcomes.map((o) => o.kind)).toEqual(["start", "end", "sit"]);
  });

  it("gives up when the pull-over clip cannot be measured", async () => {
    const h = makeHarness({ unmeasurable: CLIMB_UP_DONE_MOTION_ID });
    h.climber.start();
    await h.skipInterval();
    await h.runFrames(5);

    expect(h.outcomes).toEqual([
      { kind: "start", direction: "up", target: TARGET },
      { kind: "end", direction: "up" },
    ]);
    expect(h.motions).toEqual([]);
  });

  it("never climbs under reduced motion", async () => {
    const h = makeHarness({ reducedMotion: true });
    h.climber.start();
    await h.skipInterval();
    await h.runFrames(20);
    expect(h.outcomes).toEqual([]);
    expect(h.motions).toEqual([]);
  });

  it.each([
    ["peeking", { peeking: true }],
    ["dragging", { dragging: true }],
    ["a turn is in flight", { busy: true }],
    ["the feet anchor is unavailable", { anchor: null }],
    ["the perch probe is unavailable", { charHpx: null }],
    ["the framing cannot be measured", { pxPerMetre: null }],
  ])("skips while %s", async (_label, blocker) => {
    const h = makeHarness(blocker);
    h.climber.start();
    await h.skipInterval();
    await h.runFrames(5);
    expect(h.outcomes).toEqual([]);
    expect(h.motions).toEqual([]);
    expect(h.positions).toEqual([]);
  });

  it("skips the ascent on a perch and descends from it instead", async () => {
    const h = makeHarness({ perched: true });
    h.climber.start();
    await h.skipInterval();
    await h.runFrames(5);
    expect(h.outcomes[0]).toEqual({ kind: "start", direction: "down", target: TARGET });
    expect(h.motions).not.toContainEqual({ id: CLIMB_UP_MOTION_ID });
  });

  it("skips when the feet are not resting on the floor", async () => {
    const h = makeHarness({ position: { x: 500, y: 600 } });
    h.climber.start();
    await h.skipInterval();
    expect(h.outcomes).toEqual([]);
  });

  it("gives up when the approach walk is lost", async () => {
    const h = makeHarness({ walkResult: "lost" });
    h.climber.start();
    await h.skipInterval();
    await h.runFrames(5);
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "up", target: TARGET },
      { kind: "end", direction: "up" },
    ]);
    expect(h.motions).toEqual([]);
  });

  it("surveys the wall under her screen feet while a travel holds the window elsewhere", async () => {
    // Real content origin (1000, 200); the travel's virtual window sits at (1300, 200), so
    // her feet stand at screen (1500, 720) — left of the 1600 seam. The wall whose edges she
    // can reach sits on that side, not at x 1800.
    const h = makeHarness({
      position: { x: 1300, y: 200 },
      feet: { x: 1500, y: 720 },
      windows: [SEAM_WINDOW],
      monitors: [SEAM_LEFT, SEAM_RIGHT],
    });
    h.climber.start();
    await h.skipInterval();

    expect(h.outcomes).toEqual([
      {
        kind: "start",
        direction: "up",
        target: {
          windowNumber: 9,
          side: "right",
          edgeX: 1100,
          topY: 520,
          bottomY: 770,
          width: 100,
          rect: { x: 1000, y: 520 },
          app: "Notes",
          title: "Meeting notes",
          kind: "window",
        },
      },
    ]);
    // 1100 + the 75 stand-off − the 200 anchor: she walks under herself, not the view.
    expect(h.walkTargets).toEqual([975]);
  });
});

describe("createClimber — seat transitions", () => {
  it("sits down after the ledge walk and reads the edge off where the sit leaves the window", async () => {
    const h = makeHarness({ sitDropPx: 120 });
    h.climber.start();
    await h.skipInterval();
    await h.runToEnd();

    // The sit-down comes after the ledge walk, and the seat is published only after it.
    expect(h.walkTargets).toHaveLength(2);
    // The window sank 120 px with the sit, so the edge sits that much higher in it.
    expect(h.at()).toEqual({ x: SEAT_WIN_X, y: PERCHED_POS.y + 120 });
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "up", target: TARGET },
      { kind: "end", direction: "up" },
      { kind: "sit", target: TARGET, edgeLocalYpx: ANCHOR.y - 120 },
    ]);
    expect(h.armed()).toEqual({
      windowNumber: 42,
      rect: { x: 1000, y: 900 },
      origin: "adopt",
      charHpx: CHAR_HPX,
    });
  });

  it("ends the climb without a seat when the sit-down is lost", async () => {
    const h = makeHarness({ sitResult: "lost" });
    h.climber.start();
    await h.skipInterval();
    await h.runToEnd();

    expect(h.outcomes).toEqual([
      { kind: "start", direction: "up", target: TARGET },
      { kind: "end", direction: "up" },
    ]);
    expect(h.armed()).toBeNull();
  });

  it("stands up onto the ledge before walking to the descent edge", async () => {
    const h = perchedHarness({ position: { x: 850, y: 560 } });
    h.climber.start();
    await h.skipDwell();

    expect(h.positions[0]).toEqual({ x: 850, y: TARGET.topY - ANCHOR.y });
    expect(h.walkTargets).toEqual([CORNER_X]);
  });

  it("ends the descent where it stands when the stand-up is lost", async () => {
    const h = perchedHarness({ standResult: "lost" });
    h.climber.start();
    await h.skipDwell();
    await h.runFrames(3);

    expect(h.outcomes).toEqual([
      { kind: "start", direction: "down", target: TARGET },
      { kind: "end", direction: "down" },
    ]);
    expect(h.walkTargets).toEqual([]);
    expect(h.motions).toEqual([]);
  });

  it("cancels the seat transition with the climb", async () => {
    const h = makeHarness();
    h.climber.start();
    await h.skipInterval();
    h.climber.cancel();
    expect(h.sitterCancels()).toBe(1);
  });

  it("leaves another owner's seat transition alone when no climb is running", async () => {
    // The sitter is shared: a cancel with no climb on — a hide, a toggle, a pickup the
    // perch loop is already handling — must not cut short the percher's own sit-down.
    const h = makeHarness();
    h.climber.start();
    await h.frame();
    h.climber.cancel();
    h.hide();
    h.climber.setEnabled(false);
    expect(h.sitterCancels()).toBe(0);
  });
});

describe("createClimber — interruption", () => {
  it("leaves the window where it is when a cancel lands mid-wall", async () => {
    const h = makeHarness();
    h.climber.start();
    await h.skipInterval();
    await h.runFrames(4);
    const held = h.at();
    expect(held.y).toBeLessThan(WINDOW_POS.y);

    h.climber.cancel();
    await h.runFrames(6);
    expect(h.at()).toEqual(held);
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "up", target: TARGET },
      { kind: "end", direction: "up" },
    ]);
  });

  it("waits a full new interval after a cancel on the floor", async () => {
    const h = makeHarness();
    h.climber.start();
    await h.frame();
    await h.frame(50);
    h.climber.cancel();
    await h.frame();
    await h.frame(40);
    expect(h.outcomes).toEqual([]);

    await h.frame(50.5);
    expect(h.outcomes).toEqual([{ kind: "start", direction: "up", target: TARGET }]);
  });

  it("holds the window still under an express clip and reclaims it from the baseline", async () => {
    const h = makeHarness();
    h.climber.start();
    await h.skipInterval();
    await h.runFrames(3);
    const held = h.at();

    h.setCurrentMotion({ id: "happy", vrma_path: "/motions/happy.vrma" });
    await h.runFrames(4);
    expect(h.at()).toEqual(held);
    expect(h.outcomes).toEqual([{ kind: "start", direction: "up", target: TARGET }]);

    h.setCurrentMotion({ id: "idle", vrma_path: "/motions/calm.vrma" });
    await h.runFrames(1);
    expect(h.motions.at(-1)).toEqual({ id: CLIMB_UP_MOTION_ID });
    await h.runFrames(3);
    // The replayed clip restarts at 0: that is a rebase, not a completed cycle, so the
    // window resumes from where it was held at the clip's own pace.
    const perFrame = (PX_PER_METRE * MOTION_TRAVEL_M.climb_up * 0.1) / MOTION_S.climb_up;
    expect(held.y - h.at().y).toBeGreaterThan(0);
    expect(held.y - h.at().y).toBeLessThanOrEqual(3 * perFrame + 1);
  });

  it.each([
    ["the target vanishes", []],
    ["the wall column is covered", [COLUMN_COVER, TARGET_WINDOW]],
  ])("cancels and drops when %s mid-climb", async (_label, cover) => {
    const h = makeHarness();
    h.climber.start();
    await h.skipInterval();
    await h.runFrames(3);
    h.setWindows(cover);
    await h.runFrames(10);

    expect(h.outcomes).toEqual([
      { kind: "start", direction: "up", target: TARGET },
      { kind: "end", direction: "up" },
    ]);
    expect(h.falls()).toBe(1);
  });

  it("ends the climb and drops her off the wall when the document is hidden", async () => {
    // The renderer parks its rAF while hidden, so leaving her on the wall would strand
    // her there until the window comes back.
    const h = makeHarness();
    h.climber.start();
    await h.skipInterval();
    await h.runFrames(3);
    h.hide();
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "up", target: TARGET },
      { kind: "end", direction: "up" },
    ]);
    expect(h.falls()).toBe(1);
  });

  it("does not drop anyone when the document hides with no climb running", async () => {
    const h = makeHarness();
    h.climber.start();
    await h.frame();
    h.hide();
    expect(h.falls()).toBe(0);
    expect(h.outcomes).toEqual([]);
  });
});

function perchedHarness(over: Parameters<typeof makeHarness>[0] = {}) {
  return makeHarness({ position: PERCHED_POS, perched: true, ...over });
}

describe("createClimber — down", () => {
  it("does not dwell or descend a commit-origin perch", async () => {
    const h = perchedHarness({ perchOrigin: "commit" });
    h.climber.start();
    await h.skipDwell();

    expect(h.releases()).toBe(0);
    expect(h.outcomes).toEqual([]);
    expect(h.walkTargets).toEqual([]);
  });

  it("holds the perch until the dwell elapses", async () => {
    const h = perchedHarness();
    h.climber.start();
    await h.frame();
    await h.frame(50);
    expect(h.releases()).toBe(0);
    expect(h.armed()).toEqual({
      windowNumber: 42,
      rect: { x: 1000, y: 900 },
      origin: "adopt",
      charHpx: CHAR_HPX,
    });
  });

  it("waits a full new dwell after a cancel on a climb-origin sit", async () => {
    const h = perchedHarness();
    h.climber.start();
    await h.frame();
    await h.frame(50);
    h.climber.cancel();
    await h.frame();
    await h.frame(11);
    expect(h.outcomes).toEqual([]);

    await h.frame(50);
    expect(h.outcomes).toEqual([{ kind: "start", direction: "down", target: TARGET }]);
  });

  it("releases the perch and climbs down a sit it did not start", async () => {
    const h = perchedHarness();
    h.climber.start();
    await h.skipDwell();

    expect(h.releases()).toBe(1);
    expect(h.outcomes).toEqual([{ kind: "start", direction: "down", target: TARGET }]);
    expect(h.walkTargets).toEqual([CORNER_X]);
    expect(h.yaws[0]).toEqual({ rad: CLIMB_YAW_RAD, easeMs: CLIMB_YAW_EASE_MS });
  });

  it("waits for the released perch to clear before walking — a held perch drops the walk", async () => {
    const h = perchedHarness({ holdPerchOnRelease: true });
    h.climber.start();
    await h.skipDwell();
    expect(h.releases()).toBe(1);
    expect(h.walkTargets).toEqual([]);

    await h.runFrames(3);
    expect(h.walkTargets).toEqual([]);

    h.setPerched(false);
    await h.runFrames(1);
    expect(h.walkTargets).toEqual([CORNER_X]);
  });

  it("continues the descent when the released perch clears on the deadline frame", async () => {
    const h = perchedHarness({ holdPerchOnRelease: true });
    h.climber.start();
    await h.frame(0.125);
    await h.frame(61);
    for (let i = 0; i < 7; i++) await h.frame(0.125);
    expect(h.walkTargets).toEqual([]);
    h.setPerched(false);

    await h.frame(0.125);
    await h.frame(0.125);

    expect(h.walkTargets).toEqual([CORNER_X]);
  });

  it("gives up the descent when the perch never clears, and takes the sit back", async () => {
    // release() already disarmed the poll, so without re-adopting it nothing would ever
    // move her off the ledge again: every later dwell dies at armedSit() being null.
    // The seated probe reads 300; the sit is taken back with the 500 she was armed at.
    const h = perchedHarness({ holdPerchOnRelease: true, charHpx: 300 });
    h.climber.start();
    await h.skipDwell();
    await h.runFrames(15);
    expect(h.walkTargets).toEqual([]);
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "down", target: TARGET },
      { kind: "end", direction: "down" },
    ]);
    expect(h.motions).toEqual([]);
    expect(h.armed()).toEqual({
      windowNumber: 42,
      rect: { x: 1000, y: 900 },
      origin: "adopt",
      charHpx: CHAR_HPX,
    });
  });

  it("retries the descent on the next dwell after a release that never came back", async () => {
    const h = perchedHarness({ holdPerchOnRelease: true });
    h.climber.start();
    await h.skipDwell();
    await h.runFrames(15);
    const released = h.releases();
    const events = h.outcomes.length;

    // The re-adopted sit is a sit like any other — the dwell rearms behind it.
    await h.frame();
    await h.frame(61);
    expect(h.releases()).toBe(released + 1);
    expect(h.outcomes.slice(events)).toEqual([
      { kind: "start", direction: "down", target: TARGET },
    ]);
  });

  it("leaves the perch released when a cancel interrupts the release wait", async () => {
    const h = perchedHarness({ holdPerchOnRelease: true });
    h.climber.start();
    await h.skipDwell();
    await h.runFrames(2);
    h.climber.cancel();
    await h.runFrames(2);
    expect(h.armed()).toBeNull();
  });

  it("puts the feet on the ledge before walking, wherever the drop left the window", async () => {
    // A drag drop leaves the window where the user released it; the renderer only shifts
    // the model for the sit, so the window itself still has to be squared to the edge.
    const h = perchedHarness({ position: { x: 850, y: 560 } });
    h.climber.start();
    await h.skipDwell();

    // Feet on the top edge = window origin at topY - anchor.y, x left where it was.
    expect(h.positions[0]).toEqual({ x: 850, y: TARGET.topY - ANCHOR.y });
    expect(h.walkTargets).toEqual([CORNER_X]);
  });

  it("stays seated when the ledge leaves no room above the work-area top", async () => {
    // Top edge 480: the window would have to sit at 60, above the work area's 100.
    const h = perchedHarness({ windows: [win({ y: 480, height: 1020 })] });
    h.climber.start();
    await h.skipDwell();
    await h.runFrames(5);

    expect(h.releases()).toBe(0);
    expect(h.outcomes).toEqual([]);
    expect(h.motions).toEqual([]);
  });

  it("descends the window the perch is armed on, not the one under the feet", async () => {
    const h = perchedHarness({
      windows: [win({ x: 200, width: 400, windowNumber: 7 }), TARGET_WINDOW],
    });
    h.climber.start();
    await h.skipDwell();
    expect(h.outcomes).toEqual([{ kind: "start", direction: "down", target: TARGET }]);
  });

  it("descends the far wall when the nearer one is covered", async () => {
    const h = perchedHarness({ windows: [COLUMN_COVER, TARGET_WINDOW] });
    h.climber.start();
    await h.skipDwell();
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "down", target: { ...TARGET, side: "right", edgeX: 1400 } },
    ]);
  });

  it("picks the wall by the armed standing height, not the seated probe", async () => {
    // 720..800 lies inside the 300 px descent column the armed height gives the left wall
    // (700..1000) but outside the 180 px column a 300 px probe would give it (820..1000).
    const armedOnlyCover = win({ x: 720, y: 1300, width: 80, height: 200, windowNumber: 7 });
    const h = perchedHarness({ windows: [armedOnlyCover, TARGET_WINDOW], charHpx: 300 });
    h.climber.start();
    await h.skipDwell();
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "down", target: { ...TARGET, side: "right", edgeX: 1400 } },
    ]);
  });

  it("stays seated when both walls are covered", async () => {
    const h = perchedHarness({ windows: [COLUMN_COVER, RIGHT_COLUMN_COVER, TARGET_WINDOW] });
    h.climber.start();
    await h.skipDwell();
    await h.runFrames(5);

    expect(h.releases()).toBe(0);
    expect(h.outcomes).toEqual([]);
    expect(h.motions).toEqual([]);
  });

  it("hangs off the edge, descends the wall and lands on the floor", async () => {
    const h = perchedHarness();
    h.climber.start();
    await h.skipDwell();
    await h.runToEnd();

    expect(h.motions).toEqual([{ id: CLIMB_DOWN_MOTION_ID }, { id: CLIMB_DOWN_LANDING_MOTION_ID }]);
    // The hang carries her off the corner onto the outer face; the rest runs down it.
    expect(h.at()).toEqual({ x: DESCENT_X, y: 1080 });
    for (const p of h.positions) {
      expect(p.x).toBeGreaterThanOrEqual(DESCENT_X);
      expect(p.x).toBeLessThanOrEqual(SEAT_WIN_X);
      expect(p.y).toBeGreaterThanOrEqual(PERCHED_POS.y);
      expect(p.y).toBeLessThanOrEqual(1080);
    }
    // Only the hang moves x; once on the wall she stays on the outer face.
    const afterHang = h.positions.slice(5);
    for (const p of afterHang) expect(p.x).toBe(DESCENT_X);
    expect(h.yaws.at(-1)).toEqual({ rad: 0, easeMs: CLIMB_YAW_EASE_MS });
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "down", target: TARGET },
      { kind: "end", direction: "down" },
    ]);
    expect(h.falls()).toBe(0);
  });

  it("drops when the descent column is covered mid-descent", async () => {
    // 750..810 lies inside the descent column (700..1000) but outside the climb one (850..1000).
    const farCover = win({ x: 750, y: 1300, width: 60, height: 200, windowNumber: 7 });
    const h = perchedHarness();
    h.climber.start();
    await h.skipDwell();
    await h.runFrames(8);
    h.setWindows([farCover, TARGET_WINDOW]);
    await h.runFrames(10);
    expect(h.falls()).toBe(1);
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "down", target: TARGET },
      { kind: "end", direction: "down" },
    ]);
  });

  it("slides down by the hang fraction before the descent loop takes over", async () => {
    const h = perchedHarness();
    h.climber.start();
    await h.skipDwell();
    // The 400 ms hang covers 0.3 × 500 px; the first frames must not exceed it.
    await h.runFrames(4);
    expect(h.at().y).toBeCloseTo(PERCHED_POS.y + CFG.hang_frac * CHAR_HPX, 6);
  });

  it("measures the descent with the height the sit was adopted with, not the seated probe", async () => {
    // Seated, the live probe reads the head lower than standing; the sit was armed at 500.
    const h = perchedHarness({ charHpx: 300 });
    h.climber.start();
    await h.skipDwell();
    await h.runFrames(4);
    expect(h.at().x).toBe(DESCENT_X);
    expect(h.at().y).toBeCloseTo(PERCHED_POS.y + CFG.hang_frac * CHAR_HPX, 6);
  });

  it("carries her off the corner onto the outer face during the hang", async () => {
    // She walks the top to the corner, then the hang drops her onto the wall she climbs.
    const h = perchedHarness();
    h.climber.start();
    await h.skipDwell();
    expect(h.at().x).toBe(CORNER_X);

    await h.runFrames(2);
    const midway = h.at().x;
    expect(midway).toBeLessThan(CORNER_X);
    expect(midway).toBeGreaterThan(DESCENT_X);

    await h.runFrames(2);
    expect(h.at().x).toBe(DESCENT_X);
  });

  it("hands over to the faller when the window bottom hangs above the floor", async () => {
    const short = win({ height: 400 });
    const h = perchedHarness({ windows: [short] });
    h.climber.start();
    await h.skipDwell();
    await h.runToEnd();

    // The faller may snap the last stretch without a clip, so the descent loop has to
    // hand the body back to the baseline itself rather than stay frozen in the wall pose.
    expect(h.motions).toEqual([{ id: CLIMB_DOWN_MOTION_ID }, null]);
    // Feet stop at the window bottom (1300); the faller covers the rest.
    expect(h.at()).toEqual({ x: DESCENT_X, y: 880 });
    expect(h.falls()).toBe(1);
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "down", target: { ...TARGET, bottomY: 1300 } },
      { kind: "end", direction: "down" },
    ]);
  });

  it("returns the body to the baseline when the drop is too short for a landing clip", async () => {
    // Top edge 1350: the whole 150 px drop is the hang, so no landing leg ever runs.
    const h = perchedHarness({
      position: { x: CORNER_X, y: 930 },
      windows: [win({ y: 1350, height: 150 })],
    });
    h.climber.start();
    await h.skipDwell();
    await h.runToEnd();

    expect(h.motions).toEqual([{ id: CLIMB_DOWN_MOTION_ID }, null]);
    expect(h.outcomes).toEqual([
      {
        kind: "start",
        direction: "down",
        target: { ...TARGET, topY: 1350, rect: { x: 1000, y: 1350 } },
      },
      { kind: "end", direction: "down" },
    ]);
    expect(h.falls()).toBe(0);
  });

  it("leaves a finishing oneshot alone at the end of a normal descent", async () => {
    const h = perchedHarness();
    h.climber.start();
    await h.skipDwell();
    await h.runToEnd();
    expect(h.motions.at(-1)).toEqual({ id: CLIMB_DOWN_LANDING_MOTION_ID });
  });

  it("reaches the landing clip's own displacement before it plays", async () => {
    const h = perchedHarness();
    h.climber.start();
    await h.skipDwell();
    await h.runToEnd();
    expect(h.preloads).toContain(CLIMB_DOWN_LANDING_MOTION_ID);
    expect(h.positions.some((p) => Math.abs(p.y - (1080 - LAND_PX)) < 1)).toBe(true);
  });

  it("never descends under reduced motion", async () => {
    const h = perchedHarness({ reducedMotion: true });
    h.climber.start();
    await h.skipDwell();
    await h.runFrames(10);
    expect(h.releases()).toBe(0);
    expect(h.outcomes).toEqual([]);
  });

  it("never descends while a turn is in flight", async () => {
    const h = perchedHarness({ busy: true });
    h.climber.start();
    await h.skipDwell();
    await h.runFrames(10);
    expect(h.releases()).toBe(0);
    expect(h.outcomes).toEqual([]);
  });

  it("rearms the dwell for the next sit after a descent", async () => {
    const h = perchedHarness();
    h.climber.start();
    await h.skipDwell();
    await h.runToEnd();
    await h.runFrames(2);
    const released = h.releases();
    const events = h.outcomes.length;

    // Back on the ledge after another climb: the dwell restarts from that sit.
    h.setPos(PERCHED_POS);
    h.setPerched(true);
    await h.frame();
    await h.frame(50);
    expect(h.releases()).toBe(released);
    await h.frame(11);
    expect(h.releases()).toBe(released + 1);
    expect(h.outcomes.slice(events)).toEqual([
      { kind: "start", direction: "down", target: TARGET },
    ]);
  });
});

/** Sits directly above MONITOR, sharing its floor line (y = 0) under its own left edge. */
const UPPER: ScreenMonitor = {
  bounds: { x: -500, y: -1000, width: 1920, height: 1000 },
  workArea: { x: -500, y: -975, width: 1920, height: 975 },
  scaleFactor: 1,
};

const DESCENT_BUILTIN: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1728, height: 1117 },
  workArea: { x: 0, y: 50, width: 1728, height: 967 },
  scaleFactor: 2,
};

const DESCENT_UPPER_LEFT: ScreenMonitor = {
  bounds: { x: -992, y: -1080, width: 1920, height: 1080 },
  workArea: { x: -992, y: -1055, width: 1920, height: 1055 },
  scaleFactor: 1,
};

const DESCENT_EDGE: DescentEdge = {
  side: "right",
  edgeX: 0,
  topY: 0,
  bottomY: 1017,
};

const DESCENT_MONITOR_TARGET: ClimbTarget = {
  kind: "monitor",
  windowNumber: -1,
  width: 0,
  side: "right",
  edgeX: 0,
  topY: 0,
  bottomY: 1017,
  rect: { x: 0, y: 0 },
  app: null,
  title: null,
};

describe("createClimber — monitor descent", () => {
  const monitors = [DESCENT_BUILTIN, DESCENT_UPPER_LEFT];
  const upperFloorPosition = { x: -400, y: -ANCHOR.y };

  it("climbs down the lower monitor edge inside one travel", async () => {
    const h = makeHarness({ position: upperFloorPosition, windows: [], monitors });
    h.climber.start();
    const done = h.climber.descend(DESCENT_EDGE);
    await h.runToEnd();
    await done;

    expect(h.travelBeginCalls).toEqual([{ x: -50, y: 1017 - ANCHOR.y }]);
    // A climb down never rises above its start, so the frame needs no extra point.
    expect(h.travelBeginVia).toEqual([undefined]);
    expect(h.walkTargets).toEqual([-ANCHOR.x]);
    expect(h.walkTravelActive).toEqual([true]);
    expect(h.motions).toEqual([{ id: CLIMB_DOWN_MOTION_ID }, { id: CLIMB_DOWN_LANDING_MOTION_ID }]);
    expect(h.travelPointCalls).toEqual(h.pointCalls);
    expect(h.at()).toEqual({ x: -50, y: 1017 - ANCHOR.y });
    expect(h.travelEndCalls()).toBe(1);
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "down", target: DESCENT_MONITOR_TARGET },
      { kind: "end", direction: "down" },
    ]);
    // A monitor descent arms no perch and never stands up from one.
    expect(h.armed()).toBeNull();
    expect(h.standUps()).toBe(0);
    expect(h.falls()).toBe(0);
  });

  it("does not descend while climbing is switched off", async () => {
    const h = makeHarness({ position: upperFloorPosition, windows: [], monitors });
    h.climber.start();
    h.climber.setEnabled(false);

    void h.climber.descend(DESCENT_EDGE);
    await h.runFrames(3);

    expect(h.travelBeginCalls).toEqual([]);
  });

  it("walks past the edge and keeps the travel open until the fall ends", async () => {
    const h = makeHarness({
      position: upperFloorPosition,
      windows: [],
      monitors,
      rng: () => 0.75,
    });
    h.climber.start();
    let resolved = false;
    const done = h.climber.descend(DESCENT_EDGE).then(() => {
      resolved = true;
    });
    for (let i = 0; i < 100 && h.falls() === 0; i++) await h.frame();

    expect(h.travelBeginCalls).toEqual([{ x: -120, y: 1017 - ANCHOR.y }]);
    expect(h.walkTargets).toEqual([-ANCHOR.x]);
    expect(h.walkTravelActive).toEqual([true]);
    expect(h.motions).toEqual([{ id: WALK_MOTION_ID }]);
    expect(h.at().x).toBe(-120);
    expect(h.falls()).toBe(1);
    expect(h.travelEndCalls()).toBe(0);
    expect(resolved).toBe(false);

    h.settleDrop();
    await done;
    expect(h.travelEndCalls()).toBe(1);
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "down", target: DESCENT_MONITOR_TARGET },
      { kind: "end", direction: "down" },
    ]);
  });

  it("does nothing when the lower monitor is gone by the time the descent starts", async () => {
    const h = makeHarness({
      position: upperFloorPosition,
      windows: [],
      monitors: [DESCENT_UPPER_LEFT],
    });
    h.climber.start();
    await h.climber.descend(DESCENT_EDGE);

    expect(h.travelBeginCalls).toEqual([]);
    expect(h.outcomes).toEqual([]);
    expect(h.walkTargets).toEqual([]);
  });

  it("frames the step-off origin when the survey found the feet below the seam", async () => {
    // The step off drives the origin up to the seam, above both the start and the landing,
    // so the parked frame has to cover it or she is drawn off the top of the canvas.
    const h = makeHarness({
      position: { x: -400, y: -ANCHOR.y + 10 },
      windows: [],
      monitors,
      rng: () => 0.75,
    });
    h.climber.start();
    const done = h.climber.descend(DESCENT_EDGE);
    for (let i = 0; i < 100 && h.falls() === 0; i++) await h.frame();

    expect(h.travelBeginVia).toEqual([[{ x: -120, y: DESCENT_EDGE.topY - ANCHOR.y }]]);

    h.settleDrop();
    await done;
  });

  it("starts no travel when the character width measures zero", async () => {
    // A zero-width step off is a zero-length leg the runner can never pace off, and the
    // travel it parked would stay parked for good.
    const h = makeHarness({
      position: { x: -400, y: -ANCHOR.y + 10 },
      windows: [],
      monitors,
      rng: () => 0.75,
      charWpx: 0,
    });
    h.climber.start();
    void h.climber.descend(DESCENT_EDGE);
    await h.runFrames(20);

    expect(h.travelBeginCalls).toEqual([]);
    expect(h.outcomes).toEqual([]);
  });

  it("ends the step-off on the seam when the survey found the feet above it", async () => {
    // Feet 10 px above the seam still pass the floor tolerance, but a fall that starts
    // from there resolves to the upper monitor and never leaves it.
    const h = makeHarness({
      position: { x: -400, y: -ANCHOR.y - 10 },
      windows: [],
      monitors,
      rng: () => 0.75,
    });
    h.climber.start();
    const done = h.climber.descend(DESCENT_EDGE);
    for (let i = 0; i < 100 && h.falls() === 0; i++) await h.frame();

    expect(h.at()).toEqual({ x: -120, y: DESCENT_EDGE.topY - ANCHOR.y });

    h.settleDrop();
    await done;
  });

  it("does nothing when the feet are not on the upper floor line", async () => {
    const h = makeHarness({ position: { x: -400, y: -600 }, windows: [], monitors });
    h.climber.start();
    await h.climber.descend(DESCENT_EDGE);

    expect(h.travelBeginCalls).toEqual([]);
    expect(h.outcomes).toEqual([]);
    expect(h.walkTargets).toEqual([]);
  });

  it.each([
    ["a cancel", (h: Harness) => h.climber.cancel()],
    ["switching off", (h: Harness) => h.climber.setEnabled(false)],
    ["hiding the document", (h: Harness) => h.hide()],
  ])("an in-flight fall ends its travel when interrupted by %s", async (_label, interrupt) => {
    const h = makeHarness({
      position: upperFloorPosition,
      windows: [],
      monitors,
      rng: () => 0.75,
    });
    h.climber.start();
    let resolved = false;
    void h.climber.descend(DESCENT_EDGE).then(() => {
      resolved = true;
    });
    for (let i = 0; i < 100 && h.falls() === 0; i++) await h.frame();

    interrupt(h);
    // Bounded, so a cancel that never settles the fall fails on an assertion, not a timeout.
    for (let i = 0; i < 50 && !resolved; i++) await h.frame();

    expect(resolved).toBe(true);
    expect(h.fallerCancels()).toBe(1);
    expect(h.travelEndCalls()).toBe(1);
    // The interrupted fall was cancelled, not replaced with a second drop.
    expect(h.falls()).toBe(1);
  });
});

describe("createClimber — monitor wall", () => {
  const nearWindow = win({ x: 300, y: 900, width: 400, height: 600, windowNumber: 55 });
  const farWindow = win({ x: 700, y: 900, width: 400, height: 600, windowNumber: 56 });
  const cover = win({ x: 0, y: 0, width: 150, height: 100, windowNumber: 9 });

  type WallCase = [
    label: string,
    windows: WindowRect[],
    target: { kind: string; edgeX: number; topY?: number; windowNumber?: number },
  ];
  const wallCases: WallCase[] = [
    [
      "a foreign window nearer than the screen edge",
      [nearWindow],
      { kind: "window", windowNumber: 55, edgeX: 300 },
    ],
    [
      "the screen edge when it is nearer than any foreign window",
      [farWindow],
      { kind: "monitor", edgeX: 0, topY: 0 },
    ],
    [
      "the screen edge even when a foreign window sits in its wall column",
      [cover],
      { kind: "monitor", edgeX: 0, topY: 0 },
    ],
  ];

  it.each(wallCases)("climbs %s", async (_label, windows, target) => {
    const h = makeHarness({
      position: { x: 50, y: 1080 },
      windows,
      monitors: [MONITOR, UPPER],
    });
    h.climber.start();
    await h.skipInterval();
    expect(h.outcomes).toEqual([
      { kind: "start", direction: "up", target: expect.objectContaining(target) },
    ]);
  });

  it("climbs the screen edge onto the monitor above and ends standing on its floor line", async () => {
    const h = makeHarness({
      position: { x: 50, y: 1080 },
      windows: [],
      monitors: [MONITOR, UPPER],
    });
    h.climber.start();
    await h.skipInterval();
    await h.runToEnd();

    expect(h.outcomes).toEqual([
      { kind: "start", direction: "up", target: expect.objectContaining({ kind: "monitor" }) },
      { kind: "end", direction: "up" },
    ]);
    expect(h.pointCalls.length).toBeGreaterThan(0);
    // Feet land on the upper floor line (y = 0) at the climbed edge (x = 0).
    expect(h.at()).toEqual({ x: -ANCHOR.x, y: -ANCHOR.y });
  });

  it("never polls the window stack for a monitor target while it climbs", async () => {
    const h = makeHarness({
      position: { x: 50, y: 1080 },
      windows: [],
      monitors: [MONITOR, UPPER],
    });
    h.climber.start();
    await h.skipInterval();
    const afterStart = h.windowReads();

    // Well past several 700ms target-watch intervals; the climb itself is still running.
    await h.runFrames(30);
    expect(h.outcomes.map((o) => o.kind)).toEqual(["start"]);
    expect(h.windowReads()).toBe(afterStart);
  });

  it("carries the climb through a scale boundary inside a travel, landing inside the upper floor segment", async () => {
    // The reference mixed-scale layout: a scale-2 lower monitor beside a scale-1 upper
    // one. The legs run in screen points, so the crossing touches no scale at all.
    // The lower monitor's scale-2 footprint still cuts the upper monitor's floor
    // segment down to [-992, -400] — the stretch a per-frame move would flicker across.
    const LOWER_SCALE2: ScreenMonitor = {
      bounds: { x: 0, y: 0, width: 1728, height: 1117 },
      workArea: { x: 0, y: 50, width: 1728, height: 967 },
      scaleFactor: 2,
    };
    const UPPER_SCALE1: ScreenMonitor = {
      bounds: { x: -992, y: -1080, width: 1920, height: 1080 },
      workArea: { x: -992, y: -1055, width: 1920, height: 1055 },
      scaleFactor: 1,
    };
    // Floor 1017; the feet stand on it at (250, 1017).
    const h = makeHarness({
      position: { x: 50, y: 597 },
      windows: [],
      monitors: [LOWER_SCALE2, UPPER_SCALE1],
    });
    h.climber.start();
    await h.skipInterval();
    await h.runToEnd();

    expect(h.outcomes).toEqual([
      { kind: "start", direction: "up", target: expect.objectContaining({ kind: "monitor" }) },
      { kind: "end", direction: "up" },
    ]);
    expect(h.pointCalls.length).toBeGreaterThan(1);
    // Every write stays inside the climb's own span — a scale leak would overshoot it.
    const startY = 597;
    const endY = 0 - ANCHOR.y;
    for (const call of h.pointCalls) {
      expect(call.y).toBeLessThanOrEqual(startY + 1);
      expect(call.y).toBeGreaterThanOrEqual(endY - 1);
    }
    // The whole sequence parks the real window once, at the landing inside the segment,
    // and every leg move draws through the travel's virtual window rather than moving it.
    expect(h.travelBeginCalls).toEqual([{ x: -400, y: -ANCHOR.y }]);
    // The frame also covers the approach's stand-off origin (edgeX 0 + wall offset 75,
    // minus anchorX), on the far side of the corner from the landing.
    expect(h.travelBeginVia).toEqual([[{ x: -125, y: 597 }]]);
    expect(h.travelPointCalls).toEqual(h.pointCalls);
    expect(h.travelEndCalls()).toBe(1);
    // The pull-over corner (edgeX 0) sits outside the segment, so she walks in to it.
    expect(h.walkTargets[h.walkTargets.length - 1]).toBe(-400);
    // Feet land inside the upper monitor's usable floor segment, not the raw edge —
    // avoiding the very flicker the travel exists to cross without ever showing.
    expect(h.at()).toEqual({ x: -400, y: -ANCHOR.y });
  });

  it("ends the travel when a monitor-wall climb is cancelled mid-wall", async () => {
    const h = makeHarness({
      position: { x: 50, y: 1080 },
      windows: [],
      monitors: [MONITOR, UPPER],
    });
    h.climber.start();
    await h.skipInterval();
    await h.runFrames(4);
    expect(h.travelBeginCalls.length).toBe(1);
    expect(h.travelEndCalls()).toBe(0);

    h.climber.cancel();
    await h.runFrames(1);

    expect(h.travelEndCalls()).toBe(1);
  });

  it("ends a travel that arrives after a cancel", async () => {
    const h = makeHarness({
      position: { x: 50, y: 1080 },
      windows: [],
      monitors: [MONITOR, UPPER],
      holdTravelBegin: true,
    });
    h.climber.start();
    await h.skipInterval();
    expect(h.travelBeginCalls).toHaveLength(1);
    expect(h.travelEndCalls()).toBe(0);

    h.climber.cancel();
    h.settleTravelBegin();
    await h.runFrames(1);

    expect(h.travelEndCalls()).toBe(1);
  });
});

describe("createClimber — setEnabled", () => {
  it("takes her off the wall and stops scheduling when switched off mid-climb", async () => {
    const h = makeHarness();
    h.climber.start();
    await h.skipInterval();
    await h.runFrames(3);
    h.climber.setEnabled(false);

    expect(h.outcomes).toEqual([
      { kind: "start", direction: "up", target: TARGET },
      { kind: "end", direction: "up" },
    ]);
    expect(h.falls()).toBe(1);
    expect(h.hasTick()).toBe(false);

    const events = h.outcomes.length;
    await h.skipInterval();
    expect(h.outcomes).toHaveLength(events);
  });

  it("leaves her seated when switched off on a perch", async () => {
    const h = perchedHarness();
    h.climber.start();
    await h.frame();
    h.climber.setEnabled(false);
    await h.skipDwell();

    expect(h.falls()).toBe(0);
    expect(h.releases()).toBe(0);
    expect(h.outcomes).toEqual([]);
    expect(h.motions).toEqual([]);
  });

  it("resumes scheduling when switched back on", async () => {
    const h = makeHarness();
    h.climber.start();
    h.climber.setEnabled(false);
    h.climber.setEnabled(true);
    await h.skipInterval();

    expect(h.hasTick()).toBe(true);
    expect(h.outcomes).toEqual([{ kind: "start", direction: "up", target: TARGET }]);
  });
});
