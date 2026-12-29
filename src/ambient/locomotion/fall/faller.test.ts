import { describe, expect, it, vi } from "vitest";

const { log } = vi.hoisted(() => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock("../../../logger", () => ({ createLogger: () => log }));

import type { FallConfig } from "../../../config/validators/avatar/types";
import type { MotionKind, WindowRect } from "../../../contract";
import type { Footprint } from "../../../io/window/geometry/footprint";
import type { ScreenMonitor } from "../../../io/window/geometry/screen-geometry";
import type { MotionClaim, RenderMotionSignal, TickContext, TickFn } from "../../../renderer";
import {
  createFaller,
  FALL_MOTION_ID,
  type FallerDeps,
  LAND_MOTION_ID,
  pickLandingSurface,
  planFall,
  stepFall,
} from "./faller";

const CFG: FallConfig = {
  gravity_px_s2: 2400,
  max_speed_px_s: 1800,
  min_drop_frac: 0.2,
  cue_cooldown_ms: 60_000,
  land_room_frac: 0.5,
  step_off_probability: 0,
};

/** Floor tolerance shared with the walker's grounded test. */
const TOLERANCE = 24;

/** A foreign window, sized and placed by the caller. */
function windowAt(over: Partial<WindowRect> & { x: number; y: number; width: number }): WindowRect {
  return {
    height: 400,
    name: "Meeting notes",
    ownerName: "Notes",
    pid: 11,
    windowNumber: 1,
    ownLabel: null,
    ...over,
  };
}

describe("pickLandingSurface", () => {
  // Feet at x 700 falling from y 720; a surface needs 80 px of standing room either side.
  const base = { x: 700, feetY: 720, floorY: 1500, roomPx: 80, minStandingTop: 420 };

  it("catches the fall on the highest window top below the feet", () => {
    const near = windowAt({ x: 400, y: 1100, width: 600, windowNumber: 5 });
    const far = windowAt({ x: 400, y: 1300, width: 600, windowNumber: 6 });

    expect(pickLandingSurface({ ...base, windows: [far, near] })).toEqual({
      kind: "window",
      y: 1100,
      target: near,
    });
  });

  it("passes a top with less standing room than the fall needs on one side", () => {
    // 640..840 leaves only 60 px to the left of the fall.
    const sliver = windowAt({ x: 640, y: 1100, width: 200 });

    expect(pickLandingSurface({ ...base, windows: [sliver] })).toEqual({ kind: "floor", y: 1500 });
  });

  it("passes a top the fall would meet under a window in front of it", () => {
    // Its own top is above the feet, so it catches nothing, and it reaches down across
    // the host's top edge at the fall's x.
    const front = windowAt({ x: 650, y: 600, width: 300, height: 600, windowNumber: 7 });
    const host = windowAt({ x: 400, y: 1100, width: 600, windowNumber: 5 });

    expect(pickLandingSurface({ ...base, windows: [front, host] })).toEqual({
      kind: "floor",
      y: 1500,
    });
  });

  it("passes a top the work area would clamp her off", () => {
    const high = windowAt({ x: 400, y: 1000, width: 600 });

    expect(pickLandingSurface({ ...base, windows: [high], minStandingTop: 1200 })).toEqual({
      kind: "floor",
      y: 1500,
    });
  });

  it("ignores windows whose tops are above the feet", () => {
    const above = windowAt({ x: 400, y: 600, width: 600 });

    expect(pickLandingSurface({ ...base, windows: [above] })).toEqual({ kind: "floor", y: 1500 });
  });

  it("ignores a top below the floor line", () => {
    const below = windowAt({ x: 400, y: 1600, width: 600 });

    expect(pickLandingSurface({ ...base, windows: [below] })).toEqual({ kind: "floor", y: 1500 });
  });

  it("takes the front-most of two tops at the same height", () => {
    const front = windowAt({ x: 400, y: 1100, width: 600, windowNumber: 5 });
    const behind = windowAt({ x: 300, y: 1100, width: 800, windowNumber: 6 });

    expect(pickLandingSurface({ ...base, windows: [front, behind] })).toEqual({
      kind: "window",
      y: 1100,
      target: front,
    });
  });

  it("lands on the floor when the stack is empty", () => {
    expect(pickLandingSurface({ ...base, windows: [] })).toEqual({ kind: "floor", y: 1500 });
  });
});

describe("planFall", () => {
  const base = { windowY: 600, surfaceY: 1500, charHpx: 500, cfg: CFG, tolerancePx: TOLERANCE };

  it("falls the whole gap between the feet and the floor", () => {
    expect(planFall({ ...base, feetY: 1200 })).toEqual({
      kind: "fall",
      toY: 900,
      heightPx: 300,
    });
  });

  it("measures the drop against the surface that catches it", () => {
    expect(planFall({ ...base, feetY: 1200, surfaceY: 1300 })).toEqual({
      kind: "fall",
      toY: 700,
      heightPx: 100,
    });
  });

  it("snaps a drop shorter than min_drop_frac of the character height", () => {
    // 500 × 0.2 = 100 px threshold; 60 px is past the tolerance but under it.
    expect(planFall({ ...base, feetY: 1440 })).toEqual({ kind: "snap", toY: 660, heightPx: 60 });
  });

  it("falls a drop that reaches the threshold exactly", () => {
    expect(planFall({ ...base, feetY: 1400 })).toEqual({
      kind: "fall",
      toY: 700,
      heightPx: 100,
    });
  });

  it("measures the threshold against the character's on-screen height", () => {
    // A smaller character makes the same 60 px drop worth falling.
    expect(planFall({ ...base, feetY: 1440, charHpx: 100 })).toEqual({
      kind: "fall",
      toY: 660,
      heightPx: 60,
    });
  });

  it("does nothing when the feet already rest within the floor tolerance", () => {
    expect(planFall({ ...base, feetY: 1490 })).toEqual({ kind: "none" });
    expect(planFall({ ...base, feetY: 1476 })).toEqual({ kind: "none" });
  });

  it("snaps feet that hang below the floor back up onto it", () => {
    expect(planFall({ ...base, feetY: 1600 })).toEqual({ kind: "snap", toY: 500, heightPx: -100 });
  });

  it("does nothing when the feet hang below the floor within the tolerance", () => {
    expect(planFall({ ...base, feetY: 1520 })).toEqual({ kind: "none" });
  });
});

describe("stepFall", () => {
  it("accelerates downward by gravity × dt", () => {
    expect(stepFall({ y: 0, v: 0, toY: 1000 }, 0.1, CFG)).toEqual({ y: 24, v: 240, landed: false });
  });

  it("never exceeds the terminal velocity", () => {
    expect(stepFall({ y: 0, v: 1750, toY: 100_000 }, 0.1, CFG).v).toBe(1800);
  });

  it("clamps at the destination and reports the touchdown", () => {
    expect(stepFall({ y: 990, v: 1800, toY: 1000 }, 0.1, CFG)).toEqual({
      y: 1000,
      v: 1800,
      landed: true,
    });
  });
});

// ── runtime loop ──────────────────────────────────────────────────────────────

const MONITOR: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1920, height: 1600 },
  workArea: { x: 0, y: 0, width: 1920, height: 1500 },
  scaleFactor: 1,
};

