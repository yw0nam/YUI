import { describe, expect, it, vi } from "vitest";
import type {
  FallConfig,
  JumpConfig,
  PerchWalkConfig,
} from "../../../config/validators/avatar/types";
import type { MotionKind, WindowRect } from "../../../contract";
import type { ScreenMonitor } from "../../../io/window/geometry/screen-geometry-physical";
import type { TickContext, TickFn } from "../../../renderer";
import type { JumpOutcome } from "./jumper";
import {
  createPercher,
  nextPerchDwell,
  type PercherDeps,
  type PercherWindow,
  planPerchStroll,
  planStepOff,
  walkableLedge,
} from "./percher";

const CFG: PerchWalkConfig = {
  dwell_min_ms: 1000,
  dwell_max_ms: 2000,
  distance_min_px: 80,
  distance_max_px: 400,
  edge_margin_frac: 0.2,
  level_tolerance_px: 8,
};

const JUMP_CFG: JumpConfig = {
  probability: 0,
  height_up_max_frac: 0.5,
  height_down_max_frac: 1,
  gap_max_width_frac: 1.5,
  apex_lift_frac: 0.15,
  takeoff_frac: 0.4,
  land_frac: 0.67,
  flight_timeout_ms: 4000,
};

const FALL_CFG: FallConfig = {
  gravity_px_s2: 1600,
  max_speed_px_s: 1200,
  min_drop_frac: 0.2,
  cue_cooldown_ms: 60_000,
  land_room_frac: 0.5,
  step_off_probability: 0,
};

function seqRng(...values: number[]): () => number {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)] ?? 0;
}

describe("perch-walk planning", () => {
  it("draws the configured dwell duration", () => {
    expect(nextPerchDwell(CFG, () => 0)).toBe(1000);
    expect(nextPerchDwell(CFG, () => 0.5)).toBe(1500);
    expect(nextPerchDwell(CFG, () => 1)).toBe(2000);
  });

  it("keeps the target center inside both char-height margins", () => {
    const base = {
      currentX: 1120,
      winLeft: 1000,
      winRight: 1400,
      charHpx: 500,
      cfg: CFG,
    };

    expect(planPerchStroll({ ...base, rng: () => 1 })).toEqual({
      centerX: 1300,
      direction: 1,
    });
    expect(planPerchStroll({ ...base, currentX: 1280, rng: () => 1 })).toEqual({
      centerX: 1100,
      direction: -1,
    });
  });

  it("measures room from the current center before clamping the target", () => {
    expect(
      planPerchStroll({
        currentX: 1080,
        winLeft: 1000,
        winRight: 1400,
        charHpx: 500,
        cfg: CFG,
        rng: () => 0,
      }),
    ).toEqual({ centerX: 1160, direction: 1 });
  });

  it("skips a narrow ledge when neither direction has the minimum room", () => {
    expect(
      planPerchStroll({
        currentX: 1125,
        winLeft: 1000,
        winRight: 1250,
        charHpx: 500,
        cfg: CFG,
        rng: () => 0,
      }),
    ).toBeNull();
  });
});

describe("planStepOff", () => {
  const base = { roomPx: 80, workArea: { left: 0, right: 1728 }, rng: () => 0 };

  it("leaves by the nearer edge while both stay on the screen", () => {
    expect(planStepOff({ ...base, currentX: 1200, span: { left: 1000, right: 1500 } })).toEqual({
      edge: "left",
      toX: 920,
    });
  });

  it("leaves by the far edge when the nearer one is off the screen", () => {
    expect(planStepOff({ ...base, currentX: 100, span: { left: 50, right: 1400 } })).toEqual({
      edge: "right",
      toX: 1480,
    });
  });

  it("stays on the window when neither edge leads anywhere on the screen", () => {
    expect(planStepOff({ ...base, currentX: 100, span: { left: 50, right: 1700 } })).toBeNull();
  });

  it("passes an edge landing on the work area's right bound, which is off the screen", () => {
    // 1648 + 80 is the first x past the last one any monitor contains.
    expect(planStepOff({ ...base, currentX: 1600, span: { left: 200, right: 1648 } })).toEqual({
      edge: "left",
      toX: 120,
    });
  });
});

const HOST: WindowRect = {
  x: 1000,
  y: 900,
  width: 500,
  height: 600,
  name: "Meeting notes",
  ownerName: "Notes",
  pid: 11,
  windowNumber: 42,
  threadsWindow: false,
};

const MONITOR: ScreenMonitor = {
  position: { x: 0, y: 0 },
  size: { width: 3000, height: 2000 },
  workArea: { position: { x: 0, y: 0 }, size: { width: 3000, height: 1900 } },
  scaleFactor: 1,
};

/** A 2x screen at (0,0) beside a 1x screen at (1728,0): the two physical rects overlap. */
const SIDE_BY_SIDE: ScreenMonitor[] = [
  {
    position: { x: 0, y: 0 },
    size: { width: 3456, height: 2234 },
    workArea: { position: { x: 0, y: 0 }, size: { width: 3456, height: 2234 } },
    scaleFactor: 2,
  },
  {
    position: { x: 1728, y: 0 },
    size: { width: 1920, height: 1080 },
    workArea: { position: { x: 1728, y: 0 }, size: { width: 1920, height: 1080 } },
    scaleFactor: 1,
  },
];

/** A window reaching across the host's top edge (y 900) at the given x span. */
function cover(x: number, width: number, windowNumber: number): WindowRect {
  return { ...HOST, x, y: 800, width, height: 400, name: "Cover", windowNumber };
}

/** A window whose top sits level with the host's, at the given stretch of x. */
function level(x: number, width: number, windowNumber: number, y = HOST.y): WindowRect {
  return { ...HOST, x, y, width, name: "Level", windowNumber };
}

/** A jumpable window a short gap off the host's right edge, tops level. */
const NEIGHBOUR: WindowRect = {
  ...HOST,
  x: 1560,
  width: 400,
  name: "Chat",
  ownerName: "Messages",
  windowNumber: 7,
};

/** A window butting against the host's right edge, level with it: one ledge with the host. */
const LEDGE = level(1500, 500, 7);

