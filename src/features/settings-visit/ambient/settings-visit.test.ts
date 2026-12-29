import { describe, expect, it, vi } from "vitest";
import type { HoldOptions } from "../../../ambient/locomotion/hold/holds";
import { avatarFixture } from "../../../config/load-test-helpers";
import type { StageConfig } from "../../../config/validators/avatar/types";
import type { StageSpot } from "../../../io/bridge/settings-bridge";
import type { ScreenMonitor } from "../../../io/window/geometry/screen-geometry";
import type { MotionClaim, Renderer } from "../../../renderer";
import { createSettingsVisit, type SettingsVisitDeps } from "./settings-visit";

// One 1920 × 900 pt monitor at scale 2, its work area ending at 875 pt.
const monitor: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1920, height: 900 },
  workArea: { x: 0, y: 25, width: 1920, height: 850 },
  scaleFactor: 2,
};
// The stage spot is 400 × 600 pt, so her 400 × 600 window docks at the stage spot's own origin, (100, 80).
const stageSpot: StageSpot = { x: 100, y: 80, width: 400, height: 600, scale: 2 };
// The stage spot the stage peek was measured on, its right edge at 684 pt.
const wideStageSpot: StageSpot = { x: 284, y: 158, width: 400, height: 600, scale: 2 };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function harness(
  opts: {
    at?: { x: number; y: number };
    native?: boolean;
    /** Frames her in the settings window's physical px, as on Windows. */
    windows?: boolean;
    storage?: Storage;
    /** Her feet's y in her window at its starting size, fit by her height, by default at its bottom; null with no VRM loaded. */
    feet?: number | null;
    /** Her Mood emotion, by default neutral. */
    mood?: string;
    /** What the entry pick draws, in [0, 1). */
    roll?: number;
    /** Her on-screen height in px at her window's starting size; null with no probe. */
    charHpx?: number | null;
    /** Whether the renderer accepts a stage peek pin. */
    pinAccepted?: boolean;
    /** Edge entries in place of the shipped ones. */
    edgeEntries?: StageConfig["edge_entries"];
    /** Her window's logical size, by default 400 × 600. */
    size?: { width: number; height: number };
    /** The aspect below which the camera fit binds on her width, by default none. */
    bound?: number;
    /** Her stored wheel zoom, by default 1. */
    zoom?: number;
  } = {},
) {
  // Her window in screen points.
  const real = {
    x: opts.at?.x ?? 1300,
    y: opts.at?.y ?? 80,
    width: opts.size?.width ?? 400,
    height: opts.size?.height ?? 600,
  };
  type Size = { width: number; height: number };
  const start: Size = { width: real.width, height: real.height };
  const startHeight = start.height;
  // Her fit distance over the height-only one: width-bound below `bound`, over her zoom, eased away by stage framing `k`.
  const distance = (s: Size, k: number): number => {
    const own = Math.max(1, ((opts.bound ?? 0) * s.height) / s.width) / (opts.zoom ?? 1);
    return own + (1 - own) * k;
  };
  const drawnScale = (s: Size, k: number): number => s.height / distance(s, k);
  const feetBase = (opts.feet ?? startHeight) / startHeight;
  const feetShareAt = (s: Size, k: number): number => 0.5 + (feetBase - 0.5) / distance(s, k);
  const charHpxAt = (s: Size, k: number): number =>
    ((opts.charHpx ?? 500) * drawnScale(s, k)) / startHeight;
  const ticks = new Set<(ctx: { dt: number }) => void>();
  const walked: Array<[number, number]> = [];
  /** The size of each carry frame. */
  const sized: Array<[number, number]> = [];
  /** Her real window's moves and her canvas's vanish, land and appear, in order. */
  const events: string[] = [];
  const travels: Array<{ end: ReturnType<typeof vi.fn> }> = [];
  let virtual = { ...real };
  // The size the renderer last fit her to: the carry's view while a travel parks her, else her
  // window's size at its last refit.
  let drawn: Size = { ...start };
  // The stage framing the renderer last applied.
  let drawnK = 0;
  let busy = false;
  let travelling = false;
  const frameWindow = {
    frame: async () => ({ ...real }),
    moveTo: vi.fn(async (x: number, y: number) => {
      events.push(`move ${x},${y}`);
      real.x = x;
      real.y = y;
    }),
    setFrame: vi.fn(async (rect: { x: number; y: number; width: number; height: number }) => {
      events.push(`frame ${rect.x},${rect.y},${rect.width},${rect.height}`);
      Object.assign(real, rect);
    }),
  };
  const locomotion = {
    hold: vi.fn<(holder: "settings-visit", on: boolean, opts?: HoldOptions) => void>(),
    abortTravel: vi.fn(async () => {}),
    widen: vi.fn(async (_end: { x: number; y: number; width: number; height: number }) => {
      virtual = { ...real };
      drawn = virtual;
      const end = vi.fn(async () => {
        Object.assign(real, virtual);
        drawn = { width: real.width, height: real.height };
      });
      travels.push({ end });
      return {
        win: {
          ...frameWindow,
          frame: async () => ({ ...virtual }),
          moveTo: async (x: number, y: number) => {
            Object.assign(virtual, { x, y });
            walked.push([x, y]);
          },
          setFrame: async (rect: { x: number; y: number; width: number; height: number }) => {
            Object.assign(virtual, rect);
            walked.push([rect.x, rect.y]);
            sized.push([rect.width, rect.height]);
          },
        },
        end,
      };
    }),
    release: vi.fn(),
    drop: vi.fn(async (_opts: { landOnSeam: true }) => {}),
    isTravelling: () => travelling,
    frame: { frameWindow: () => frameWindow, listMonitors: async () => [monitor] },
  };
  const dock = {
    attach: vi.fn(async () => opts.native ?? true),
    detach: vi.fn(async () => {}),
  };
  const placeAtScale = vi.fn<NonNullable<SettingsVisitDeps["placeAtScale"]>>(async () => true);
  /** The motion the renderer plays now, and its play time (s). */
  let current = "idle";
  let motionTime: number | null = 0;
  /** The claim of the clip a `playMotion` started; anything else taking the body drops it. */
  let claim: MotionClaim | null = null;
  const playMotion = vi.fn<Renderer["playMotion"]>((motion) => {
    current = motion?.id ?? "idle";
    if (!motion) {
      claim = null;
      return null;
    }
    const own: MotionClaim = {
      id: motion.id,
      isActive: () => claim === own,
      release: () => {
        if (claim !== own) return false;
        playMotion(null);
        return true;
      },
    };
    claim = own;
    return own;
  });
  const setPeekTarget = vi.fn<Renderer["setPeekTarget"]>((target) => {
    if (target) events.push(`pin ${target.targetXpx}`);
    return opts.pinAccepted ?? true;
  });
  const setBodyYaw = vi.fn<Renderer["setBodyYaw"]>();
  const vanish = vi.fn(async () => {
    events.push("vanish");
  });
  let reduced = false;
  const setStageFraming = vi.fn((k: number) => {
    drawnK = k;
  });
  const refitTo = vi.fn(async (width: number, height: number) => {
    drawn = { width, height };
  });
  // Her yaw is watched, though she never turns while carried.
  const renderer: SettingsVisitDeps["renderer"] & Pick<Renderer, "setBodyYaw"> = {
    onTick: (fn) => {
      const cb = fn as (ctx: { dt: number }) => void;
      ticks.add(cb);
      return () => ticks.delete(cb);
    },
    playMotion,
    // configs/motions.json registers peek as a state, the clip the motion controller returns to.
    getCurrentMotion: () => ({
      id: current,
      vrma_path: "",
      kind: current === "peek" ? ("state" as const) : ("oneshot" as const),
      transient: false,
    }),
    getCurrentMotionTime: () => motionTime,
    setBodyYaw,
    setPeekTarget,
    getPerchProbe: () =>
      opts.charHpx === null
        ? null
        : { seatPx: { x: 200, y: 300 }, charHpx: charHpxAt(drawn, drawnK) },
    getFrameFit: (width: number, height: number, k: number) =>
      opts.feet === null
        ? null
        : {
            feetShare: feetShareAt({ width, height }, k),
            scale: drawnScale({ width, height }, k) / drawnScale(drawn, drawnK),
          },
    setStageFraming,
    vanish,
    land: async (origin) => {
      events.push(`land ${JSON.stringify(origin)}`);
    },
    appear: async () => {
      events.push("appear");
    },
  };
  const onAngryStay = vi.fn();
  let mood = opts.mood ?? "neutral";
  const settingsVisit = createSettingsVisit({
    settingsLabel: "settings",
    storage: opts.storage ?? fakeStorage(),
    isBusy: () => busy,
    peek: { active: () => false, exit: async () => {} },
    locomotion,
    renderer,
    hitTest: { setMoving: vi.fn() },
    // Projected with the last fit onto the page as it is now.
    characterAnchor: () =>
      opts.feet === null ? null : { x: 200, y: feetShareAt(drawn, drawnK) * real.height },
    dock,
    ...(opts.windows && { placeAtScale }),
    refitTo,
    reducedMotion: () => reduced,
    stage: () => ({
      ...avatarFixture().stage,
      ...(opts.edgeEntries && { edge_entries: opts.edgeEntries }),
    }),
    mood: () => mood,
    random: () => opts.roll ?? 0,
    onAngryStay,
  });
  // A hook added during a tick runs on that tick, as in the renderer's frame loop.
  const tick = (ms: number) => {
    for (const cb of ticks) cb({ dt: ms / 1000 });
  };
  /** Ticks in 10 ms frames until nothing listens, then lets the walk settle. */
  /** Ticks in 10 ms frames until `step` settles, however she travels. */
  const finish = async (step: Promise<void>) => {
    let settled = false;
    const settle = () => {
      settled = true;
    };
    step.then(settle, settle);
    while (!settled) {
      tick(10);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await step;
  };
  /** An agent move, or a user drag, takes her from the Settings visit's hold. */
  const abort = (by: "agent" | "drag" = "agent") =>
    locomotion.hold.mock.calls.findLast(([, on]) => on)?.[2]?.onAbort?.(by);
  /** Waits for her pickup and ticks through its 200 ms hold. */
  const pickUp = async () => {
    await vi.waitFor(() => expect(ticks.size).toBe(1));
    tick(200);
  };
  return {
    settingsVisit,
    real,
    walked,
    sized,
    events,
    vanish,
    playMotion,
    setPeekTarget,
    setBodyYaw,
    pickUp,
    setCurrent: (id: string) => {
      current = id;
      claim = null;
    },
    setMotionTime: (s: number | null) => {
      motionTime = s;
    },
    finish,
    travels,
    ticks,
    tick,
    abort,
    locomotion,
    dock,
    frameWindow,
    placeAtScale,
    refitTo,
    setStageFraming,
    setBusy: (on: boolean) => {
      busy = on;
    },
    setReduced: (on: boolean) => {
      reduced = on;
    },
    setTravelling: (on: boolean) => {
      travelling = on;
    },
    setMood: (next: string) => {
      mood = next;
    },
    onAngryStay,
  };
}

function fakeStorage(): Storage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
    clear: () => items.clear(),
    key: () => null,
    get length() {
      return items.size;
    },
  };
}