/** Feet sit this far below the canvas top — the framing margin leaves the rest as headroom. */
const FEET_Y = 420;
/** Current on-screen character height; the 0.2 fraction makes the snap threshold 100 px. */
const CHAR_HPX = 500;
/** Window whose feet (300 + 420 = 720) float 780 px above the floor line. */
const WINDOW_POS = { x: 500, y: 300 };
/** Window y that puts the feet on the floor. */
const GROUNDED_Y = 1080;

/** A work area deep enough that a fall through it outlasts several poll cadences. */
const TALL_MONITOR: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1920, height: 6100 },
  workArea: { x: 0, y: 0, width: 1920, height: 6000 },
  scaleFactor: 1,
};

/** MONITOR without a dock, so its floor line is the seam a monitor stacked below shares. */
const UPPER_MONITOR: ScreenMonitor = {
  ...MONITOR,
  bounds: { x: 0, y: 0, width: 1920, height: 1500 },
};
/** A monitor stacked directly under UPPER_MONITOR, its top edge on the upper floor line. */
const LOWER_MONITOR: ScreenMonitor = {
  bounds: { x: 0, y: 1500, width: 1920, height: 1600 },
  workArea: { x: 0, y: 1500, width: 1920, height: 1500 },
  scaleFactor: 1,
};
/** Window y that puts the feet on the lower monitor's floor. */
const LOWER_GROUNDED_Y = 2580;
const LOWER_FLOOR = { kind: "floor", y: 3000 } as const;

/** The side-by-side mixed-scale layout: the 2x screen's point bounds end at x 1728. */
const LEFT_2X: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1728, height: 1117 },
  workArea: { x: 0, y: 0, width: 1728, height: 1117 },
  scaleFactor: 2,
};
/** The 1x screen beside it, from x 1728 to 3648; her feet stand on its floor (1080). */
const RIGHT_1X: ScreenMonitor = {
  bounds: { x: 1728, y: 0, width: 1920, height: 1080 },
  workArea: { x: 1728, y: 0, width: 1920, height: 1080 },
  scaleFactor: 1,
};
/** Window y that puts the feet on the 1x screen's floor (1080). */
const MIXED_FLOOR_GROUNDED_Y = 660;

/** A scale-2 screen whose points floor sits at 750. */
const SCALED_MONITOR: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 960, height: 800 },
  workArea: { x: 0, y: 0, width: 960, height: 750 },
  scaleFactor: 2,
};

/** On-screen character width; the 0.5 fraction asks for 80 px of room either side. */
const CHAR_WPX = 160;

/** One wide monitor under the travel: the feet stay on it at screen x 1500 and 1800, and its floor sits below the host top. */
const TRAVEL_MONITOR: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 2000, height: 1600 },
  workArea: { x: 0, y: 0, width: 2000, height: 1500 },
  scaleFactor: 1,
};

/** A window top under the fall (feet at x 700), 380 px below the feet. */
const CATCHER = windowAt({
  x: 400,
  y: 1100,
  width: 600,
  name: "Chat",
  ownerName: "Messages",
  windowNumber: 5,
});
/** Window y that stands her on the catcher's top edge. */
const CAUGHT_Y = 680;
/** The default monitor's work-area floor, as the faller reports the surface it landed on. */
const FLOOR = { kind: "floor", y: 1500 } as const;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Registry kinds of the clips these tests hand the body to. */
const MOTION_KINDS: Record<string, MotionKind> = {
  idle: "ambient",
  falling: "reactive",
  landing: "oneshot",
  drag: "reactive",
  happy: "oneshot",
};