describe("walkableLedge", () => {
  const ledge = (windows: WindowRect[], hostIndex: number, currentX = 1200) =>
    walkableLedge({ windows, hostIndex, currentX, tolerancePx: 8 });

  it("is the host's own uncovered stretch when nothing is level with it", () => {
    expect(ledge([HOST], 0)).toEqual({ left: 1000, right: 1500, surfaces: [HOST] });
  });

  it("runs on across a level neighbour touching the host's right edge", () => {
    const right = level(1500, 400, 7);
    expect(ledge([HOST, right], 0)).toEqual({ left: 1000, right: 1900, surfaces: [HOST, right] });
  });

  it("runs on across a level neighbour raised in front of the host", () => {
    const front = level(1300, 400, 7);
    expect(ledge([front, HOST], 1)).toEqual({ left: 1000, right: 1700, surfaces: [HOST, front] });
  });

  it("runs on across a level neighbour reaching the host's left edge", () => {
    const left = level(600, 400, 7);
    expect(ledge([HOST, left], 0)).toEqual({ left: 600, right: 1500, surfaces: [HOST, left] });
  });

  it("leaves a neighbour a tolerance and a pixel off the host's height to the jump", () => {
    expect(ledge([HOST, level(1500, 400, 7, HOST.y - 9)], 0).right).toBe(1500);
    expect(ledge([HOST, level(1500, 400, 7, HOST.y + 9)], 0).right).toBe(1500);
  });

  it("leaves a neighbour a pixel clear of the host to the jump", () => {
    expect(ledge([HOST, level(1501, 400, 7)], 0).right).toBe(1500);
  });

  it("chains a third window onto the second", () => {
    const first = level(1500, 400, 7, HOST.y + 4);
    const second = level(1900, 400, 8, HOST.y - 4);
    expect(ledge([HOST, first, second], 0)).toEqual({
      left: 1000,
      right: 2300,
      surfaces: [HOST, first, second],
    });
  });

  it("measures every height against the host, so a chain cannot drift off it", () => {
    const first = level(1500, 400, 7, HOST.y + 6);
    const second = level(1900, 400, 8, HOST.y + 14);
    expect(ledge([HOST, first, second], 0)).toEqual({
      left: 1000,
      right: 1900,
      surfaces: [HOST, first],
    });
  });

  it("stops at a seam a window in front covers", () => {
    const behind = level(1500, 400, 7);
    expect(ledge([cover(1500, 200, 9), HOST, behind], 1)).toEqual({
      left: 1000,
      right: 1500,
      surfaces: [HOST],
    });
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function makeHarness(
  over: {
    origin?: "commit" | "adopt";
    walk?: Promise<"arrived" | "lost">;
    walkAccepted?: boolean;
    /** Resolve the walk "arrived" without ever accepting — she is already on the spot. */
    arrivedInPlace?: boolean;
    /** Outcome of every walk after the first, so a landing leg can fail on its own. */
    legWalk?: "arrived" | "lost";
    walkMovesTo?: { y: number };
    windows?: () => Promise<WindowRect[]>;
    monitors?: () => Promise<ScreenMonitor[]>;
    scaleFactor?: number;
    initialPos?: { x: number; y: number };
    setPosition?: (x: number, y: number) => Promise<void>;
    outerPosition?: () => Promise<{ x: number; y: number }>;
    reducedMotion?: boolean;
    busy?: boolean;
    motion?: { id: string; kind: MotionKind | null } | null;
    rng?: () => number;
    jumpProbability?: number;
    jump?: Promise<JumpOutcome>;
    jumpOutcome?: JumpOutcome;
    charWpx?: number | null;
    /** false models a character with no seat — the fall took it. */
    armed?: boolean;
    stepOffProbability?: number;
    /** null models a VRM the renderer cannot project yet. */
    anchor?: () => { x: number; y: number } | null;
    /** What the injected sitter reports for the sit-down and the stand-up. */
    sitResult?: "done" | "lost";
    standResult?: "done" | "lost";
    /** How far (physical px) the injected sit-down sinks the window it is given. */
    sitDropPx?: number;
  } = {},
) {
  let tick: TickFn | null = null;
  let pos = over.initialPos ?? { x: 1000, y: 600 };
  let armed = over.armed ?? true;
  let motion = over.motion;
  const calls: string[] = [];
  let walks = 0;
  const walkTo = (toX: number, onAccepted?: () => void): Promise<"arrived" | "lost"> => {
    walks++;
    calls.push(`walk:${toX}`);
    if (over.legWalk && walks > 1) return Promise.resolve(over.legWalk);
    if (over.walkAccepted !== false && !over.arrivedInPlace) onAccepted?.();
    if (over.walkMovesTo) {
      const scale = over.scaleFactor ?? 1;
      pos = { x: toX * scale, y: over.walkMovesTo.y };
    }
    return over.walk ?? Promise.resolve(over.walkAccepted === false ? "lost" : "arrived");
  };
  const walkerCancel = () => {
    calls.push("walker.cancel");
  };
  const onWalkCancel = () => {
    calls.push("avatar.walk_cancel");
  };
  const suspendSit = () => {
    if (!armed) return null;
    calls.push("suspend");
    return {
      windowNumber: 42,
      origin: over.origin ?? "commit",
      rect: { x: HOST.x, y: HOST.y },
      charHpx: 500,
    } as const;
  };
  const resumeSit = (edgeLocalYpx: number) => {
    calls.push(`resume:${edgeLocalYpx}`);
  };
  const abandonSit = () => {
    armed = false;
    calls.push("abandon");
  };
  const release = () => {
    armed = false;
    calls.push("exit");
  };
  const onHostLost = () => {
    calls.push("fall");
  };
  const adoptSit = (
    windowNumber: number,
    rect: { x: number; y: number },
    charHpx: number,
    origin: "commit" | "adopt",
  ) => {
    armed = true;
    calls.push(`adopt:${windowNumber}:${rect.x},${rect.y}:${charHpx}:${origin}`);
  };
  const jump = (_plan: unknown, _at: unknown, onTakeoff?: () => void) => {
    const outcome = over.jump ?? Promise.resolve(over.jumpOutcome ?? "landed");
    // A refused jump never left the ground, so nothing announces a takeoff.
    if (over.jumpOutcome !== "refused") {
      calls.push("jump");
      onTakeoff?.();
    }
    return outcome;
  };
  const jumperCancel = () => {
    calls.push("jumper.cancel");
  };
  const onTargetLost = () => {
    calls.push("target_lost");
  };
  const onTakeoff = () => {
    calls.push("avatar.jump");
  };
  const onStepOff = () => {
    calls.push("step_off");
  };
  const setBodyYaw = vi.fn();
  const positions: Array<{ x: number; y: number }> = [];
  const sitterCancel = () => {
    calls.push("sitter.cancel");
  };
  const sitDown = async (target: { win: PercherWindow; scale: number } | null) => {
    calls.push(`sit:${target?.scale ?? "none"}`);
    if (target && over.sitDropPx)
      await target.win.setPositionPhysical(pos.x, pos.y + over.sitDropPx);
    return over.sitResult ?? ("done" as const);
  };
  const standUp = async (w: PercherWindow, toY: number) => {
    calls.push(`stand:${toY}`);
    await w.setPositionPhysical(pos.x, toY);
    return over.standResult ?? ("done" as const);
  };
  const deps: PercherDeps = {
    renderer: {
      onTick: (fn) => {
        tick = fn;
        return () => {
          tick = null;
        };
      },
      getCharacterAnchor: over.anchor ?? (() => ({ x: 200, y: 420 })),
      getPerchProbe: () => ({ seatPx: { x: 200, y: 300 }, charHpx: 500 }),
      getCharacterWidthPx: () => (over.charWpx === undefined ? 160 : over.charWpx),
      setBodyYaw,
    },
    getWindow: () => ({
      outerPosition: over.outerPosition ?? (async () => ({ ...pos })),
      scaleFactor: async () => over.scaleFactor ?? 1,
      setPositionPhysical: async (x, y) => {
        if (over.setPosition) return over.setPosition(x, y);
        pos = { x, y };
        positions.push({ ...pos });
      },
    }),
    listWindows: over.windows ?? (async () => [HOST]),
    listMonitors: over.monitors ?? (async () => [MONITOR]),
    getConfig: () => CFG,
    getJumpConfig: () => ({ ...JUMP_CFG, probability: over.jumpProbability ?? 0 }),
    getFallConfig: () => ({
      ...FALL_CFG,
      step_off_probability: over.stepOffProbability ?? 0,
    }),
    walker: { walkTo, cancel: walkerCancel },
    jumper: { jump, cancel: jumperCancel },
    sitter: { sitDown, standUp, cancel: sitterCancel },
    dropSource: {
      armedSit: () =>
        armed
          ? { windowNumber: 42, origin: over.origin ?? ("commit" as const), charHpx: 500 }
          : null,
      suspendSit,
      resumeSit,
      abandonSit,
      adoptSit,
      release,
    },
    currentMotion: () => (motion === undefined ? { id: "idle", kind: "ambient" as const } : motion),
    isBusy: () => over.busy ?? false,
    reducedMotion: () => over.reducedMotion ?? false,
    onWalkStart: () => calls.push("avatar.walk_start"),
    onWalkEnd: () => calls.push("avatar.walk_end"),
    onWalkCancel,
    onSit: () => calls.push("avatar.window_sit"),
    onHostLost,
    onTargetLost,
    onTakeoff,
    onStepOff,
    rng: over.rng ?? seqRng(0, 1, 0),
  };
  const percher = createPercher(deps);
  let elapsed = 0;
  const frame = async (dt = 0.1): Promise<void> => {
    elapsed += dt;
    tick?.({ vrm: {} as never, dt, elapsed } as TickContext);
    for (let i = 0; i < 16; i++) await Promise.resolve();
  };
  return {
    percher,
    frame,
    calls,
    positions,
    setBodyYaw,
    /** Arm a fresh commit-origin sit, the way a later drop release would. */
    rearm: () => {
      armed = true;
    },
    /** Hand the body to another clip, or back to the ambient baseline. */
    setMotion: (next: { id: string; kind: MotionKind | null } | null) => {
      motion = next;
    },
  };
}

type Harness = ReturnType<typeof makeHarness>;
type Over = Parameters<typeof makeHarness>[0];

describe("createPercher", () => {
  it("loops dwell to stroll to a re-sit with no exit cue and rearms the dwell", async () => {
    const h = makeHarness();
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.positions).toContainEqual({ x: 1000, y: 480 });
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1080",
      "avatar.walk_start",
      "sit:1",
      "resume:420",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);

    await h.frame(0.5);
    expect(h.calls).toHaveLength(8);
    await h.frame(0.6);
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1080",
      "avatar.walk_start",
      "sit:1",
      "resume:420",
      "avatar.walk_end",
      "avatar.window_sit",
      "suspend",
      "stand:480",
      "walk:920",
      "avatar.walk_start",
      "sit:1",
      "resume:420",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);
  });

  type SeatedCueCase = [string, () => Harness, string[]];

  const seatedCueCases: SeatedCueCase[] = [
    [
      "the host",
      () => makeHarness(),
      ["sit:1", "resume:420", "avatar.walk_end", "avatar.window_sit"],
    ],
    [
      "a surface across the seam",
      () =>
        makeHarness({
          windows: async () => [HOST, LEDGE],
          walkMovesTo: { y: 480 },
          rng: seqRng(0, 1, 1, 1),
        }),
      ["sit:1", "abandon", "avatar.walk_end", "avatar.window_sit", "adopt:7:1500,900:500:commit"],
    ],
  ];

  it.each(
    seatedCueCases,
  )("ends the walk cue only once she has sat back down on %s", async (_case, make, seated) => {
    const h = make();
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    // The cue holds the walking posture until the seat is back, never standing on the ledge.
    expect(h.calls.slice(h.calls.indexOf("sit:1"))).toEqual(seated);
  });

  it("stands up before the walk and sits down before the seat is put back", async () => {
    const h = makeHarness({ sitDropPx: 120 });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1080",
      "avatar.walk_start",
      "sit:1",
      "resume:300",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);
    expect(h.positions.at(-1)).toEqual({ x: 1000, y: 600 });
  });

  type AbandonCase = [
    title: string,
    scenario: () => { over: Over; drive?: (h: Harness) => Promise<void> },
    expected: string[],
  ];

  const abandonCases: AbandonCase[] = [
    [
      "the stand-up is lost",
      () => ({ over: { standResult: "lost" as const } }),
      ["suspend", "stand:480", "abandon"],
    ],
    [
      "the sit-down back onto the host is lost",
      () => ({ over: { sitResult: "lost" as const } }),
      [
        "suspend",
        "stand:480",
        "walk:1080",
        "avatar.walk_start",
        "sit:1",
        "avatar.walk_end",
        "abandon",
      ],
    ],
    [
      "positioning the stroll throws",
      () => ({
        over: { setPosition: async () => Promise.reject(new Error("move failed")) },
      }),
      ["suspend", "stand:480", "abandon"],
    ],
    [
      "the post-walk position read throws",
      () => {
        let reads = 0;
        return {
          over: {
            outerPosition: async () => {
              reads++;
              if (reads > 2) throw new Error("position unavailable");
              return { x: 1000, y: 600 };
            },
          },
        };
      },
      ["suspend", "stand:480", "walk:1080", "avatar.walk_start", "avatar.walk_end", "abandon"],
    ],
    [
      "cancelled during standing placement",
      () => {
        const positioned = deferred<void>();
        return {
          over: { setPosition: async () => positioned.promise },
          drive: async (h) => {
            h.percher.cancel();
            positioned.resolve();
            await h.frame();
          },
        };
      },
      ["suspend", "stand:480", "jumper.cancel", "sitter.cancel", "abandon"],
    ],
  ];

  it.each(abandonCases)("abandons the suspended sit when %s", async (_case, scenario, expected) => {
    const { over, drive } = scenario();
    const h = makeHarness(over);
    h.percher.start();

    await h.frame();
    await h.frame(1.1);
    if (drive) await drive(h);

    expect(h.calls).toEqual(expected);
  });

  it("cancels the seat transition with the loop", async () => {
    const h = makeHarness();
    h.percher.start();
    await h.frame();
    h.percher.cancel();
    expect(h.calls).toEqual(["jumper.cancel", "sitter.cancel"]);
  });

  it("keeps the target out from under a window covering the host edge", async () => {
    // A covering window is a jump candidate too, so the stroll's own draws are named
    // explicitly rather than left to fall wherever the jump's dice leave them.
    const h = makeHarness({
      windows: async () => [cover(1300, 300, 7), HOST],
      rng: seqRng(0, 1, 1),
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:900",
      "avatar.walk_start",
      "sit:1",
      "resume:420",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);
  });

  it.each([
    [
      "covers leave no room either way",
      { windows: async () => [cover(900, 200, 7), cover(1310, 200, 8), HOST] },
    ],
    ["the host window is too narrow", { windows: async () => [{ ...HOST, x: 1095, width: 210 }] }],
  ] as Array<[string, Over]>)("re-dwells without suspending when %s", async (_case, over) => {
    const h = makeHarness(over);
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([]);
  });

  it("walks the full edge past a window behind the host", async () => {
    const h = makeHarness({
      windows: async () => [HOST, cover(1300, 300, 7)],
      rng: seqRng(0, 1, 1, 0),
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1080",
      "avatar.walk_start",
      "sit:1",
      "resume:420",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);
  });

  it("strolls out of the perch hold the sit keeps playing", async () => {
    const h = makeHarness({ motion: { id: "window_sit", kind: "state" } });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1080",
      "avatar.walk_start",
      "sit:1",
      "resume:420",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);
  });

  it.each([
    ["reduced motion", { reducedMotion: true }],
    ["pipeline busy", { busy: true }],
    ["a reactive clip", { motion: { id: "head_pat", kind: "reactive" as const } }],
    ["a thinking hold", { motion: { id: "thinking", kind: "state" as const } }],
  ])("re-dwells before suspending when blocked by %s", async (_label, gate) => {
    const h = makeHarness(gate);
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([]);
  });

  it("strolls a perch whose window origin hangs off the screen but whose feet do not", async () => {
    // Origin at −150 with the feet at 50, on a host reaching the work area's left edge.
    const h = makeHarness({
      windows: async () => [{ ...HOST, x: 0, width: 500 }],
      initialPos: { x: -150, y: 600 },
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.positions).toContainEqual({ x: -150, y: 480 });
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:200",
      "avatar.walk_start",
      "sit:1",
      "resume:420",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);
  });

  it("keeps the sit when the standing position would be clamped above the work area", async () => {
    const h = makeHarness({
      windows: async () => [{ ...HOST, y: 450 }],
      monitors: async () => [
        {
          ...MONITOR,
          workArea: { position: { x: 0, y: 100 }, size: { width: 3000, height: 1800 } },
        },
      ],
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([]);
  });

  it("applies scale factor conversions and resumes from the post-walk position", async () => {
    const h = makeHarness({
      scaleFactor: 2,
      initialPos: { x: 1980, y: 1200 },
      walkMovesTo: { y: 940 },
      // Physical bounds twice the logical ones, so the scaled window is on the screen.
      monitors: async () => [
        {
          position: { x: 0, y: 0 },
          size: { width: 6000, height: 4000 },
          workArea: { position: { x: 0, y: 0 }, size: { width: 6000, height: 3800 } },
          scaleFactor: 1,
        },
      ],
      rng: seqRng(0, 1, 0),
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.positions).toContainEqual({ x: 1980, y: 960 });
    expect(h.calls).toEqual([
      "suspend",
      "stand:960",
      "walk:1070",
      "avatar.walk_start",
      "sit:2",
      "resume:430",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);
  });

  it("quietly resumes and re-dwells when the directed walk is not accepted", async () => {
    const h = makeHarness({ walkAccepted: false });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1080",
      "sit:1",
      "resume:420",
      "avatar.window_sit",
    ]);

    await h.frame(0.5);
    expect(h.calls).toHaveLength(6);
    await h.frame(0.6);
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1080",
      "sit:1",
      "resume:420",
      "avatar.window_sit",
      "suspend",
      "stand:480",
      "walk:920",
      "sit:1",
      "resume:420",
      "avatar.window_sit",
    ]);
  });

  it("is inert on a climb-origin adopted perch", async () => {
    const h = makeHarness({ origin: "adopt" });
    h.percher.start();
    await h.frame();
    await h.frame(10);

    expect(h.calls).toEqual([]);
  });

  it("exits and falls when the host is already gone at stroll start", async () => {
    const h = makeHarness({ windows: async () => [] });
    h.percher.start();
    await h.frame();

    await h.frame(1.1);

    // Nothing was suspended and no walk began, so the exit is the whole of it — and it
    // still leaves her standing where a window no longer is.
    expect(h.calls).toEqual(["exit", "fall"]);
  });

  type LossCase = [
    title: string,
    scenario: () => { over: Over; drive: (h: Harness) => Promise<void> },
    expected: string[],
  ];

  const lossCases: LossCase[] = [
    [
      "the host vanishes mid-stroll",
      () => {
        const walking = deferred<"arrived" | "lost">();
        let windows = [HOST];
        return {
          over: { walk: walking.promise, windows: async () => windows },
          drive: async (h) => {
            await h.frame();
            await h.frame(1.1);
            windows = [];
            await h.frame(0.8);
          },
        };
      },
      [
        "suspend",
        "stand:480",
        "walk:1080",
        "avatar.walk_start",
        "walker.cancel",
        "avatar.walk_end",
        "exit",
        "fall",
      ],
    ],
    [
      "a window is raised over the top under her feet",
      () => {
        const walking = deferred<"arrived" | "lost">();
        let windows = [HOST];
        return {
          over: { walk: walking.promise, windows: async () => windows },
          drive: async (h) => {
            await h.frame();
            await h.frame(1.1);
            // Her feet are at 1200, and this reaches across the host's top on either side.
            windows = [cover(1150, 200, 9), HOST];
            await h.frame(0.8);
          },
        };
      },
      [
        "suspend",
        "stand:480",
        "walk:1080",
        "avatar.walk_start",
        "walker.cancel",
        "avatar.walk_end",
        "exit",
        "fall",
      ],
    ],
    [
      "the leg ends with nothing under her feet",
      () => {
        let reads = 0;
        return {
          // The host is there to plan the stroll against and gone by the time the leg ends.
          over: { windows: async () => (++reads === 1 ? [HOST] : []) },
          drive: async (h) => {
            await h.frame();
            await h.frame(1.1);
          },
        };
      },
      [
        "suspend",
        "stand:480",
        "walk:1080",
        "avatar.walk_start",
        "walker.cancel",
        "avatar.walk_end",
        "exit",
        "fall",
      ],
    ],
    [
      "the leg ends under a window raised over her feet",
      () => {
        let reads = 0;
        return {
          // Her leg ends at 1200, and the window raised across the host's top since the last
          // poll reaches over it on either side.
          over: { windows: async () => (++reads === 1 ? [HOST] : [cover(1150, 200, 9), HOST]) },
          drive: async (h) => {
            await h.frame();
            await h.frame(1.1);
          },
        };
      },
      [
        "suspend",
        "stand:480",
        "walk:1080",
        "avatar.walk_start",
        "walker.cancel",
        "avatar.walk_end",
        "exit",
        "fall",
      ],
    ],
    [
      "two moved-host samples land beyond MOVE_TH",
      () => {
        const walking = deferred<"arrived" | "lost">();
        let windows = [HOST];
        return {
          over: { walk: walking.promise, windows: async () => windows },
          drive: async (h) => {
            await h.frame();
            await h.frame(1.1);
            windows = [{ ...HOST, x: HOST.x + 13 }];
            await h.frame(0.8);
            // One moved sample is jitter, not a loss: the first poll leaves her walking.
            expect(h.calls).toEqual(["suspend", "stand:480", "walk:1080", "avatar.walk_start"]);
            await h.frame(0.8);
          },
        };
      },
      [
        "suspend",
        "stand:480",
        "walk:1080",
        "avatar.walk_start",
        "walker.cancel",
        "avatar.walk_end",
        "exit",
        "fall",
      ],
    ],
  ];

  it.each(lossCases)("uses the existing exit path when %s", async (_case, scenario, expected) => {
    const { over, drive } = scenario();
    const h = makeHarness(over);
    h.percher.start();
    await drive(h);
    expect(h.calls).toEqual(expected);
  });

  it("dwells again on a fresh sit after the host vanished mid-stroll", async () => {
    const walking = deferred<"arrived" | "lost">();
    let windows = [HOST];
    const h = makeHarness({ walk: walking.promise, windows: async () => windows });
    h.percher.start();
    await h.frame();
    await h.frame(1.1);
    windows = [];
    await h.frame(0.8);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1080",
      "avatar.walk_start",
      "walker.cancel",
      "avatar.walk_end",
      "exit",
      "fall",
    ]);

    walking.resolve("arrived");
    await h.frame();
    windows = [HOST];
    h.rearm();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1080",
      "avatar.walk_start",
      "walker.cancel",
      "avatar.walk_end",
      "exit",
      "fall",
      "suspend",
      "stand:480",
      "walk:920",
      "avatar.walk_start",
      "sit:1",
      "resume:420",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);
  });

  it("cancels user pickup mid-dwell and mid-stroll without leaking late transitions", async () => {
    const dwell = makeHarness();
    dwell.percher.start();
    await dwell.frame();
    dwell.percher.cancel();
    await dwell.frame(10);
    expect(dwell.calls).toEqual(["jumper.cancel", "sitter.cancel"]);

    const walking = deferred<"arrived" | "lost">();
    const stroll = makeHarness({ walk: walking.promise });
    stroll.percher.start();
    await stroll.frame();
    await stroll.frame(1.1);
    stroll.percher.cancel();
    expect(stroll.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1080",
      "avatar.walk_start",
      "walker.cancel",
      "jumper.cancel",
      "sitter.cancel",
      "avatar.walk_cancel",
      "abandon",
    ]);

    walking.resolve("arrived");
    await stroll.frame();

    // A pickup is not a loss — the drag owns the body, nothing falls.
    expect(stroll.calls).toHaveLength(9);
  });

  it("walks to the takeoff edge, leaves the old seat behind and takes the neighbour's", async () => {
    const h = makeHarness({
      windows: async () => [HOST, NEIGHBOUR],
      jumpProbability: 1,
      rng: () => 0,
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    // The host's right edge less the stroll's own margin, in window coordinates, then the
    // landing leg along the neighbour's own top.
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1200",
      "avatar.walk_start",
      "jump",
      "abandon",
      "avatar.jump",
      "walk:1540",
      "sit:1",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1560,900:500:commit",
    ]);

    // The seat she landed on is a perch like any other: the dwell runs again on it.
    await h.frame(0.5);
    expect(h.calls).toHaveLength(12);
    await h.frame(0.6);
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1200",
      "avatar.walk_start",
      "jump",
      "abandon",
      "avatar.jump",
      "walk:1540",
      "sit:1",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1560,900:500:commit",
      "suspend",
      "stand:480",
      "walk:1200",
      "avatar.walk_start",
      "jump",
      "abandon",
      "avatar.jump",
      "walk:1540",
      "sit:1",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1560,900:500:commit",
    ]);
  });

  it("strolls the host as usual when the jump does not come up", async () => {
    const h = makeHarness({ windows: async () => [HOST, NEIGHBOUR] });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:920",
      "avatar.walk_start",
      "sit:1",
      "resume:420",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);
  });

  it("stays on the host when the character width cannot be measured", async () => {
    const h = makeHarness({
      windows: async () => [HOST, NEIGHBOUR],
      jumpProbability: 1,
      rng: () => 0,
      charWpx: null,
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:920",
      "avatar.walk_start",
      "sit:1",
      "resume:420",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);
  });

  it("falls when the target window leaves while she is in the air", async () => {
    const h = makeHarness({
      windows: async () => [HOST, NEIGHBOUR],
      jumpProbability: 1,
      rng: () => 0,
      jump: Promise.resolve("lost"),
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1200",
      "avatar.walk_start",
      "jump",
      "abandon",
      "avatar.jump",
      "avatar.walk_end",
      "target_lost",
    ]);
    // She falls facing forward, not still turned a quarter into the jump.
    expect(h.setBodyYaw).toHaveBeenCalledWith(0, 400);
  });

  it("falls when the window she jumped onto is gone by the time she takes the seat", async () => {
    let reads = 0;
    const h = makeHarness({
      windows: async () => {
        reads++;
        return reads === 1 ? [HOST, NEIGHBOUR] : [HOST];
      },
      jumpProbability: 1,
      rng: () => 0,
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1200",
      "avatar.walk_start",
      "jump",
      "abandon",
      "avatar.jump",
      "avatar.walk_end",
      "target_lost",
    ]);
    expect(h.setBodyYaw).toHaveBeenLastCalledWith(0, 400);
  });

  it("posts the walk she did not need, so a jump from the spot still reads as walking", async () => {
    const h = makeHarness({
      windows: async () => [HOST, NEIGHBOUR],
      jumpProbability: 1,
      rng: () => 0,
      arrivedInPlace: true,
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    // The walker had nothing to do, so the takeoff is what opens the walk cue.
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1200",
      "jump",
      "avatar.walk_start",
      "abandon",
      "avatar.jump",
      "walk:1540",
      "sit:1",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1560,900:500:commit",
    ]);
  });

  it("re-sits on the host when the jump is refused before she leaves the ground", async () => {
    const h = makeHarness({
      windows: async () => [HOST, NEIGHBOUR],
      jumpProbability: 1,
      rng: () => 0,
      jumpOutcome: "refused",
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1200",
      "avatar.walk_start",
      "sit:1",
      "resume:420",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);
    // The jump turned her toward a neighbour she is not going to after all.
    expect(h.setBodyYaw).toHaveBeenCalledWith(0, 400);

    // The attempt settled, so the loop is free to try again on the next dwell.
    await h.frame(1.1);
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1200",
      "avatar.walk_start",
      "sit:1",
      "resume:420",
      "avatar.walk_end",
      "avatar.window_sit",
      "suspend",
      "stand:480",
      "walk:1200",
      "avatar.walk_start",
      "sit:1",
      "resume:420",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);
  });

  it("faces forward again when the landing leaves no room to walk on", async () => {
    // Too narrow a neighbour for a landing leg, so nothing else squares her up.
    const narrow = { ...NEIGHBOUR, width: 250 };
    const h = makeHarness({
      windows: async () => [HOST, narrow],
      jumpProbability: 1,
      rng: () => 0,
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.setBodyYaw).toHaveBeenLastCalledWith(0, 400);
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1200",
      "avatar.walk_start",
      "jump",
      "abandon",
      "avatar.jump",
      "sit:1",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1560,900:500:commit",
    ]);
  });

  it("bounds the landing leg by the stack as it is when she lands, not as it was", async () => {
    // A window slides over the neighbour's top while she is walking to the takeoff edge,
    // leaving no room for the landing leg the pre-takeoff stack would have allowed.
    let reads = 0;
    const h = makeHarness({
      windows: async () => {
        reads++;
        return reads === 1 ? [HOST, NEIGHBOUR] : [cover(1800, 400, 9), HOST, NEIGHBOUR];
      },
      jumpProbability: 1,
      rng: () => 0,
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1200",
      "avatar.walk_start",
      "jump",
      "abandon",
      "avatar.jump",
      "sit:1",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1560,900:500:commit",
    ]);
  });

  it("seats her on a landing planted a jump margin inside the target's stretch", async () => {
    // A window in front seams the neighbour's top at 1600, so the jump plans its landing at
    // 1700 — the margin it walks by (100), less than the room a fall wants (120).
    const front: WindowRect = {
      ...HOST,
      x: 1500,
      y: 600,
      width: 100,
      height: 400,
      name: "Cover",
      windowNumber: 9,
    };
    const h = makeHarness({
      windows: async () => [front, HOST, NEIGHBOUR],
      charWpx: 240,
      jumpProbability: 1,
      rng: () => 0,
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1200",
      "avatar.walk_start",
      "jump",
      "abandon",
      "avatar.jump",
      "walk:1580",
      "sit:1",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1560,900:500:commit",
    ]);
  });

  it("sits her down where a landing leg that never arrived left her", async () => {
    const h = makeHarness({
      windows: async () => [HOST, NEIGHBOUR],
      jumpProbability: 1,
      rng: () => 0,
      legWalk: "lost",
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    // She is on the target's top either way, and the seat comes from where she stopped —
    // leaving her standing there would strand her with nothing scheduled.
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1200",
      "avatar.walk_start",
      "jump",
      "abandon",
      "avatar.jump",
      "walk:1540",
      "sit:1",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1560,900:500:commit",
    ]);
    expect(h.setBodyYaw).toHaveBeenLastCalledWith(0, 400);
  });

  it("skips a neighbour standing on whose top the work area would clamp", async () => {
    // The work area starts at y 480, which the host's own top clears exactly; standing on
    // a neighbour whose top is a hundred px higher would be clamped.
    const h = makeHarness({
      windows: async () => [HOST, { ...NEIGHBOUR, y: 800 }],
      monitors: async () => [
        {
          ...MONITOR,
          workArea: { position: { x: 0, y: 480 }, size: { width: 3000, height: 1420 } },
        },
      ],
      jumpProbability: 1,
      rng: () => 0,
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:920",
      "avatar.walk_start",
      "sit:1",
      "resume:420",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);
  });

  it("does not watch the host she has left, so its closing announces nothing", async () => {
    const flight = deferred<JumpOutcome>();
    let windows = [HOST, NEIGHBOUR];
    const h = makeHarness({
      windows: async () => windows,
      jumpProbability: 1,
      rng: () => 0,
      jump: flight.promise,
    });
    h.percher.start();
    await h.frame();
    await h.frame(1.1);
    // The host she jumped off closes while she is still in the air.
    windows = [NEIGHBOUR];

    await h.frame(0.8);
    await h.frame(0.8);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1200",
      "avatar.walk_start",
      "jump",
      "abandon",
      "avatar.jump",
    ]);

    flight.resolve("landed");
    await h.frame();
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1200",
      "avatar.walk_start",
      "jump",
      "abandon",
      "avatar.jump",
      "walk:1540",
      "sit:1",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1560,900:500:commit",
    ]);
  });

  it("closes the walk cue when a pickup catches her mid-air", async () => {
    const flight = deferred<JumpOutcome>();
    const h = makeHarness({
      windows: async () => [HOST, NEIGHBOUR],
      jumpProbability: 1,
      rng: () => 0,
      jump: flight.promise,
    });
    h.percher.start();
    await h.frame();
    await h.frame(1.1);

    h.percher.cancel();
    // Nothing watches the host through the arc, so the cue is the only thing that can
    // leave the posture walking and the hit test in per-tick mode.
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1200",
      "avatar.walk_start",
      "jump",
      "abandon",
      "avatar.jump",
      "jumper.cancel",
      "sitter.cancel",
      "avatar.walk_cancel",
    ]);

    flight.resolve("cancelled");
    await h.frame();

    expect(h.calls).toHaveLength(10);
  });

  it("stays quiet when a jump she did not walk to is refused", async () => {
    const h = makeHarness({
      windows: async () => [HOST, NEIGHBOUR],
      jumpProbability: 1,
      rng: () => 0,
      arrivedInPlace: true,
      jumpOutcome: "refused",
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    // No walk and no jump happened, so no walk cue is owed for either.
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1200",
      "sit:1",
      "resume:420",
      "avatar.window_sit",
    ]);
  });

  type StepOffCase = [title: string, over: Over, expected: string[]];

  const stepOffCases: StepOffCase[] = [
    [
      "the nearer host edge is the way out",
      { stepOffProbability: 1, rng: () => 0 },
      [
        "suspend",
        "stand:480",
        "walk:720",
        "avatar.walk_start",
        "abandon",
        "avatar.walk_end",
        "step_off",
      ],
    ],
    [
      "the ledge leaves no room to stroll",
      {
        windows: async () => [{ ...HOST, x: 1095, width: 210 }],
        stepOffProbability: 1,
        rng: () => 0,
      },
      [
        "suspend",
        "stand:480",
        "walk:815",
        "avatar.walk_start",
        "abandon",
        "avatar.walk_end",
        "step_off",
      ],
    ],
    [
      "the nearer edge is past the work area",
      {
        windows: async () => [{ ...HOST, x: 2000, width: 1000 }],
        initialPos: { x: 2700, y: 600 },
        stepOffProbability: 1,
        rng: () => 0,
      },
      [
        "suspend",
        "stand:480",
        "walk:1720",
        "avatar.walk_start",
        "abandon",
        "avatar.walk_end",
        "step_off",
      ],
    ],
    [
      "the ledge's outer end is the nearer edge",
      {
        windows: async () => [HOST, LEDGE],
        initialPos: { x: 1200, y: 600 },
        stepOffProbability: 1,
        rng: () => 0,
      },
      [
        "suspend",
        "stand:480",
        "walk:720",
        "avatar.walk_start",
        "abandon",
        "avatar.walk_end",
        "step_off",
      ],
    ],
  ];

  it.each(stepOffCases)("steps off when %s", async (_case, over, expected) => {
    const h = makeHarness(over);
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual(expected);
  });

  it("steps off along the 1x screen's work area when she perches on it beside a 2x screen", async () => {
    // Host on the right 1x screen, pet window at scale 1, her feet near its right edge.
    // The feet x 3400 lies inside both physical rects, so the monitor pick decides the
    // stroll's work area: the 1x screen's is 1728..3648, the 2x screen's divided span
    // 0..3456. Only the 1x one holds the step-off target past the host's right edge
    // (feet 3520, window origin 3320); the divided span walks her off the left edge instead.
    const h = makeHarness({
      windows: async () => [{ ...HOST, x: 3240, y: 500, width: 200 }],
      monitors: async () => SIDE_BY_SIDE,
      initialPos: { x: 3200, y: 600 },
      scaleFactor: 1,
      stepOffProbability: 1,
      rng: () => 0,
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:80",
      "walk:3320",
      "avatar.walk_start",
      "abandon",
      "avatar.walk_end",
      "step_off",
    ]);
  });

  it.each([
    [
      "neither edge leads anywhere inside the work area",
      {
        windows: async () => [{ ...HOST, x: 0, width: 3000 }],
        stepOffProbability: 1,
        rng: () => 0,
      },
      [
        "suspend",
        "stand:480",
        "walk:920",
        "avatar.walk_start",
        "sit:1",
        "resume:420",
        "avatar.walk_end",
        "avatar.window_sit",
      ],
    ],
    [
      "a neighbour she could jump to leaves the roll unrolled",
      { windows: async () => [HOST, NEIGHBOUR], stepOffProbability: 1, rng: () => 0 },
      [
        "suspend",
        "stand:480",
        "walk:920",
        "avatar.walk_start",
        "sit:1",
        "resume:420",
        "avatar.walk_end",
        "avatar.window_sit",
      ],
    ],
  ] as StepOffCase[])("strolls instead when the step-off roll comes up and %s", async (_case, over, expected) => {
    const h = makeHarness(over);
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual(expected);
  });

  it("re-sits when the step-off leg never gets going", async () => {
    const h = makeHarness({ stepOffProbability: 1, rng: () => 0, walkAccepted: false });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:720",
      "sit:1",
      "resume:420",
      "avatar.window_sit",
    ]);
  });

  type KeptStepOffCase = [
    title: string,
    scenario: () => {
      over: Over;
      finish: (h: Harness) => Promise<void>;
    },
    expected: string[],
  ];

  const keptStepOffCases: KeptStepOffCase[] = [
    [
      "the host's edge",
      () => {
        const walking = deferred<"arrived" | "lost">();
        return {
          over: {
            walk: walking.promise,
            walkMovesTo: { y: 480 },
            stepOffProbability: 1,
            rng: () => 0,
          },
          finish: async (h) => {
            await h.frame(0.8);
            await h.frame(0.8);
            walking.resolve("arrived");
            await h.frame();
          },
        };
      },
      [
        "suspend",
        "stand:480",
        "walk:720",
        "avatar.walk_start",
        "abandon",
        "avatar.walk_end",
        "step_off",
      ],
    ],
    [
      "the ledge's outer end",
      () => {
        const walking = deferred<"arrived" | "lost">();
        return {
          over: {
            walk: walking.promise,
            walkMovesTo: { y: 480 },
            windows: async () => [HOST, LEDGE],
            initialPos: { x: 1200, y: 600 },
            stepOffProbability: 1,
            rng: () => 0,
          },
          finish: async (h) => {
            await h.frame(0.8);
            await h.frame(0.8);
            walking.resolve("arrived");
            await h.frame();
          },
        };
      },
      [
        "suspend",
        "stand:480",
        "walk:720",
        "avatar.walk_start",
        "abandon",
        "avatar.walk_end",
        "step_off",
      ],
    ],
  ];

  it.each(
    keptStepOffCases,
  )("keeps the step-off going while her feet are out past %s", async (_case, scenario, expected) => {
    const { over, finish } = scenario();
    const h = makeHarness(over);
    h.percher.start();
    await h.frame();
    await h.frame(1.1);

    await finish(h);

    expect(h.calls).toEqual(expected);
  });

  it("re-sits when the step-off leg is lost after her feet have left the edge", async () => {
    const h = makeHarness({
      walk: Promise.resolve("lost"),
      walkMovesTo: { y: 480 },
      stepOffProbability: 1,
      rng: () => 0,
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:720",
      "avatar.walk_start",
      "sit:1",
      "resume:420",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);
  });

  it("falls when the host closes under her while the step-off leg is out", async () => {
    const walking = deferred<"arrived" | "lost">();
    let windows = [HOST];
    const h = makeHarness({
      walk: walking.promise,
      walkMovesTo: { y: 480 },
      windows: async () => windows,
      stepOffProbability: 1,
      rng: () => 0,
    });
    h.percher.start();
    await h.frame();
    await h.frame(1.1);
    // A step-off leaves the ledge standing behind her; with nothing of it left, the empty
    // patch under her feet is a closed host rather than the far side of the edge.
    windows = [];

    await h.frame(0.8);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:720",
      "avatar.walk_start",
      "walker.cancel",
      "avatar.walk_end",
      "exit",
      "fall",
    ]);
  });

  it("falls when the step-off leg is lost onto a host that has closed", async () => {
    let reads = 0;
    // The host is there to plan the step-off against and gone by the time the leg ends.
    const h = makeHarness({
      walk: Promise.resolve("lost"),
      walkMovesTo: { y: 480 },
      windows: async () => (++reads === 1 ? [HOST] : []),
      stepOffProbability: 1,
      rng: () => 0,
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:720",
      "avatar.walk_start",
      "walker.cancel",
      "avatar.walk_end",
      "exit",
      "fall",
    ]);
  });

  it("sits on the level neighbour her leg carried her onto", async () => {
    const h = makeHarness({
      windows: async () => [HOST, LEDGE],
      walkMovesTo: { y: 480 },
      rng: seqRng(0, 1, 1, 1),
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    // The leg reaches 1600, which is 100 px past the seam at the host's right edge.
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1400",
      "avatar.walk_start",
      "sit:1",
      "abandon",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1500,900:500:commit",
    ]);

    // The seat across the seam is a perch like any other: the dwell runs on it.
    await h.frame(0.5);
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1400",
      "avatar.walk_start",
      "sit:1",
      "abandon",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1500,900:500:commit",
    ]);
    await h.frame(2);
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1400",
      "avatar.walk_start",
      "sit:1",
      "abandon",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1500,900:500:commit",
      "suspend",
      "stand:480",
      "walk:1700",
      "avatar.walk_start",
      "sit:1",
      "abandon",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1500,900:500:commit",
    ]);
  });

  it("sits back on the host when the leg stops short of the seam", async () => {
    const h = makeHarness({
      windows: async () => [HOST, LEDGE],
      walkMovesTo: { y: 480 },
      rng: seqRng(0, 1, 0, 1),
    });
    h.percher.start();

    await h.frame();
    await h.frame(1.1);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1080",
      "avatar.walk_start",
      "sit:1",
      "resume:420",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);
  });

  type StayPutCase = [
    title: string,
    scenario: () => { over: Over; drive: (h: Harness) => Promise<void> },
  ];

  const stayPutCases: StayPutCase[] = [
    [
      "the far end of the ledge closes under her feet on the host",
      () => {
        const walking = deferred<"arrived" | "lost">();
        let windows = [HOST, LEDGE];
        return {
          over: { walk: walking.promise, windows: async () => windows, rng: seqRng(0, 1, 1, 1) },
          drive: async (h) => {
            await h.frame();
            await h.frame(1.1);
            windows = [HOST];
            await h.frame(0.8);
            await h.frame(0.8);
          },
        };
      },
    ],
    [
      "the host closes after her feet have crossed the seam",
      () => {
        const walking = deferred<"arrived" | "lost">();
        let windows = [HOST, LEDGE];
        return {
          over: {
            walk: walking.promise,
            walkMovesTo: { y: 480 },
            windows: async () => windows,
            rng: seqRng(0, 1, 1, 1),
          },
          drive: async (h) => {
            await h.frame();
            await h.frame(1.1);
            windows = [LEDGE];
            await h.frame(0.8);
            await h.frame(0.8);
          },
        };
      },
    ],
  ];

  it.each(stayPutCases)("stays put when %s", async (_case, scenario) => {
    const { over, drive } = scenario();
    const h = makeHarness(over);
    h.percher.start();
    await drive(h);

    expect(h.calls).toEqual(["suspend", "stand:480", "walk:1400", "avatar.walk_start"]);
  });

  it("falls when the ledge window under her feet goes", async () => {
    const walking = deferred<"arrived" | "lost">();
    let windows = [HOST, LEDGE];
    const h = makeHarness({
      walk: walking.promise,
      walkMovesTo: { y: 480 },
      windows: async () => windows,
      rng: seqRng(0, 1, 1, 1),
    });
    h.percher.start();
    await h.frame();
    await h.frame(1.1);
    windows = [HOST];

    await h.frame(0.8);

    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1400",
      "avatar.walk_start",
      "walker.cancel",
      "avatar.walk_end",
      "exit",
      "fall",
    ]);
  });

  it("drops the suspension when a pickup catches her mid-crossing", async () => {
    const walking = deferred<"arrived" | "lost">();
    const h = makeHarness({
      walk: walking.promise,
      walkMovesTo: { y: 480 },
      windows: async () => [HOST, LEDGE],
      rng: seqRng(0, 1, 1, 1),
    });
    h.percher.start();
    await h.frame();
    await h.frame(1.1);

    h.percher.cancel();
    expect(h.calls).toEqual([
      "suspend",
      "stand:480",
      "walk:1400",
      "avatar.walk_start",
      "walker.cancel",
      "jumper.cancel",
      "sitter.cancel",
      "avatar.walk_cancel",
      "abandon",
    ]);

    walking.resolve("arrived");
    await h.frame();

    expect(h.calls).toHaveLength(9);
  });

  it("takes the seat on the window a fall came down on", async () => {
    // Standing on the neighbour's top edge at x 1700, where the fall left her.
    const h = makeHarness({
      windows: async () => [HOST, NEIGHBOUR],
      initialPos: { x: 1500, y: 480 },
      armed: false,
    });
    h.percher.start();

    h.percher.landOn(NEIGHBOUR);
    await h.frame();

    expect(h.calls).toEqual([
      "walk:1580",
      "avatar.walk_start",
      "sit:1",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1560,900:500:commit",
    ]);
    expect(h.setBodyYaw).toHaveBeenLastCalledWith(0, 400);

    // The seat she landed on is a perch like any other: the dwell runs on it.
    await h.frame(0.5);
    expect(h.calls).toEqual([
      "walk:1580",
      "avatar.walk_start",
      "sit:1",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1560,900:500:commit",
    ]);
    await h.frame(2);
    expect(h.calls).toEqual([
      "walk:1580",
      "avatar.walk_start",
      "sit:1",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1560,900:500:commit",
      "suspend",
      "stand:480",
      "walk:1200",
      "avatar.walk_start",
      "walker.cancel",
      "avatar.walk_end",
      "exit",
      "fall",
    ]);
  });

  it("sits down before taking the seat a fall came down on, from where the sit leaves the window", async () => {
    const h = makeHarness({
      windows: async () => [HOST, NEIGHBOUR],
      initialPos: { x: 1500, y: 480 },
      armed: false,
      sitDropPx: 120,
    });
    h.percher.start();

    h.percher.landOn(NEIGHBOUR);
    await h.frame();

    expect(h.calls).toEqual([
      "walk:1580",
      "avatar.walk_start",
      "sit:1",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1560,900:500:commit",
    ]);
    expect(h.positions.at(-1)).toEqual({ x: 1500, y: 600 });
  });

  it("leaves a landing unseated when its sit-down is lost", async () => {
    const h = makeHarness({
      windows: async () => [HOST, NEIGHBOUR],
      initialPos: { x: 1500, y: 480 },
      armed: false,
      sitResult: "lost",
    });
    h.percher.start();

    h.percher.landOn(NEIGHBOUR);
    await h.frame();

    expect(h.calls).toEqual(["walk:1580", "avatar.walk_start", "sit:1", "avatar.walk_end"]);
  });

  it("keeps a landing whose body reads are not ready and takes it on the next tick", async () => {
    let reads = 0;
    const h = makeHarness({
      windows: async () => [HOST, NEIGHBOUR],
      initialPos: { x: 1500, y: 480 },
      armed: false,
      anchor: () => (++reads === 1 ? null : { x: 200, y: 420 }),
    });
    h.percher.start();

    h.percher.landOn(NEIGHBOUR);
    await h.frame();
    expect(h.calls).toEqual([]);

    await h.frame();

    expect(h.calls).toEqual([
      "walk:1580",
      "avatar.walk_start",
      "sit:1",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1560,900:500:commit",
    ]);
  });

  it("takes the seat without a walk when the user asked for no motion", async () => {
    const h = makeHarness({
      windows: async () => [HOST, NEIGHBOUR],
      initialPos: { x: 1500, y: 480 },
      armed: false,
      reducedMotion: true,
    });
    h.percher.start();

    h.percher.landOn(NEIGHBOUR);
    await h.frame();

    expect(h.calls).toEqual(["sit:1", "avatar.window_sit", "adopt:7:1560,900:500:commit"]);
  });

  it("waits for the touchdown clip to give the body back before taking the seat", async () => {
    const h = makeHarness({
      windows: async () => [NEIGHBOUR],
      initialPos: { x: 1500, y: 480 },
      armed: false,
      motion: { id: "landing", kind: "oneshot" },
    });
    h.percher.start();

    h.percher.landOn(NEIGHBOUR);
    await h.frame();
    await h.frame();
    expect(h.calls).toEqual([]);

    h.setMotion({ id: "idle", kind: "ambient" });
    await h.frame();

    expect(h.calls).toEqual([
      "walk:1580",
      "avatar.walk_start",
      "sit:1",
      "avatar.walk_end",
      "avatar.window_sit",
      "adopt:7:1560,900:500:commit",
    ]);
  });

  type LandingWatchCase = [
    title: string,
    scenario: () => { over: Over; drive: (h: Harness) => Promise<void> },
    expected: string[],
  ];

  const landingWatchCases: LandingWatchCase[] = [
    [
      "its window has gone by the time the seat is read",
      () => ({
        over: { windows: async () => [], initialPos: { x: 1500, y: 480 }, armed: false },
        drive: async (h) => {
          await h.frame();
        },
      }),
      ["target_lost"],
    ],
    [
      "its window slid away before the seat was taken",
      () => ({
        over: {
          windows: async () => [{ ...NEIGHBOUR, x: NEIGHBOUR.x + 40 }],
          initialPos: { x: 1500, y: 480 },
          armed: false,
        },
        drive: async (h) => {
          await h.frame();
        },
      }),
      ["target_lost"],
    ],
    [
      "its window closes during the touchdown clip",
      () => {
        let stack = [NEIGHBOUR];
        return {
          over: {
            windows: async () => stack,
            initialPos: { x: 1500, y: 480 },
            armed: false,
            motion: { id: "landing", kind: "oneshot" as const },
          },
          drive: async (h) => {
            await h.frame(0.4);
            stack = [];
            await h.frame(0.4);
            h.setMotion({ id: "idle", kind: "ambient" });
            await h.frame();
          },
        };
      },
      ["target_lost"],
    ],
    [
      "its window is dragged away during the touchdown clip",
      () => {
        let stack = [NEIGHBOUR];
        return {
          over: {
            windows: async () => stack,
            initialPos: { x: 1500, y: 480 },
            armed: false,
            motion: { id: "landing", kind: "oneshot" as const },
          },
          drive: async (h) => {
            stack = [{ ...NEIGHBOUR, x: NEIGHBOUR.x + 20 }];
            await h.frame(0.8);
          },
        };
      },
      ["target_lost"],
    ],
    [
      "a window comes up over her feet during the touchdown clip",
      () => {
        let stack: WindowRect[] = [NEIGHBOUR];
        return {
          over: {
            windows: async () => stack,
            initialPos: { x: 1500, y: 480 },
            armed: false,
            motion: { id: "landing", kind: "oneshot" as const },
          },
          drive: async (h) => {
            // The cover reaches across her feet at 1700, so nothing of the target is under them.
            stack = [cover(1650, 300, 9), NEIGHBOUR];
            await h.frame(0.8);
          },
        };
      },
      ["target_lost"],
    ],
    [
      "a window in front stops short of her feet",
      () => {
        let stack: WindowRect[] = [NEIGHBOUR];
        return {
          over: {
            windows: async () => stack,
            initialPos: { x: 1500, y: 480 },
            armed: false,
            motion: { id: "landing", kind: "oneshot" as const },
          },
          drive: async (h) => {
            // Its near edge is at 1800, clear of her feet at 1700.
            stack = [cover(1800, 200, 9), NEIGHBOUR];
            await h.frame(0.8);
            h.setMotion({ id: "idle", kind: "ambient" });
            await h.frame();
          },
        };
      },
      ["sit:1", "avatar.window_sit", "adopt:7:1560,900:500:commit"],
    ],
    [
      "its window is covered by the time the seat is read",
      () => ({
        over: {
          windows: async () => [cover(1650, 300, 9), NEIGHBOUR],
          initialPos: { x: 1500, y: 480 },
          armed: false,
        },
        drive: async (h) => {
          await h.frame();
        },
      }),
      ["target_lost"],
    ],
    [
      "its window barely moved and she is seated on it",
      () => {
        let stack = [HOST, NEIGHBOUR];
        return {
          over: {
            windows: async () => stack,
            initialPos: { x: 1500, y: 480 },
            armed: false,
            motion: { id: "landing", kind: "oneshot" as const },
          },
          drive: async (h) => {
            stack = [HOST, { ...NEIGHBOUR, x: NEIGHBOUR.x + 5 }];
            await h.frame(0.8);
            h.setMotion({ id: "idle", kind: "ambient" });
            await h.frame();
          },
        };
      },
      [
        "walk:1580",
        "avatar.walk_start",
        "sit:1",
        "avatar.walk_end",
        "avatar.window_sit",
        "adopt:7:1565,900:500:commit",
      ],
    ],
  ];

  it.each(
    landingWatchCases,
  )("settles a pending landing when %s", async (_case, scenario, expected) => {
    const { over, drive } = scenario();
    const h = makeHarness(over);
    h.percher.start();

    h.percher.landOn(NEIGHBOUR);
    await drive(h);

    expect(h.calls).toEqual(expected);
  });

  it("watches a pending landing on the poll cadence, one read at a time", async () => {
    const pending = deferred<WindowRect[]>();
    let reads = 0;
    let hold = false;
    const h = makeHarness({
      windows: () => {
        reads++;
        return hold ? pending.promise : Promise.resolve([NEIGHBOUR]);
      },
      initialPos: { x: 1500, y: 480 },
      armed: false,
      motion: { id: "landing", kind: "oneshot" },
    });
    h.percher.start();

    h.percher.landOn(NEIGHBOUR);
    // Two seconds of frames against a 700 ms cadence: two reads, not twenty.
    for (let i = 0; i < 20; i++) await h.frame(0.1);
    expect(reads).toBe(2);

    // From here a read never comes back, so the cadence issues nothing on top of it.
    hold = true;
    await h.frame(0.8);
    await h.frame(0.8);
    expect(reads).toBe(3);
  });

  it("drops a pending landing when the user picks her up first", async () => {
    const h = makeHarness({
      windows: async () => [NEIGHBOUR],
      initialPos: { x: 1500, y: 480 },
      armed: false,
      motion: { id: "drag", kind: "reactive" },
    });
    h.percher.start();

    h.percher.landOn(NEIGHBOUR);
    h.percher.cancel();
    h.setMotion({ id: "idle", kind: "ambient" });
    await h.frame();

    expect(h.calls).toEqual(["jumper.cancel", "sitter.cancel"]);
  });

  it("does not let an older attempt clear the starting state of a newer generation", async () => {
    const first = deferred<WindowRect[]>();
    const second = deferred<WindowRect[]>();
    let survey = 0;
    const windows = vi.fn(() => {
      survey++;
      if (survey === 1) return first.promise;
      if (survey === 2) return second.promise;
      return Promise.resolve([HOST]);
    });
    const h = makeHarness({ windows });
    h.percher.start();
    await h.frame();
    await h.frame(1.1);

    h.percher.cancel();
    await h.frame();
    await h.frame(2.1);
    await h.frame(0.1);
    expect(windows).toHaveBeenCalledTimes(2);

    first.resolve([HOST]);
    await h.frame();
    await h.frame(1.1);
    await h.frame(1.1);

    expect(windows).toHaveBeenCalledTimes(2);
    second.resolve([HOST]);
    await h.frame();
  });
});