/** Docks her from (1300, 80) onto `rect` and returns the harness. */
async function docked(opts: Parameters<typeof harness>[0] = {}, rect: StageSpot = stageSpot) {
  const h = harness(opts);
  await h.finish(h.settingsVisit.onStage(rect));
  return h;
}

/** Lets every pending promise and timer-0 callback run. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createSettingsVisit — place", () => {
  it("reports the settings stage while the visit runs and desktop before and after it", async () => {
    const h = harness();

    expect(h.settingsVisit.placeOf?.()).toBe("desktop");
    await h.finish(h.settingsVisit.onStage(stageSpot));
    expect(h.settingsVisit.placeOf?.()).toBe("settings_stage");
    await h.finish(h.settingsVisit.goHome());
    expect(h.settingsVisit.placeOf?.()).toBe("desktop");
  });
});

describe("createSettingsVisit", () => {
  it("picks her up, holds still, carries her slow, then fast, then slow facing front, and docks", async () => {
    const h = harness();
    const done = h.settingsVisit.onStage(stageSpot);
    await vi.waitFor(() => expect(h.ticks.size).toBe(1));

    expect(h.playMotion.mock.calls).toEqual([[{ id: "drag" }]]);
    h.tick(199);
    expect(h.walked).toEqual([]);
    h.tick(1);
    await vi.waitFor(() => expect(h.ticks.size).toBe(1));
    // 1200 pt to go takes 900 ms: 10%, 50% and 90% of it, then the end.
    for (const ms of [90, 360, 360, 90]) h.tick(ms);
    await done;

    expect(h.setBodyYaw).not.toHaveBeenCalled();
    expect(h.locomotion.widen).toHaveBeenCalledExactlyOnceWith({
      x: 100,
      y: 80,
      width: 400,
      height: 600,
    });
    expect(h.walked).toEqual([
      [1295, 80],
      [700, 80],
      [105, 80],
      [100, 80],
    ]);
    expect([h.real.x, h.real.y]).toEqual([100, 80]);
    expect(h.dock.attach).toHaveBeenCalledOnce();
  });

  it.each([
    [1300, 900],
    [400, 675],
  ])("carries her from x %d onto the stage spot in %d ms after the hold", async (x, ms) => {
    const h = harness({ at: { x, y: 80 } });
    const done = h.settingsVisit.onStage(stageSpot);
    await h.pickUp();
    await vi.waitFor(() => expect(h.ticks.size).toBe(1));

    h.tick(ms - 1);
    expect(h.ticks.size).toBe(1);
    h.tick(1);
    await done;

    expect(h.ticks.size).toBe(0);
    expect(h.dock.attach).toHaveBeenCalledOnce();
  });

  it("fades out and in under reduced motion, picking nothing up", async () => {
    const h = harness();
    h.setReduced(true);

    await h.settingsVisit.onStage(stageSpot);

    expect(h.locomotion.widen).not.toHaveBeenCalled();
    expect(h.events).toEqual(["vanish", "frame 100,80,400,600", "appear"]);
    expect(h.playMotion).not.toHaveBeenCalledWith({ id: "drag" });
    expect(h.dock.attach).toHaveBeenCalledOnce();
  });

  it("picks her up and holds still before she vanishes", async () => {
    const h = harness({ at: { x: 1500, y: 80 } });
    const done = h.settingsVisit.onStage(stageSpot);
    await vi.waitFor(() => expect(h.ticks.size).toBe(1));

    expect(h.playMotion.mock.calls).toEqual([[{ id: "drag" }]]);
    h.tick(199);
    expect(h.vanish).not.toHaveBeenCalled();
    h.tick(1);
    await done;

    expect(h.events).toEqual(["vanish", "frame 100,80,400,600", 'land {"x":200,"y":600}']);
  });

  it.each([
    ["over 1200 pt on her monitor", { x: 1500, y: 80 }],
    ["from a spot on no monitor", { x: 100, y: 700 }],
  ])("vanishes and lands on the stage spot %s", async (_, at) => {
    const h = harness({ at });

    await h.finish(h.settingsVisit.onStage(stageSpot));

    expect(h.locomotion.widen).not.toHaveBeenCalled();
    expect(h.events).toEqual(["vanish", "frame 100,80,400,600", 'land {"x":200,"y":600}']);
    expect(h.dock.attach).toHaveBeenCalledOnce();
  });

  it("vanishes and fades in on the stage spot when no VRM gives her feet", async () => {
    const h = harness({ at: { x: 1500, y: 80 }, feet: null });

    await h.finish(h.settingsVisit.onStage(stageSpot));

    expect(h.events).toEqual(["vanish", "frame 100,80,400,600", "appear"]);
  });

  it("shows her again when a drag takes her mid-vanish", async () => {
    const h = harness({ at: { x: 1500, y: 80 } });
    const vanished = deferred<void>();
    h.vanish.mockImplementationOnce(() => {
      h.events.push("vanish");
      return vanished.promise;
    });
    const done = h.settingsVisit.onStage(stageSpot);
    await h.pickUp();
    await vi.waitFor(() => expect(h.vanish).toHaveBeenCalledOnce());

    await h.abort();
    vanished.resolve();
    await done;

    expect(h.events).toEqual(["vanish", "appear"]);
    expect(h.dock.attach).not.toHaveBeenCalled();
  });

  it("leaves her to the newer move when the window closes and reopens mid-vanish", async () => {
    const h = harness({ at: { x: 1500, y: 80 } });
    const vanished = deferred<void>();
    h.vanish.mockImplementationOnce(() => {
      h.events.push("vanish");
      return vanished.promise;
    });
    const first = h.settingsVisit.onStage(stageSpot);
    await h.pickUp();
    await vi.waitFor(() => expect(h.vanish).toHaveBeenCalledOnce());

    await h.settingsVisit.onStage(null);
    const second = h.settingsVisit.onStage(stageSpot);
    await h.pickUp();
    await second;
    vanished.resolve();
    await first;

    expect(h.events).toEqual([
      "vanish",
      "frame 1500,80,400,600",
      "appear",
      "vanish",
      "frame 100,80,400,600",
      'land {"x":200,"y":600}',
    ]);
    expect(h.dock.attach).toHaveBeenCalledOnce();
  });

  it("shows her again when her window fails to move mid-vanish", async () => {
    const h = harness({ at: { x: 1500, y: 80 } });
    h.frameWindow.setFrame.mockRejectedValueOnce(new Error("window gone"));

    await expect(h.finish(h.settingsVisit.onStage(stageSpot))).rejects.toThrow("window gone");

    expect(h.events).toEqual(["vanish", "appear"]);
  });

  it("shows her before she walks home when the window closes mid-vanish", async () => {
    // From a spot on no monitor; her home is then the floor 195 pt below the stage spot.
    const h = harness({ at: { x: 100, y: 700 } });
    const moving = deferred<void>();
    h.frameWindow.setFrame.mockImplementationOnce(async (rect) => {
      Object.assign(h.real, rect);
      return moving.promise;
    });
    const first = h.settingsVisit.onStage(stageSpot);
    await h.pickUp();
    await vi.waitFor(() => expect(h.frameWindow.setFrame).toHaveBeenCalledOnce());

    const home = h.settingsVisit.onStage(null);
    await vi.waitFor(() => expect(h.locomotion.widen).toHaveBeenCalledOnce());

    expect(h.events).toEqual(["vanish", "appear"]);
    await h.finish(home);
    moving.resolve();
    await first;
  });

  it.each([
    [560, 120],
    [null, 80],
  ])("stands her feet at %j in her window on the stage spot's bottom edge, at y %d", async (feet, y) => {
    const h = harness({ feet });
    h.setReduced(true);

    await h.settingsVisit.onStage(stageSpot);

    expect(h.frameWindow.setFrame).toHaveBeenCalledExactlyOnceWith({
      x: 100,
      y,
      width: 400,
      height: 600,
    });
  });

  it("holds her, leaves her seat and lets a running travel end before she leaves", async () => {
    const h = await docked();

    expect(h.locomotion.hold).toHaveBeenCalledWith("settings-visit", true, {
      onAbort: expect.any(Function),
      endsOnDrag: true,
      keepsGeometry: true,
      pausesKeepOnScreen: true,
    });
    expect(h.locomotion.release).toHaveBeenCalledOnce();
    expect(h.locomotion.abortTravel.mock.invocationCallOrder[0]).toBeLessThan(
      h.locomotion.widen.mock.invocationCallOrder[0]!,
    );
  });

  it("goes home on a null stage spot: undocks, carries her back to her spot, idles with no clip, lets go and drops", async () => {
    const h = await docked();
    h.playMotion.mockClear();

    await h.finish(h.settingsVisit.onStage(null));

    expect(h.playMotion.mock.calls).toEqual([[{ id: "drag" }], [null]]);
    expect(h.playMotion.mock.invocationCallOrder[1]).toBeLessThan(
      h.locomotion.drop.mock.invocationCallOrder[0]!,
    );
    expect(h.dock.detach).toHaveBeenCalledOnce();
    expect(h.locomotion.widen).toHaveBeenLastCalledWith({
      x: 1300,
      y: 80,
      width: 400,
      height: 600,
    });
    expect([h.real.x, h.real.y]).toEqual([1300, 80]);
    expect(h.locomotion.hold).toHaveBeenLastCalledWith("settings-visit", false);
    expect(h.locomotion.drop).toHaveBeenCalledExactlyOnceWith({ landOnSeam: true });
  });

  it("lets go when the window minimises before she has left her spot", async () => {
    const h = harness();
    const ended = deferred<void>();
    h.locomotion.abortTravel.mockReturnValueOnce(ended.promise);
    const done = h.settingsVisit.onStage(stageSpot);
    await vi.waitFor(() => expect(h.locomotion.abortTravel).toHaveBeenCalledOnce());

    await h.settingsVisit.onStage(null);
    ended.resolve();
    await done;

    expect(h.locomotion.hold).toHaveBeenLastCalledWith("settings-visit", false);
    expect(h.locomotion.widen).not.toHaveBeenCalled();
  });

  it("judges her spot gone by the size she left it at, not a size she took on the stage", async () => {
    const h = await docked();
    // On the stage her window grew; with this size her spot's centre would sit below the monitor.
    Object.assign(h.real, { width: 800, height: 1800 });

    await h.finish(h.settingsVisit.goHome());

    expect([h.real.x, h.real.y]).toEqual([1300, 80]);
  });

  it.each([
    ["right of every monitor", { x: 2000, y: 300 }, [1520, 275]],
    ["above and left of every monitor", { x: -900, y: -800 }, [0, 275]],
  ])("goes home to the nearest floor when her spot is %s", async (_, at, home) => {
    const h = await docked({ at });

    await h.finish(h.settingsVisit.goHome());

    expect([h.real.x, h.real.y]).toEqual(home);
  });

  it("follows each stage spot in the settings window's physical px when the shell links nothing on Windows", async () => {
    const h = await docked({ native: false, windows: true });
    h.placeAtScale.mockClear();

    await h.settingsVisit.onStage({ x: 300, y: 100, width: 400, height: 600, scale: 1.5 });

    // Her window takes the 400 × 600 pt stage spot at (300, 100) pt in the settings window's 1.5 scale.
    expect(h.placeAtScale).toHaveBeenCalledExactlyOnceWith(
      { x: 300, y: 100, width: 400, height: 600 },
      1.5,
    );
  });

  it("follows each stage spot in screen points when the shell links nothing on macOS", async () => {
    const h = await docked({ native: false });
    h.frameWindow.setFrame.mockClear();

    await h.settingsVisit.onStage({ x: 300, y: 100, width: 400, height: 600, scale: 1.5 });

    expect(h.frameWindow.setFrame).toHaveBeenCalledExactlyOnceWith({
      x: 300,
      y: 100,
      width: 400,
      height: 600,
    });
  });

  it("natively docked, places her only when the stage spot moved away from her", async () => {
    const h = await docked();
    h.frameWindow.setFrame.mockClear();

    await h.settingsVisit.onStage(stageSpot);
    await h.settingsVisit.onStage({ ...stageSpot, y: 130 });

    expect(h.frameWindow.setFrame.mock.calls).toEqual([
      [{ x: 100, y: 130, width: 400, height: 600 }],
    ]);
  });

  it("holds a stage spot back while a travel parks her frame, and places her on the newest one after", async () => {
    const h = await docked();
    h.frameWindow.setFrame.mockClear();
    h.setTravelling(true);

    await h.settingsVisit.onStage({ ...stageSpot, y: 130 });
    await h.settingsVisit.onStage({ ...stageSpot, y: 160 });
    expect(h.frameWindow.setFrame).not.toHaveBeenCalled();

    h.setTravelling(false);
    await h.settingsVisit.place();
    expect(h.frameWindow.setFrame.mock.calls).toEqual([
      [{ x: 100, y: 160, width: 400, height: 600 }],
    ]);
  });

  it("stays when a drag or an agent command runs at the open, until the window minimises", async () => {
    const h = harness();
    h.setBusy(true);
    await h.settingsVisit.onStage(stageSpot);
    h.setBusy(false);
    await h.settingsVisit.onStage({ ...stageSpot, x: 200 });

    expect(h.locomotion.hold).not.toHaveBeenCalled();

    await h.settingsVisit.onStage(null);
    void h.settingsVisit.onStage(stageSpot);
    await vi.waitFor(() => expect(h.locomotion.widen).toHaveBeenCalledOnce());
  });

  it("lets go when a drag or an agent move takes her, and ignores the window until it minimises", async () => {
    const h = await docked();

    await h.abort();
    await h.settingsVisit.onStage({ ...stageSpot, y: 130 });
    await h.settingsVisit.onStage(null);

    expect(h.dock.detach).toHaveBeenCalledOnce();
    expect(h.locomotion.hold).toHaveBeenLastCalledWith("settings-visit", false);
    expect(h.locomotion.widen).toHaveBeenCalledOnce();
    expect([h.real.x, h.real.y]).toEqual([100, 80]);

    await h.settingsVisit.onStage(stageSpot);
    expect(h.dock.attach).toHaveBeenCalledTimes(2);
  });

  it("stops her carry at once when a drag takes her mid-way: no frame is written after it", async () => {
    const h = harness();
    const done = h.settingsVisit.onStage(stageSpot);
    await h.pickUp();
    await vi.waitFor(() => expect(h.ticks.size).toBe(1));
    h.tick(90);

    const letGo = h.abort();
    expect(h.ticks.size).toBe(0);
    h.tick(360);
    await letGo;
    await done;

    expect(h.walked).toEqual([[1295, 80]]);
  });

  it("moves no real frame after an abort while the travel parks", async () => {
    const h = harness();
    const parked = deferred<Awaited<ReturnType<typeof h.locomotion.widen>>>();
    const widen = h.locomotion.widen.getMockImplementation()!;
    h.locomotion.widen.mockImplementationOnce(async (end) => {
      const travel = await widen(end);
      return parked.promise.then(() => travel);
    });
    const done = h.settingsVisit.onStage(stageSpot);
    await vi.waitFor(() => expect(h.locomotion.widen).toHaveBeenCalledOnce());

    await h.abort();
    parked.resolve(undefined as never);
    await done;

    expect(h.ticks.size).toBe(0);
    expect(h.walked).toEqual([]);
    expect(h.frameWindow.setFrame).not.toHaveBeenCalled();
    expect(h.dock.attach).not.toHaveBeenCalled();
  });

  it("undocks at once when the attach resolves after an abort", async () => {
    const h = harness();
    h.setReduced(true);
    const attached = deferred<boolean>();
    h.dock.attach.mockReturnValueOnce(attached.promise);
    const done = h.settingsVisit.onStage(stageSpot);
    await vi.waitFor(() => expect(h.dock.attach).toHaveBeenCalledOnce());

    await h.abort();
    attached.resolve(true);
    await done;

    expect(h.dock.detach).toHaveBeenCalledOnce();
  });

  it.each([
    ["happy", 0, { id: "excited" }],
  ])("visits the stage with a %s Mood at roll %s and plays %o", async (mood, roll, expected) => {
    const h = harness({ mood, roll });

    await h.finish(h.settingsVisit.onStage(stageSpot));

    expect(h.locomotion.widen).toHaveBeenCalled();
    expect(h.dock.attach).toHaveBeenCalledOnce();
    expect(h.playMotion.mock.calls).toEqual([[{ id: "drag" }], [expected]]);
  });

  it("stays on the desktop with an angry Mood and hands over once", async () => {
    const h = harness({ mood: "angry" });

    await h.finish(h.settingsVisit.onStage(stageSpot));
    await h.finish(h.settingsVisit.onStage({ ...stageSpot, x: 200 }));

    expect(h.onAngryStay).toHaveBeenCalledOnce();
    expect(h.locomotion.widen).not.toHaveBeenCalled();
    expect(h.dock.attach).not.toHaveBeenCalled();
    expect(h.playMotion).not.toHaveBeenCalled();
    expect(h.settingsVisit.placeOf()).toBe("desktop");
  });

  it.each<[string, () => unknown]>([
    [
      "throws",
      () => {
        throw new Error("no");
      },
    ],
    ["rejects", () => Promise.reject(new Error("no"))],
  ])("keeps the visit staying and working when onAngryStay %s", async (_label, fail) => {
    const h = harness({ mood: "angry" });
    h.onAngryStay.mockImplementationOnce(fail);

    await expect(h.settingsVisit.onStage(stageSpot)).resolves.toBeUndefined();
    expect(h.settingsVisit.placeOf()).toBe("desktop");

    await h.settingsVisit.onStage(null);
    h.setMood("neutral");
    await h.finish(h.settingsVisit.onStage(stageSpot));
    expect(h.dock.attach).toHaveBeenCalledOnce();
    expect(h.settingsVisit.placeOf()).toBe("settings_stage");
  });

  it("waits for a trip home in progress before handing an angry reopen over", async () => {
    const h = await docked();
    const dropped = deferred<void>();
    h.locomotion.drop.mockImplementationOnce(async () => {
      await dropped.promise;
    });
    const home = h.settingsVisit.onStage(null);
    await h.pickUp();
    await vi.waitFor(() => expect(h.ticks.size).toBe(1));
    for (const ms of [90, 360, 360, 90]) h.tick(ms);
    await vi.waitFor(() => expect(h.locomotion.drop).toHaveBeenCalledOnce());

    h.setMood("angry");
    await h.settingsVisit.onStage(stageSpot);

    expect(h.onAngryStay).not.toHaveBeenCalled();
    dropped.resolve();
    await h.finish(home);
    await vi.waitFor(() => expect(h.onAngryStay).toHaveBeenCalledOnce());
    expect(h.onAngryStay.mock.invocationCallOrder[0]).toBeGreaterThan(
      h.locomotion.drop.mock.invocationCallOrder[0]!,
    );
  });

  it("drops the angry handover when Settings closes again or a move takes her during the trip", async () => {
    {
      const h = await docked();
      const blocked = deferred<void>();
      h.locomotion.abortTravel.mockReturnValueOnce(blocked.promise);
      const trip = h.settingsVisit.onStage(null);
      await vi.waitFor(() => expect(h.locomotion.abortTravel).toHaveBeenCalled());
      h.setMood("angry");
      await h.settingsVisit.onStage(stageSpot);
      await h.settingsVisit.onStage(null);

      blocked.resolve();
      await h.finish(trip);
      expect(h.onAngryStay).not.toHaveBeenCalled();
    }
    for (const by of ["drag", "agent"] as const) {
      const h = await docked();
      const blocked = deferred<void>();
      h.locomotion.abortTravel.mockReturnValueOnce(blocked.promise);
      const trip = h.settingsVisit.onStage(null);
      await vi.waitFor(() => expect(h.locomotion.abortTravel).toHaveBeenCalled());
      h.setMood("angry");
      await h.settingsVisit.onStage(stageSpot);
      await h.abort(by);

      blocked.resolve();
      await h.finish(trip);
      expect(h.onAngryStay, by).not.toHaveBeenCalled();
    }
  });

  it("plays one entry clip of her Mood's set once docked, never the set's last one", async () => {
    const h = await docked({ mood: "sad" });

    expect(h.playMotion.mock.calls).toEqual([[{ id: "drag" }], [{ id: "stretch" }]]);
    expect(h.dock.attach.mock.invocationCallOrder[0]).toBeLessThan(
      h.playMotion.mock.invocationCallOrder[1]!,
    );

    await h.finish(h.settingsVisit.onStage(null));
    h.playMotion.mockClear();
    await h.finish(h.settingsVisit.onStage(stageSpot));
    expect(h.playMotion.mock.calls).toEqual([[{ id: "drag" }], [{ id: "idle_10" }]]);
  });

  it("records the entry clip only once it plays", async () => {
    const h = harness();
    const done = h.settingsVisit.onStage(stageSpot);
    await h.pickUp();
    await h.abort();
    await done;
    await h.settingsVisit.onStage(null);
    h.playMotion.mockClear();

    await h.finish(h.settingsVisit.onStage(stageSpot));

    expect(h.playMotion.mock.calls).toEqual([[{ id: "drag" }], [{ id: "hi_02" }]]);
  });

  it("after a reload, docks onto the open stage with no carry and no entry clip, and goes home to her spot", async () => {
    const storage = fakeStorage();
    await docked({ storage });
    const reloaded = harness({ at: { x: 100, y: 80 }, storage });

    await reloaded.settingsVisit.onStage(stageSpot);
    expect(reloaded.locomotion.widen).not.toHaveBeenCalled();
    expect(reloaded.playMotion).not.toHaveBeenCalled();
    expect(reloaded.dock.attach).toHaveBeenCalledOnce();
    expect(reloaded.setStageFraming).toHaveBeenCalledExactlyOnceWith(1);

    await reloaded.finish(reloaded.settingsVisit.onStage(null));
    expect([reloaded.real.x, reloaded.real.y]).toEqual([1300, 80]);
  });

  it("after a reload on the stage, docks again with an angry Mood", async () => {
    const storage = fakeStorage();
    await docked({ storage });
    const reloaded = harness({ at: { x: 100, y: 80 }, storage, mood: "angry" });

    await reloaded.settingsVisit.onStage(stageSpot);

    expect(reloaded.onAngryStay).not.toHaveBeenCalled();
    expect(reloaded.locomotion.widen).not.toHaveBeenCalled();
    expect(reloaded.playMotion).not.toHaveBeenCalled();
    expect(reloaded.dock.attach).toHaveBeenCalledOnce();
    expect(reloaded.settingsVisit.placeOf()).toBe("settings_stage");
  });

  it("after a reload, still stays when a drag or agent command kept her at the open", async () => {
    const storage = fakeStorage();
    const h = harness({ storage });
    h.setBusy(true);
    await h.settingsVisit.onStage(stageSpot);
    const reloaded = harness({ storage });
    reloaded.setReduced(true);

    await reloaded.settingsVisit.onStage(stageSpot);

    expect(reloaded.locomotion.hold).not.toHaveBeenCalled();
  });

  it("pins an edge clip at her window's right edge, easing it in over the carry after the hold", async () => {
    // A neutral pick at 0.5 is plain's third clip, peek_in.
    const h = harness({ roll: 0.5 });
    const done = h.settingsVisit.onStage(stageSpot);
    await vi.waitFor(() => expect(h.ticks.size).toBe(1));

    expect(h.setPeekTarget).not.toHaveBeenCalled();
    h.tick(200);
    await vi.waitFor(() => expect(h.setPeekTarget).toHaveBeenCalledOnce());
    await h.finish(done);

    // Her 400-px window's edge plus 0.06 × her 500 px.
    expect(h.setPeekTarget).toHaveBeenCalledWith({
      targetXpx: 430,
      easeMs: 900,
      holdsPosture: false,
    });
    expect(h.playMotion).toHaveBeenLastCalledWith({ id: "peek_in" });
  });

  it.each([
    // Her feet 420 pt down a 300 × 450 window, and 840 down a 600 × 900 one: 560 down the stage spot.
    [300, 450, 420, 375],
    [600, 900, 840, 750],
  ])("docks an edge clip from a %d × %d window on the stage spot at its size, feet on its bottom edge, pinned past its right edge", async (width, height, feet, charHpx) => {
    const h = await docked({ roll: 0.5, size: { width, height }, feet, charHpx }, wideStageSpot);

    expect(h.real).toEqual({ x: 284, y: 198, width: 400, height: 600 });
    // The stage spot's 400-px edge plus 0.06 × her 500 px at the stage spot's height.
    expect(h.setPeekTarget).toHaveBeenLastCalledWith(expect.objectContaining({ targetXpx: 430 }));
  });

  it.each([
    ["a drag", false, (h: ReturnType<typeof harness>) => h.abort("drag"), ["taken"]],
    [
      "a close",
      true,
      (h: ReturnType<typeof harness>) => h.settingsVisit.onStage(null),
      ["vanish", "frame 1300,80,400,600", "appear", "taken"],
    ],
  ])("when %s takes her during a stage spot write, lets the write land first and writes no frame after it", async (_, reduced, take, after) => {
    const h = await docked();
    h.setReduced(reduced);
    const write = deferred<void>();
    // The write lands, and is recorded, only when the shell settles it.
    h.frameWindow.setFrame.mockImplementationOnce(async (rect) => {
      await write.promise;
      h.events.push(`frame ${rect.x},${rect.y},${rect.width},${rect.height}`);
      Object.assign(h.real, rect);
    });
    h.events.length = 0;
    void h.settingsVisit.onStage({ ...stageSpot, width: 600, height: 900 });
    await vi.waitFor(() => expect(h.frameWindow.setFrame).toHaveBeenCalled());

    const taken = Promise.resolve(take(h)).then(() => {
      h.events.push("taken");
    });
    await flush();
    write.resolve();
    await h.finish(taken);

    expect(h.events).toEqual(["frame 100,80,600,900", ...after]);
  });

  it("re-aims the held pin past the right edge of a stage spot that grows", async () => {
    const h = await docked({ roll: 0.5 });

    await h.settingsVisit.onStage({ ...stageSpot, width: 600, height: 900 });

    // The 600-px edge plus 0.06 × her 750 px at the stage spot's 900 pt height.
    expect(h.setPeekTarget).toHaveBeenLastCalledWith({ targetXpx: 645, holdsPosture: false });
    expect(h.real).toEqual({ x: 100, y: 80, width: 600, height: 900 });
  });

  it.each([
    ["a vanish", { x: 1500, y: 80 }, false, 'land {"x":200,"y":600}'],
    ["a fade", { x: 1300, y: 80 }, true, "appear"],
  ])("snaps an edge clip's pin while she is hidden in %s", async (_, at, reduced, shown) => {
    const h = harness({ at, roll: 0.5 });
    h.setReduced(reduced);

    await h.finish(h.settingsVisit.onStage(stageSpot));

    expect(h.events).toEqual(["vanish", "pin 430", "frame 100,80,400,600", shown]);
    expect(h.setPeekTarget).toHaveBeenCalledWith({ targetXpx: 430, holdsPosture: false });
  });

  it.each([
    ["finishes", "idle", false, { easeMs: 600 }],
    ["finishes under reduced motion", "idle", true, undefined],
  ])("eases the pin back without an idle when the edge clip %s", async (_, next, reduced, release) => {
    const h = await docked({ roll: 0.5 });
    h.setReduced(reduced);
    h.playMotion.mockClear();

    h.tick(10);
    expect(h.setPeekTarget).toHaveBeenCalledOnce();
    h.setCurrent(next);
    h.tick(10);

    expect(h.setPeekTarget).toHaveBeenLastCalledWith(null, release);
    expect(h.playMotion).not.toHaveBeenCalled();
    expect(h.ticks.size).toBe(0);
  });

  it("idles her when the controller returns to a replaced state edge clip that has no play_ms", async () => {
    const h = await docked({ roll: 0.9, edgeEntries: { peek: { inset: 0.12 } } });
    h.playMotion.mockClear();

    h.setCurrent("happy");
    h.tick(10);
    h.setCurrent("peek");
    h.tick(10);

    expect(h.playMotion.mock.calls).toEqual([[null]]);
  });

  it("hands an unpinned peek over to idle at its play_ms", async () => {
    const h = await docked({ roll: 0.9, pinAccepted: false });
    h.playMotion.mockClear();

    h.setMotionTime(11.5);
    h.tick(10);

    expect(h.playMotion.mock.calls).toEqual([[null]]);
    expect(h.setPeekTarget).not.toHaveBeenCalledWith(null, expect.anything());
  });

  it("hands peek over to idle at its play_ms and eases the pin back", async () => {
    // A neutral pick at 0.9 is plain's last clip, peek, pinned 0.12 × 500 px past the edge.
    const h = await docked({ roll: 0.9 });
    expect(h.setPeekTarget).toHaveBeenCalledWith(expect.objectContaining({ targetXpx: 460 }));
    h.playMotion.mockClear();

    h.setMotionTime(11.49);
    h.tick(10);
    expect(h.playMotion).not.toHaveBeenCalled();
    h.setMotionTime(11.5);
    h.tick(10);

    expect(h.playMotion.mock.calls).toEqual([[null]]);
    expect(h.setPeekTarget).toHaveBeenLastCalledWith(null, { easeMs: 600 });
  });

  it("idles her when the motion that replaced a stage peek ends and the controller returns to peek", async () => {
    const h = await docked({ roll: 0.9 });
    h.playMotion.mockClear();

    h.setCurrent("happy");
    h.tick(10);
    expect(h.setPeekTarget).toHaveBeenLastCalledWith(null, { easeMs: 600 });
    expect(h.playMotion).not.toHaveBeenCalled();
    h.setCurrent("peek");
    h.tick(10);

    expect(h.playMotion.mock.calls).toEqual([[null]]);
    h.tick(600);
    expect(h.ticks.size).toBe(0);
  });

  it.each([
    ["an agent move", "agent", [[{ id: "drag" }], [null]]],
    ["a user drag", "drag", [[{ id: "drag" }]]],
  ] as const)("when %s takes her mid-carry, idles her only from the Settings visit's own pickup", async (_, by, calls) => {
    const h = harness();
    const done = h.settingsVisit.onStage(stageSpot);
    await h.pickUp();

    await h.abort(by);
    await done;

    expect(h.playMotion.mock.calls).toEqual(calls);
  });

  it("does not idle her when a start fails after a user drag already took her", async () => {
    const h = harness();
    const done = h.settingsVisit.onStage(stageSpot);
    await vi.waitFor(() => expect(h.ticks.size).toBe(1));
    h.travels[0]!.end.mockRejectedValueOnce(new Error("frame gone"));

    await h.abort("drag");

    await expect(done).rejects.toThrow("frame gone");
    expect(h.playMotion.mock.calls).toEqual([[{ id: "drag" }]]);
  });

  it("keeps her staying when a start fails after a user drag took her over", async () => {
    const storage = fakeStorage();
    const h = harness({ storage });
    const done = h.settingsVisit.onStage(stageSpot);
    await vi.waitFor(() => expect(h.ticks.size).toBe(1));
    h.travels[0]!.end.mockRejectedValueOnce(new Error("frame gone"));

    await h.abort("drag");
    await expect(done).rejects.toThrow("frame gone");

    expect(storage.getItem("yui.settings-visit.settings")).toBe('{"stays":true}');
    const again = h.settingsVisit.onStage({ ...stageSpot, y: 130 });
    await flush();
    expect(h.travels).toHaveLength(1);
    expect(h.ticks.size).toBe(0);
    await again;
  });

  it("does not idle a motion that replaced her pickup when an agent move takes her", async () => {
    const h = harness();
    const done = h.settingsVisit.onStage(stageSpot);
    await vi.waitFor(() => expect(h.ticks.size).toBe(1));
    h.setCurrent("happy");

    await h.abort("agent");
    await done;

    expect(h.playMotion.mock.calls).toEqual([[{ id: "drag" }]]);
  });

  it.each([
    ["a start", false],
    ["a trip home", true],
  ])("returns her to idle when %s fails after her pickup", async (_, home) => {
    const h = harness({ at: { x: 1500, y: 80 } });
    if (home) {
      await h.finish(h.settingsVisit.onStage(stageSpot));
      h.playMotion.mockClear();
    }
    h.frameWindow.setFrame.mockRejectedValueOnce(new Error("window gone"));

    await expect(h.finish(h.settingsVisit.onStage(home ? null : stageSpot))).rejects.toThrow(
      "window gone",
    );

    expect(h.playMotion.mock.calls).toEqual([[{ id: "drag" }], [null]]);
    expect(h.setStageFraming).toHaveBeenLastCalledWith(0);
  });

  it.each([
    ["no probe gives her height", { charHpx: null }],
    ["the renderer refuses the pin", { pinAccepted: false }],
  ])("plays an edge clip unpinned when %s", async (_, opts) => {
    const h = await docked(
      { roll: 0.5, size: { width: 827, height: 1022 }, ...opts },
      wideStageSpot,
    );
    h.setCurrent("idle");
    h.tick(10);

    expect(h.playMotion).toHaveBeenLastCalledWith({ id: "peek_in" });
    expect(h.setPeekTarget).not.toHaveBeenCalledWith(null, expect.anything());
    // Unpinned, her window stays on the stage spot.
    expect([h.real.x, h.real.y]).toEqual([284, 158]);
  });

  it("snaps the pin when a drag or an agent move takes her mid-carry", async () => {
    const h = harness({ roll: 0.5 });
    const done = h.settingsVisit.onStage(stageSpot);
    await h.pickUp();
    await vi.waitFor(() => expect(h.setPeekTarget).toHaveBeenCalledOnce());

    await h.abort();
    await done;

    expect(h.setPeekTarget).toHaveBeenLastCalledWith(null);
  });

  it("snaps the pin when a start fails after arming it", async () => {
    const h = harness({ at: { x: 1500, y: 80 }, roll: 0.5 });
    h.frameWindow.setFrame.mockRejectedValueOnce(new Error("window gone"));

    await expect(h.finish(h.settingsVisit.onStage(stageSpot))).rejects.toThrow("window gone");

    expect(h.setPeekTarget).toHaveBeenLastCalledWith(null);
  });

  it("snaps the pin and plays no clip when the window closes during a stage peek", async () => {
    const h = await docked({ roll: 0.5 });
    h.playMotion.mockClear();

    await h.finish(h.settingsVisit.onStage(null));

    expect(h.setPeekTarget).toHaveBeenLastCalledWith(null);
    expect(h.playMotion.mock.calls).toEqual([[{ id: "drag" }], [null]]);
  });

  it.each([
    // ease(0.1), ease(0.5), ease(0.9) and the end of the 900 ms carry.
    [
      190,
      284,
      [
        [191, 285],
        [295, 442],
        [399, 599],
        [400, 600],
      ],
    ],
    [
      827,
      1022,
      [
        [825, 1020],
        [614, 811],
        [402, 602],
        [400, 600],
      ],
    ],
  ])("eases a %d × %d window to the stage spot's 400 × 600 along the carry, feet on the eased path", async (width, height, sizes) => {
    const h = harness({ size: { width, height } });
    const done = h.settingsVisit.onStage(stageSpot);
    await h.pickUp();
    await vi.waitFor(() => expect(h.ticks.size).toBe(1));

    for (const ms of [90, 360, 360, 90]) h.tick(ms);
    await done;

    expect(h.sized).toEqual(sizes);
    expect(h.walked).toEqual([
      [1295, 80],
      [700, 80],
      [105, 80],
      [100, 80],
    ]);
    expect(h.real).toEqual({ x: 100, y: 80, width: 400, height: 600 });
  });

  it("arrives on the stage spot at the stage spot's own fit, her feet on its bottom edge, with no write after the carry", async () => {
    // The 2:3 stage spot is narrower than the 0.75 at which her width binds her own fit.
    const h = harness({ at: { x: 1290, y: 80 }, size: { width: 827, height: 1022 }, bound: 0.75 });
    const done = h.settingsVisit.onStage(stageSpot);
    await h.pickUp();
    await vi.waitFor(() => expect(h.ticks.size).toBe(1));

    for (const ms of [90, 360, 360, 90]) h.tick(ms);
    await done;

    // The stage fits her by her height alone, so her feet stand on the stage spot's bottom edge.
    expect(h.walked.at(-1)).toEqual([100, 80]);
    expect(h.frameWindow.setFrame).not.toHaveBeenCalled();
  });

  it("lands her only once her page has refit to the stage spot's size after a vanish", async () => {
    const h = harness({ at: { x: 1500, y: 80 }, size: { width: 300, height: 450 } });
    const refit = deferred<void>();
    h.refitTo.mockImplementationOnce(async (width, height) => {
      await refit.promise;
      h.events.push(`refit ${width}x${height}`);
    });
    const done = h.settingsVisit.onStage(stageSpot);
    await h.pickUp();
    await vi.waitFor(() => expect(h.events).toContain("frame 100,80,400,600"));

    await flush();
    expect(h.events).toEqual(["vanish", "frame 100,80,400,600"]);
    refit.resolve();
    await done;

    expect(h.events).toEqual([
      "vanish",
      "frame 100,80,400,600",
      "refit 400x600",
      'land {"x":200,"y":600}',
    ]);
  });

  it("under reduced motion takes the stage spot's size at once while she is faded out", async () => {
    const h = harness({ size: { width: 300, height: 450 } });
    h.setReduced(true);

    await h.settingsVisit.onStage(stageSpot);

    expect(h.events).toEqual(["vanish", "frame 100,80,400,600", "appear"]);
  });

  it("re-places her with one frame write per live stage spot change, feet on the stage spot's bottom edge", async () => {
    const h = await docked({ feet: 560 });
    h.frameWindow.setFrame.mockClear();

    await h.settingsVisit.onStage({ ...stageSpot, width: 600, height: 900 });
    await h.settingsVisit.onStage({ ...stageSpot, width: 373, height: 560 });

    // Her feet 560 pt down her 600-pt window stand 840 down a 900-pt stage spot and 523 down a 560-pt one.
    expect(h.frameWindow.setFrame.mock.calls).toEqual([
      [{ x: 100, y: 140, width: 600, height: 900 }],
      [{ x: 100, y: 117, width: 373, height: 560 }],
    ]);
  });

  it("carries her home to her desktop size at her spot", async () => {
    const h = await docked({ size: { width: 300, height: 450 } });
    expect(h.real).toEqual({ x: 100, y: 80, width: 400, height: 600 });

    await h.finish(h.settingsVisit.goHome());

    expect(h.real).toEqual({ x: 1300, y: 80, width: 300, height: 450 });
  });

  it("after a reload on the stage, still carries her home to her desktop size", async () => {
    const storage = fakeStorage();
    await docked({ storage, size: { width: 300, height: 450 } });
    const reloaded = harness({ at: { x: 100, y: 80 }, storage });

    await reloaded.settingsVisit.onStage(stageSpot);
    await reloaded.finish(reloaded.settingsVisit.onStage(null));

    expect(reloaded.real).toEqual({ x: 1300, y: 80, width: 300, height: 450 });
  });

  it("gives her desktop size back once when a mover takes her off the stage, bottom-centre where she is", async () => {
    const h = await docked({ size: { width: 300, height: 450 } });
    await h.abort("drag");
    // Where the mover has her window when it hands it back.
    Object.assign(h.real, { x: 700, y: 200 });
    h.events.length = 0;

    await h.settingsVisit.restoreSize();
    await h.settingsVisit.restoreSize();

    expect(h.events).toEqual(["frame 750,350,300,450"]);
  });

  it("eases her stage framing in with the carry onto the stage and out with the carry home", async () => {
    const h = harness();
    const carry = async (step: Promise<void>) => {
      await h.pickUp();
      await vi.waitFor(() => expect(h.ticks.size).toBe(1));
      for (const ms of [90, 360, 360, 90]) h.tick(ms);
      await step;
    };
    const framings = () => h.setStageFraming.mock.calls.map(([k]) => Number(k.toFixed(3)));

    await carry(h.settingsVisit.onStage(stageSpot));
    expect(framings()).toEqual([0.004, 0.5, 0.996, 1]);
    h.setStageFraming.mockClear();
    await carry(h.settingsVisit.onStage(null));

    expect(framings()).toEqual([0.996, 0.5, 0.004, 0]);
  });

  it("at a 0.5 zoom docks her feet on the stage spot's edge at the stage framing, along the eased feet path", async () => {
    // Feet 560 pt down her window at the height-only fit: 430 down at her own half-size fit.
    const h = harness({ at: { x: 1290, y: 80 }, zoom: 0.5, feet: 560 });
    const done = h.settingsVisit.onStage(stageSpot);
    await h.pickUp();
    await vi.waitFor(() => expect(h.ticks.size).toBe(1));

    for (const ms of [90, 360, 360, 90]) h.tick(ms);
    await done;

    // Her feet ease from 510 to 680 pt; the frame's y follows her fit at each frame's framing.
    expect(h.walked).toEqual([
      [1285, 80],
      [690, 122],
      [104, 120],
      [100, 120],
    ]);
  });

  it("sets the stage framing while she is hidden in a vanish, before her page refits", async () => {
    const h = harness({ at: { x: 1500, y: 80 } });

    await h.finish(h.settingsVisit.onStage(stageSpot));

    expect(h.setStageFraming).toHaveBeenCalledExactlyOnceWith(1);
    const at = h.setStageFraming.mock.invocationCallOrder[0]!;
    expect(h.vanish.mock.invocationCallOrder[0]).toBeLessThan(at);
    expect(at).toBeLessThan(h.refitTo.mock.invocationCallOrder[0]!);
  });

  it.each([
    ["her own size back", { width: 300, height: 450 }],
    ["her size already", { width: 400, height: 600 }],
  ])("gives her own framing back when a mover takes her off the stage at %s", async (_, size) => {
    const h = await docked({ size });
    await h.abort("drag");

    await h.settingsVisit.restoreSize();

    expect(h.setStageFraming).toHaveBeenLastCalledWith(0);
  });

  it("gives her own framing back only once her desktop size has landed", async () => {
    const h = await docked({ size: { width: 300, height: 450 } });
    await h.abort("drag");
    const write = deferred<void>();
    h.frameWindow.setFrame.mockImplementationOnce(async () => write.promise);

    const restored = h.settingsVisit.restoreSize();
    await vi.waitFor(() => expect(h.frameWindow.setFrame).toHaveBeenCalled());
    await flush();
    expect(h.setStageFraming).toHaveBeenLastCalledWith(1);
    write.resolve();
    await restored;

    expect(h.setStageFraming).toHaveBeenLastCalledWith(0);
    expect(h.setStageFraming.mock.invocationCallOrder.at(-1)).toBeLessThan(
      h.refitTo.mock.invocationCallOrder.at(-1)!,
    );
  });

  it("gives her own framing back when her window cannot be read as a mover takes her off the stage", async () => {
    const h = await docked({ size: { width: 300, height: 450 } });
    await h.abort("drag");
    h.frameWindow.frame = async () => {
      throw new Error("window gone");
    };

    await h.settingsVisit.restoreSize();

    expect(h.setStageFraming).toHaveBeenLastCalledWith(0);
  });

  it("eases her framing from where it was when a new carry takes over a carry home", async () => {
    const h = await docked();
    void h.settingsVisit.onStage(null);
    await h.pickUp();
    await vi.waitFor(() => expect(h.ticks.size).toBe(1));
    // Halfway home: the framing is at 0.5.
    h.tick(90);
    h.tick(360);
    await flush();

    const back = h.settingsVisit.onStage(stageSpot);
    await h.pickUp();
    await vi.waitFor(() => expect(h.ticks.size).toBe(1));
    h.tick(75);

    // 0.4% of the 750 ms carry back from 0.5 toward 1.
    expect(h.setStageFraming.mock.lastCall?.[0]).toBeCloseTo(0.502, 3);
    await h.finish(back);
  });

  it("after a reload, stays where she was dropped when a drag had taken her", async () => {
    const storage = fakeStorage();
    const h = await docked({ storage });
    await h.abort();
    const reloaded = harness({ at: { x: 100, y: 80 }, storage });

    await reloaded.settingsVisit.onStage(stageSpot);

    expect(reloaded.locomotion.hold).not.toHaveBeenCalled();
    expect(reloaded.dock.attach).not.toHaveBeenCalled();
  });
});