function makeHarness(
  over: {
    position?: { x: number; y: number };
    /** Canvas-local y of the feet anchor. null models an unloaded VRM. */
    feetY?: number | null;
    /** Canvas-local x of the feet anchor. null models an unloaded VRM. */
    feetX?: number | null;
    /** null models a probe the renderer cannot take (no VRM / projection failed). */
    charHpx?: number | null;
    reducedMotion?: boolean;
    /** Models playMotion silently dropping the falling request (dead clip). */
    motionRefused?: boolean;
    /** null models a width the renderer cannot measure (no VRM / projection failed). */
    charWpx?: number | null;
    monitor?: ScreenMonitor;
    monitors?: ScreenMonitor[];
    windows?: () => Promise<WindowRect[]>;
    /** Feet in screen points, for a case whose window origin does not carry them. */
    feet?: { x: number; y: number };
    /** Overrides the whole footprint read, e.g. one that never resolves. */
    footprintRead?: () => Promise<Footprint | null>;
  } = {},
) {
  let tick: TickFn | null = null;
  const motions: Array<RenderMotionSignal | null> = [];
  const positions: Array<{ x: number; y: number }> = [];
  /** The claim of the clip a `playMotion` started; anything else taking the body drops it. */
  let claim: MotionClaim | null = null;
  let currentMotion: { id: string; vrma_path: string } | null = {
    id: "idle",
    vrma_path: "/motions/calm.vrma",
  };
  let clock = 1_000_000;
  let windowReads = 0;
  log.warn.mockClear();
  const starts = vi.fn();
  const lands = vi.fn();
  const cues = vi.fn();
  const ends = vi.fn();

  const origin = over.position ?? WINDOW_POS;

  const deps: FallerDeps = {
    renderer: {
      onTick: (fn) => {
        tick = fn;
        return () => {
          tick = null;
        };
      },
      playMotion: (m) => {
        motions.push(m);
        if (over.motionRefused) return null;
        currentMotion = m ? { id: m.id, vrma_path: `/motions/${m.id}.vrma` } : null;
        if (!m) {
          claim = null;
          return null;
        }
        const own: MotionClaim = {
          id: m.id,
          isActive: () => claim === own,
          release: () => {
            if (claim !== own) return false;
            claim = null;
            currentMotion = null;
            motions.push(null);
            return true;
          },
        };
        claim = own;
        return own;
      },
      getCurrentMotion: () =>
        currentMotion
          ? {
              ...currentMotion,
              kind: MOTION_KINDS[currentMotion.id] ?? ("oneshot" as MotionKind),
              transient: false,
            }
          : null,
    },
    getWindow: () => ({
      frame: async () => ({ x: origin.x, y: origin.y, width: 400, height: 600 }),
      moveTo: async (x, y) => {
        positions.push({ x, y });
      },
    }),
    footprint:
      over.footprintRead ??
      (async () => {
        const x = over.feetX === undefined ? 200 : over.feetX;
        const y = over.feetY === undefined ? FEET_Y : over.feetY;
        const charHpx = over.charHpx === undefined ? CHAR_HPX : over.charHpx;
        const charWpx = over.charWpx === undefined ? CHAR_WPX : over.charWpx;
        if (x === null || y === null || charHpx === null || charWpx === null) return null;
        const feet = over.feet ?? { x: origin.x + x, y: origin.y + y };
        return {
          feet,
          box: { x: feet.x - charWpx / 2, y: feet.y - charHpx, width: charWpx, height: charHpx },
          seat: { x: origin.x + 200, y: origin.y + 300 },
        };
      }),
    listMonitors: async () => over.monitors ?? [over.monitor ?? MONITOR],
    listWindows: async () => {
      windowReads++;
      return (await over.windows?.()) ?? [];
    },
    getConfig: () => CFG,
    getFloorTolerancePx: () => TOLERANCE,
    reducedMotion: () => over.reducedMotion ?? false,
    now: () => clock,
    onStart: starts,
    onLand: lands,
    onCue: cues,
    onEnd: ends,
  };

  const faller = createFaller(deps);
  let elapsed = 0;
  const frame = async (dt = 1 / 60): Promise<void> => {
    elapsed += dt;
    tick?.({ vrm: {} as never, dt, elapsed } as TickContext);
    for (let i = 0; i < 6; i++) await Promise.resolve();
  };
  /** Fall until the touchdown, or give up after a second of frames. */
  const fallToFloor = async (): Promise<void> => {
    for (let i = 0; i < 120 && positions.at(-1)?.y !== GROUNDED_Y; i++) await frame();
  };
  /** Fall until the window origin reaches `y`, or give up after two seconds of frames. */
  const fallTo = async (y: number): Promise<void> => {
    for (let i = 0; i < 240 && positions.at(-1)?.y !== y; i++) await frame();
  };
  /** Drop, then wait for the fall to settle: either its tick is installed, or it ended without one. */
  const beginFall = async (): Promise<{ done: Promise<unknown> }> => {
    let ended = false;
    const done = faller.drop().finally(() => {
      ended = true;
    });
    await vi.waitFor(() => expect(ended || tick !== null).toBe(true));
    return { done };
  };

  return {
    faller,
    motions,
    positions,
    starts,
    lands,
    cues,
    ends,
    frame,
    beginFall,
    fallToFloor,
    fallTo,
    windowReads: () => windowReads,
    advanceClock: (ms: number) => {
      clock += ms;
    },
    setCurrentMotion: (m: { id: string; vrma_path: string } | null) => {
      currentMotion = m;
      claim = null;
    },
    hasTick: () => tick !== null,
  };
}

describe("createFaller", () => {
  it("plays the falling clip and reports the start when the drop lands mid-air", async () => {
    const h = makeHarness();
    await h.beginFall();
    expect(h.motions).toEqual([{ id: FALL_MOTION_ID }]);
    expect(h.starts).toHaveBeenCalledTimes(1);
    expect(h.hasTick()).toBe(true);
  });

  it("accelerates down to the floor, then plays landing and reports the height", async () => {
    const h = makeHarness();
    const { done } = await h.beginFall();
    let settled = false;
    void done.then(() => {
      settled = true;
    });
    await h.frame();
    expect(settled).toBe(false);
    await h.fallToFloor();
    await done;
    expect(settled).toBe(true);

    expect(h.positions.at(-1)).toEqual({ x: WINDOW_POS.x, y: GROUNDED_Y });
    expect(h.positions.length).toBeGreaterThan(5);
    for (const p of h.positions) {
      expect(p.x).toBe(WINDOW_POS.x);
      expect(p.y).toBeGreaterThan(WINDOW_POS.y);
      expect(p.y).toBeLessThanOrEqual(GROUNDED_Y);
    }
    // Gravity, not a constant speed: later frames cover more ground than early ones.
    const first = h.positions[1].y - h.positions[0].y;
    const last = h.positions.at(-2)!.y - h.positions.at(-3)!.y;
    expect(last).toBeGreaterThan(first);

    expect(h.motions).toEqual([{ id: FALL_MOTION_ID }, { id: LAND_MOTION_ID }]);
    expect(h.lands).toHaveBeenCalledWith({ heightPx: 780, surface: FLOOR, fell: true });
    expect(h.ends).toHaveBeenCalledTimes(1);
    expect(h.hasTick()).toBe(false);
  });

  it("clamps a long frame delta so a throttled gap does not teleport to the floor", async () => {
    const h = makeHarness();
    await h.beginFall();
    await h.frame(5);
    expect(h.positions.at(-1)!.y).toBeLessThan(GROUNDED_Y);
    expect(h.lands).not.toHaveBeenCalled();
  });

  it("snaps the feet to the floor without a clip for a drop under the min fraction", async () => {
    // Feet 60 px above the floor: past the tolerance, under the 100 px threshold.
    const h = makeHarness({ position: { x: 500, y: 1020 } });
    await h.faller.drop();
    expect(h.positions).toEqual([{ x: 500, y: GROUNDED_Y }]);
    expect(h.motions).toEqual([]);
    expect(h.starts).not.toHaveBeenCalled();
    expect(h.lands).not.toHaveBeenCalled();
    expect(h.cues).not.toHaveBeenCalled();
  });

  it("falls the same short drop when the character is small on screen", async () => {
    const h = makeHarness({ position: { x: 500, y: 1020 }, charHpx: 100 });
    const { done } = await h.beginFall();
    expect(h.motions).toEqual([{ id: FALL_MOTION_ID }]);
    await h.fallToFloor();
    await done;
    expect(h.lands).toHaveBeenCalledWith({ heightPx: 60, surface: FLOOR, fell: true });
  });

  it("does nothing when the feet already rest on the floor", async () => {
    const h = makeHarness({ position: { x: 500, y: GROUNDED_Y - 10 } });
    await h.faller.drop();
    expect(h.positions).toEqual([]);
    expect(h.motions).toEqual([]);
    expect(h.ends).not.toHaveBeenCalled();
  });

  it("places her on the floor from mid-air with no clip and nothing to report", async () => {
    const h = makeHarness();
    await h.faller.drop({ place: true });
    expect(h.positions).toEqual([{ x: WINDOW_POS.x, y: GROUNDED_Y }]);
    expect(h.motions).toEqual([]);
    expect(h.starts).not.toHaveBeenCalled();
    expect(h.lands).not.toHaveBeenCalled();
    expect(h.cues).not.toHaveBeenCalled();
  });

  it("places her on the floor even where a window top would have caught her", async () => {
    const h = makeHarness({ windows: async () => [CATCHER] });
    await h.faller.drop({ place: true });
    expect(h.positions).toEqual([{ x: WINDOW_POS.x, y: GROUNDED_Y }]);
    expect(h.windowReads()).toBe(0);
    expect(h.lands).not.toHaveBeenCalled();
  });

  it("falls in points on a scaled screen", async () => {
    // Scale 2 ⇒ floor 750 and feet 450: a 300-point drop, landing at (250, 330).
    const h = makeHarness({ position: { x: 250, y: 30 }, monitor: SCALED_MONITOR });
    const { done } = await h.beginFall();
    expect(h.motions).toEqual([{ id: FALL_MOTION_ID }]);

    // v = 2400 × 0.05 = 120 px/s ⇒ 6 points this frame.
    await h.frame(0.05);
    expect(h.positions.at(-1)).toEqual({ x: 250, y: 36 });

    for (let i = 0; i < 120 && h.positions.at(-1)?.y !== 330; i++) await h.frame();
    await done;
    expect(h.positions.at(-1)).toEqual({ x: 250, y: 330 });
    expect(h.lands).toHaveBeenCalledWith({
      heightPx: 300,
      surface: { kind: "floor", y: 750 },
      fell: true,
    });
  });

  it("snaps to the floor in points on a scaled screen", async () => {
    // Feet 60 points above the floor (750): past tolerance, under the 100-point snap threshold.
    const h = makeHarness({ position: { x: 250, y: 270 }, monitor: SCALED_MONITOR });
    await h.faller.drop();

    expect(h.positions).toEqual([{ x: 250, y: 330 }]);
    expect(h.motions).toEqual([]);
  });

  it("snaps to the floor and still reports the landing under reduced motion", async () => {
    const h = makeHarness({ reducedMotion: true });
    await h.faller.drop();
    expect(h.positions).toEqual([{ x: WINDOW_POS.x, y: GROUNDED_Y }]);
    expect(h.motions).toEqual([]);
    expect(h.lands).toHaveBeenCalledWith({ heightPx: 780, surface: FLOOR, fell: true });
    expect(h.cues).toHaveBeenCalledWith(780, false, FLOOR);
    expect(h.starts).not.toHaveBeenCalled();
  });

  it("lands a fall that starts during a travel under her, not under the travel's view", async () => {
    // Real content origin (1000, 200); the travel's virtual window sits at (1300, 200), so
    // her feet stand at screen (1500, 720). The host top spans x 1400..1600 — under her,
    // and out of reach of the view-shifted 1800.
    const host = windowAt({ x: 1400, y: 900, width: 200, windowNumber: 5 });
    const h = makeHarness({
      position: { x: 1300, y: 200 },
      feet: { x: 1500, y: 720 },
      reducedMotion: true,
      monitor: TRAVEL_MONITOR,
      windows: async () => [host],
    });

    await expect(h.faller.drop()).resolves.toBe(true);

    // Her feet stand on the host top: the window y that grounds them is 900 − (720 − 200).
    expect(h.positions).toEqual([{ x: 1300, y: 380 }]);
    expect(h.lands).toHaveBeenCalledWith({
      heightPx: 180,
      surface: { kind: "window", y: 900, target: host },
      fell: true,
    });
  });

  it("holds the cue back inside the cooldown window and lets it through after", async () => {
    const h = makeHarness({ reducedMotion: true });
    await h.faller.drop();
    h.advanceClock(30_000);
    await h.faller.drop();
    expect(h.lands).toHaveBeenCalledTimes(2);
    expect(h.cues).toHaveBeenCalledTimes(1);

    h.advanceClock(30_000);
    await h.faller.drop();
    expect(h.cues).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["the user's own drag release", { byUser: true }, true],
    ["a drop she started herself", {}, false],
  ] as const)("a drop that falls reports onCue(heightPx, byUser) for %s", async (_name, opts, byUser) => {
    const h = makeHarness({ reducedMotion: true });
    await h.faller.drop(opts);
    expect(h.lands).toHaveBeenCalledWith({ heightPx: 780, surface: FLOOR, fell: true });
    expect(h.cues).toHaveBeenCalledWith(780, byUser, FLOOR);
  });

  it("lands a drop asked for without a cue and calls no onCue for it", async () => {
    const h = makeHarness();
    const done = h.faller.drop({ suppressCue: true });
    await vi.waitFor(() => expect(h.hasTick()).toBe(true));
    await h.fallToFloor();
    await done;
    expect(h.lands).toHaveBeenCalledWith({ heightPx: 780, surface: FLOOR, fell: true });
    expect(h.cues).not.toHaveBeenCalled();
  });

  it("keeps descending while the pickup clip holds the body — the drag start ends it", async () => {
    const h = makeHarness();
    const { done } = await h.beginFall();
    await h.frame();
    const movedSoFar = h.positions.length;

    h.setCurrentMotion({ id: "drag", vrma_path: "/motions/drag.vrma" });
    await h.frame();
    // The pickup owns the body — the faller must not take the clip back from it.
    expect(h.motions).toEqual([{ id: FALL_MOTION_ID }]);
    expect(h.positions.length).toBeGreaterThan(movedSoFar);
    expect(h.ends).not.toHaveBeenCalled();

    // user.drag_start is what takes her out of the fall.
    h.faller.cancel();
    await done;
    expect(h.ends).toHaveBeenCalledTimes(1);
    expect(h.motions).toEqual([{ id: FALL_MOTION_ID }]);
    const moved = h.positions.length;
    await h.frame();
    expect(h.positions.length).toBe(moved);
    expect(h.lands).not.toHaveBeenCalled();
  });

  it("leaves an express clip that arrives mid-descent alone and keeps falling", async () => {
    const h = makeHarness();
    await h.beginFall();
    await h.frame();
    const movedSoFar = h.positions.length;

    // A backend turn's oneshot: lower priority, but the faller does not fight it.
    h.setCurrentMotion({ id: "happy", vrma_path: "/motions/happy.vrma" });
    await h.frame();
    await h.frame();

    expect(h.motions).toEqual([{ id: FALL_MOTION_ID }]);
    expect(h.positions.length).toBeGreaterThan(movedSoFar);
    expect(h.ends).not.toHaveBeenCalled();
  });

  it("keeps falling when the drag-release envelopes return the body to the baseline", async () => {
    const h = makeHarness();
    const { done } = await h.beginFall();
    await h.frame();
    const movedSoFar = h.positions.length;

    // The ambient baseline is the one clip the descent takes back.
    h.setCurrentMotion({ id: "idle", vrma_path: "/motions/calm.vrma" });
    await h.frame();

    expect(h.motions).toEqual([{ id: FALL_MOTION_ID }, { id: FALL_MOTION_ID }]);
    expect(h.positions.length).toBeGreaterThan(movedSoFar);
    expect(h.ends).not.toHaveBeenCalled();

    await h.fallToFloor();
    await done;
    expect(h.lands).toHaveBeenCalledWith({ heightPx: 780, surface: FLOOR, fell: true });
  });

  it("cancel() ends a running fall and releases the falling clip", async () => {
    const h = makeHarness();
    const { done } = await h.beginFall();
    await h.frame();
    const movedSoFar = h.positions.length;

    h.faller.cancel();
    await done;
    expect(h.motions).toEqual([{ id: FALL_MOTION_ID }, null]);
    expect(h.ends).toHaveBeenCalledTimes(1);

    await h.frame();
    expect(h.positions.length).toBe(movedSoFar);
    h.faller.cancel();
    expect(h.ends).toHaveBeenCalledTimes(1);
  });

  it("drops a fall whose plan was still in flight when a cancel landed", async () => {
    const h = makeHarness();
    const pending = h.faller.drop();
    h.faller.cancel();
    await pending;

    expect(h.motions).toEqual([]);
    expect(h.positions).toEqual([]);
    expect(h.starts).not.toHaveBeenCalled();
    expect(h.ends).not.toHaveBeenCalled();
  });

  it("runs a drop requested during a cancelled start once that start has stopped", async () => {
    const read = deferred<Footprint | null>();
    let readStarted = false;
    const h = makeHarness({
      footprintRead: () => {
        readStarted = true;
        return read.promise;
      },
    });
    const first = h.faller.drop({ place: true });
    await vi.waitFor(() => expect(readStarted).toBe(true));
    h.faller.cancel();
    const second = h.faller.drop({ place: true });

    read.resolve({
      feet: { x: WINDOW_POS.x + 200, y: WINDOW_POS.y + FEET_Y },
      box: {
        x: WINDOW_POS.x + 200 - 80,
        y: WINDOW_POS.y + FEET_Y - CHAR_HPX,
        width: CHAR_WPX,
        height: CHAR_HPX,
      },
      seat: { x: WINDOW_POS.x + 200, y: WINDOW_POS.y + 300 },
    });

    await expect(first).resolves.toBe(false);
    await expect(second).resolves.toBe(true);
    expect(h.positions).toEqual([{ x: WINDOW_POS.x, y: GROUNDED_Y }]);
  });

  it("refuses a waiting drop when another cancel lands", async () => {
    const read = deferred<Footprint | null>();
    let readStarted = false;
    const h = makeHarness({
      footprintRead: () => {
        readStarted = true;
        return read.promise;
      },
    });
    const first = h.faller.drop({ place: true });
    await vi.waitFor(() => expect(readStarted).toBe(true));
    h.faller.cancel();
    const second = h.faller.drop({ place: true });
    h.faller.cancel();

    read.resolve({
      feet: { x: WINDOW_POS.x + 200, y: WINDOW_POS.y + FEET_Y },
      box: {
        x: WINDOW_POS.x + 200 - 80,
        y: WINDOW_POS.y + FEET_Y - CHAR_HPX,
        width: CHAR_WPX,
        height: CHAR_HPX,
      },
      seat: { x: WINDOW_POS.x + 200, y: WINDOW_POS.y + 300 },
    });

    await expect(first).resolves.toBe(false);
    await expect(second).resolves.toBe(false);
    expect(h.positions).toEqual([]);
  });

  it("ignores a drop while a fall is already running", async () => {
    const h = makeHarness();
    const { done } = await h.beginFall();
    await h.faller.drop();
    expect(h.motions).toEqual([{ id: FALL_MOTION_ID }]);
    expect(h.starts).toHaveBeenCalledTimes(1);
    h.faller.cancel();
    await done;
  });

  it("reaches the floor even when the clip request never takes", async () => {
    const h = makeHarness({ motionRefused: true });
    const { done } = await h.beginFall();
    expect(h.starts).toHaveBeenCalledTimes(1);

    await h.fallToFloor();
    await done;
    expect(h.positions.at(-1)).toEqual({ x: WINDOW_POS.x, y: GROUNDED_Y });
    expect(h.lands).toHaveBeenCalledWith({ heightPx: 780, surface: FLOOR, fell: true });
    expect(h.ends).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the feet anchor is unavailable", { feetY: null }],
    ["the character height cannot be probed", { charHpx: null }],
  ])("skips the fall when %s", async (_label, over) => {
    const h = makeHarness(over);
    await h.faller.drop();
    expect(h.motions).toEqual([]);
    expect(h.positions).toEqual([]);
  });

  it("stops on the first window top below and reports it as the landing surface", async () => {
    const h = makeHarness({ windows: async () => [CATCHER] });
    const { done } = await h.beginFall();
    await h.fallTo(CAUGHT_Y);
    await done;

    expect(h.positions.at(-1)).toEqual({ x: WINDOW_POS.x, y: CAUGHT_Y });
    expect(h.motions).toEqual([{ id: FALL_MOTION_ID }, { id: LAND_MOTION_ID }]);
    expect(h.lands).toHaveBeenCalledWith({
      heightPx: 380,
      surface: { kind: "window", y: 1100, target: CATCHER },
      fell: true,
    });
    expect(h.ends).toHaveBeenCalledTimes(1);
  });

  it("hands the window surface to the snap that is too short to fall", async () => {
    // Feet 60 px above the catcher's top: past the tolerance, under the 100 px threshold.
    const h = makeHarness({ position: { x: 500, y: 620 }, windows: async () => [CATCHER] });
    await h.faller.drop();

    expect(h.positions).toEqual([{ x: 500, y: CAUGHT_Y }]);
    expect(h.motions).toEqual([]);
    expect(h.lands).toHaveBeenCalledWith({
      heightPx: 60,
      surface: { kind: "window", y: 1100, target: CATCHER },
      fell: false,
    });
    // A snap is no drop worth talking about, whatever it landed on.
    expect(h.cues).not.toHaveBeenCalled();
  });

  it("skips the drop when her footprint cannot be read", async () => {
    // The reader returns nothing when any probe is missing, the width included.
    const h = makeHarness({ windows: async () => [CATCHER], charWpx: null });
    await expect(h.faller.drop()).resolves.toBe(false);

    expect(h.positions).toEqual([]);
    expect(h.motions).toEqual([]);
    expect(h.windowReads()).toBe(0);
  });

  it("retargets to the floor when the window that would catch her goes away", async () => {
    let stack = [CATCHER];
    const h = makeHarness({ windows: async () => stack });
    const { done } = await h.beginFall();
    stack = [];

    // A frame long enough to reach the poll cadence; the descent itself steps by MAX_STEP_DT_S.
    await h.frame(0.8);
    expect(h.positions.at(-1)!.y).toBeLessThan(CAUGHT_Y);
    await h.fallToFloor();
    await done;

    expect(h.positions.at(-1)).toEqual({ x: WINDOW_POS.x, y: GROUNDED_Y });
    expect(h.lands).toHaveBeenCalledWith({ heightPx: 780, surface: FLOOR, fell: true });
  });

  it("catches a window that slid under her after the drop began", async () => {
    let stack: WindowRect[] = [];
    const h = makeHarness({ windows: async () => stack });
    const { done } = await h.beginFall();
    stack = [CATCHER];

    await h.frame(0.8);
    await h.fallTo(CAUGHT_Y);
    await done;

    expect(h.positions.at(-1)).toEqual({ x: WINDOW_POS.x, y: CAUGHT_Y });
    expect(h.lands).toHaveBeenCalledWith({
      heightPx: 380,
      surface: { kind: "window", y: 1100, target: CATCHER },
      fell: true,
    });
  });

  it("reads the window stack on the perch cadence, not on every frame", async () => {
    const h = makeHarness({ monitor: TALL_MONITOR });
    await h.beginFall();
    // Two seconds of frames: the 700 ms cadence fits two refreshes past the drop-time read.
    for (let i = 0; i < 120; i++) await h.frame();

    expect(h.lands).not.toHaveBeenCalled();
    expect(h.windowReads()).toBeGreaterThanOrEqual(2);
    expect(h.windowReads()).toBeLessThanOrEqual(4);
  });

  it("issues no second stack read while the first is still in flight", async () => {
    const pending = deferred<WindowRect[]>();
    let reads = 0;
    const h = makeHarness({
      monitor: TALL_MONITOR,
      windows: () => {
        reads++;
        return reads === 1 ? Promise.resolve([]) : pending.promise;
      },
    });
    await h.beginFall();
    await h.frame(0.8);
    expect(reads).toBe(2);

    await h.frame(0.8);
    await h.frame(0.8);
    expect(reads).toBe(2);

    // The read comes back, and the cadence it kept counting through issues the next one.
    pending.resolve([]);
    await h.frame(0);
    expect(reads).toBe(2);
    await h.frame();
    expect(reads).toBe(3);
  });

  it("drops a stack read that comes back after the fall was cancelled", async () => {
    const pending = deferred<WindowRect[]>();
    let reads = 0;
    const h = makeHarness({
      windows: () => {
        reads++;
        return reads === 1 ? Promise.resolve([]) : pending.promise;
      },
    });
    const { done } = await h.beginFall();
    await h.frame(0.8);
    h.faller.cancel();
    await done;
    const moved = h.positions.length;

    pending.resolve([CATCHER]);
    await h.frame();
    await h.frame();

    expect(h.positions.length).toBe(moved);
    expect(h.lands).not.toHaveBeenCalled();
  });

  it("falls from a window whose origin hangs off the screen but whose feet do not", async () => {
    // A pet window straddling the left screen edge: origin at −100, feet at 100.
    const h = makeHarness({ position: { x: -100, y: WINDOW_POS.y } });
    const { done } = await h.beginFall();
    await h.fallToFloor();
    await done;

    expect(h.positions.at(-1)).toEqual({ x: -100, y: GROUNDED_Y });
    expect(h.lands).toHaveBeenCalledWith({ heightPx: 780, surface: FLOOR, fell: true });
  });

  it("lands a seam release on the seam: feet just below the upper floor snap up onto it", async () => {
    // Feet 40 px below the upper monitor's floor (1500): under the 100 px snap threshold.
    const h = makeHarness({
      position: { x: WINDOW_POS.x, y: 1120 },
      monitors: [UPPER_MONITOR, LOWER_MONITOR],
    });
    await h.faller.drop({ landOnSeam: true });

    expect(h.motions).toEqual([]);
    expect(h.positions).toEqual([{ x: WINDOW_POS.x, y: GROUNDED_Y }]);
    expect(h.lands).not.toHaveBeenCalled();
    expect(h.cues).not.toHaveBeenCalled();
  });

  it("falls down the lower monitor when the feet hang past the snap threshold below the seam", async () => {
    // Feet 200 px below the seam: past the 100 px threshold, so the seam is out of reach.
    const h = makeHarness({
      position: { x: WINDOW_POS.x, y: 1280 },
      monitors: [UPPER_MONITOR, LOWER_MONITOR],
    });
    let ended = false;
    const done = h.faller.drop({ landOnSeam: true }).finally(() => {
      ended = true;
    });
    await vi.waitFor(() => expect(ended || h.hasTick()).toBe(true));
    await h.fallTo(LOWER_GROUNDED_Y);
    await done;

    expect(h.positions.at(-1)).toEqual({ x: WINDOW_POS.x, y: LOWER_GROUNDED_Y });
    expect(h.lands).toHaveBeenCalledWith({ heightPx: 1300, surface: LOWER_FLOOR, fell: true });
  });

  it("falls down the lower monitor from just below the seam when not asked to land on it", async () => {
    const h = makeHarness({
      position: { x: WINDOW_POS.x, y: 1120 },
      monitors: [UPPER_MONITOR, LOWER_MONITOR],
    });
    const { done } = await h.beginFall();
    await h.fallTo(LOWER_GROUNDED_Y);
    await done;

    expect(h.positions.at(-1)).toEqual({ x: WINDOW_POS.x, y: LOWER_GROUNDED_Y });
    expect(h.lands).toHaveBeenCalledWith({ heightPx: 1460, surface: LOWER_FLOOR, fell: true });
  });

  it("falls through the seam from feet resting exactly on it", async () => {
    const h = makeHarness({
      position: { x: WINDOW_POS.x, y: GROUNDED_Y },
      monitors: [UPPER_MONITOR, LOWER_MONITOR],
    });
    const { done } = await h.beginFall();
    await h.fallTo(LOWER_GROUNDED_Y);
    await done;

    expect(h.positions.at(-1)).toEqual({ x: WINDOW_POS.x, y: LOWER_GROUNDED_Y });
    expect(h.lands).toHaveBeenCalledWith({ heightPx: 1500, surface: LOWER_FLOOR, fell: true });
  });

  it("finds her on the floor of a screen whose work area reaches its bottom edge", async () => {
    const h = makeHarness({
      position: { x: WINDOW_POS.x, y: GROUNDED_Y },
      monitor: UPPER_MONITOR,
    });

    expect(await h.faller.drop({ place: true })).toBe(true);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("lands on the floor of the screen her feet are on when a bigger-scale screen sits beside it", async () => {
    // Feet on the 1x screen (floor 1080) past the 2x screen's right edge.
    const h = makeHarness({ position: { x: 2000, y: 300 }, monitors: [LEFT_2X, RIGHT_1X] });
    const { done } = await h.beginFall();
    await h.fallTo(MIXED_FLOOR_GROUNDED_Y);
    await done;

    expect(h.positions.at(-1)).toEqual({ x: 2000, y: MIXED_FLOOR_GROUNDED_Y });
    expect(h.lands).toHaveBeenCalledWith({
      heightPx: 360,
      surface: { kind: "floor", y: 1080 },
      fell: true,
    });
  });

  it("says why it skipped a drop whose feet are on no monitor at all", async () => {
    const h = makeHarness({ position: { x: -3000, y: WINDOW_POS.y } });
    await h.faller.drop();

    expect(h.motions).toEqual([]);
    expect(h.positions).toEqual([]);
    expect(h.starts).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledWith(
      "fall_skipped",
      expect.objectContaining({ reason: "no_monitor" }),
    );
  });

  it("says whether she was put on a surface: placed or already down is true, ignored or skipped is false", async () => {
    expect(await makeHarness().faller.drop({ place: true })).toBe(true);

    const grounded = makeHarness({ position: { x: 500, y: GROUNDED_Y - 10 } });
    expect(await grounded.faller.drop({ place: true })).toBe(true);

    const noMonitor = makeHarness({ position: { x: -3000, y: WINDOW_POS.y } });
    expect(await noMonitor.faller.drop({ place: true })).toBe(false);

    const falling = makeHarness();
    const { done } = await falling.beginFall();
    expect(await falling.faller.drop({ place: true })).toBe(false);
    falling.faller.cancel();
    await done;

    const reading = makeHarness();
    const first = reading.faller.drop({ place: true });
    expect(await reading.faller.drop({ place: true })).toBe(false);
    expect(await first).toBe(true);

    const cancelled = makeHarness();
    const pending = cancelled.faller.drop({ place: true });
    cancelled.faller.cancel();
    expect(await pending).toBe(false);
  });

  it("stop() ends a running fall and refuses further drops", async () => {
    const h = makeHarness();
    const { done } = await h.beginFall();
    h.faller.stop();
    await done;
    expect(h.ends).toHaveBeenCalledTimes(1);
    expect(h.hasTick()).toBe(false);

    await h.faller.drop();
    expect(h.starts).toHaveBeenCalledTimes(1);
  });

  it("does not move or start a drop stopped while its footprint read is in flight", async () => {
    const read = deferred<Footprint | null>();
    let readStarted = false;
    const h = makeHarness({
      reducedMotion: true,
      footprintRead: () => {
        readStarted = true;
        return read.promise;
      },
    });
    const pending = h.faller.drop();
    await vi.waitFor(() => expect(readStarted).toBe(true));

    h.faller.stop();
    read.resolve({
      feet: { x: WINDOW_POS.x + 200, y: WINDOW_POS.y + FEET_Y },
      box: {
        x: WINDOW_POS.x + 200 - 80,
        y: WINDOW_POS.y + FEET_Y - CHAR_HPX,
        width: CHAR_WPX,
        height: CHAR_HPX,
      },
      seat: { x: WINDOW_POS.x + 200, y: WINDOW_POS.y + 300 },
    });

    await expect(pending).resolves.toBe(false);
    expect(h.positions).toEqual([]);
    expect(h.starts).not.toHaveBeenCalled();
  });
});
