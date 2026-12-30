import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../config/load";
import { avatarFixture } from "../../config/load-test-helpers";
import type { WindowRect } from "../../contract";
import { createFootprintReader } from "../../io/window/geometry/footprint";
import { initDrag } from "../../io/window/pet/gesture/window-drag";
import type { MotionClaim, Renderer } from "../../renderer";

// Tauri is the only boundary faked here: the pet window, the event channels, the IPC
// commands and the DPI values. Every YUI collaborator runs for real — the window sources,
// the travel frame, the sitter and the five loops.
const tauri = vi.hoisted(() => ({
  window: null as unknown,
  monitors: [] as unknown[],
  listeners: new Map<string, Set<(e: { payload: unknown }) => void>>(),
  invoke: (_cmd: string, _args?: unknown) => Promise.resolve<unknown>(undefined),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, args?: unknown) => tauri.invoke(cmd, args),
}));
vi.mock("@tauri-apps/api/dpi", () => ({
  LogicalPosition: class {
    readonly x: number;
    readonly y: number;
    constructor(x: number, y: number) {
      this.x = x;
      this.y = y;
    }
  },
  LogicalSize: class {
    readonly width: number;
    readonly height: number;
    constructor(width: number, height: number) {
      this.width = width;
      this.height = height;
    }
  },
  PhysicalPosition: class {
    readonly x: number;
    readonly y: number;
    constructor(x: number, y: number) {
      this.x = x;
      this.y = y;
    }
  },
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (event: string, handler: (e: { payload: unknown }) => void) => {
    const handlers = tauri.listeners.get(event) ?? new Set();
    handlers.add(handler);
    tauri.listeners.set(event, handlers);
    return Promise.resolve(() => handlers.delete(handler));
  },
}));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "pet" }),
}));
vi.mock("@tauri-apps/api/window", () => ({
  availableMonitors: async () => tauri.monitors,
  getCurrentWindow: () => tauri.window,
}));

import {
  createSitLossFall,
  descendConfigFor,
  fallConfigFor,
  wireLocomotion,
} from "./wire-locomotion";

const MONITOR = {
  position: { x: 0, y: 0 },
  size: { width: 1920, height: 1080 },
  workArea: { position: { x: 0, y: 0 }, size: { width: 1920, height: 1080 } },
  scaleFactor: 1,
};

const config = {
  avatar: avatarFixture(),
  motions: {
    idle: { kind: "ambient" },
    walk: { kind: "ambient" },
  },
} as unknown as AppConfig;

/** Locomotion timers pinned so one loop fires while the others stay quiet. */
function quietConfig(
  over: { walkIntervalMs?: number; climbIntervalMs?: number; perchDwellMs?: number } = {},
): AppConfig {
  const walkMs = over.walkIntervalMs ?? 10_000_000;
  return {
    ...config,
    avatar: {
      ...config.avatar,
      walk: { ...config.avatar.walk, interval_min_ms: walkMs, interval_max_ms: walkMs },
      climb: {
        ...config.avatar.climb,
        interval_min_ms: over.climbIntervalMs ?? 90_000,
        interval_max_ms: over.climbIntervalMs ?? 90_000,
      },
      perch_walk: {
        ...config.avatar.perch_walk,
        ...(over.perchDwellMs === undefined
          ? {}
          : { dwell_min_ms: over.perchDwellMs, dwell_max_ms: over.perchDwellMs }),
      },
      fall: { ...config.avatar.fall, step_off_probability: 0 },
      jump: { ...config.avatar.jump, probability: 0 },
    },
  };
}

/** A window top wide enough to land on and then stroll along. */
const PERCH_HOST: WindowRect = {
  x: 800,
  y: 950,
  width: 400,
  height: 200,
  name: "Editor",
  ownerName: "Editor",
  pid: 7,
  windowNumber: 7,
  ownLabel: null,
};

/** A window wall the floor climber can approach from her feet at x 1000. */
const CLIMB_WALL: WindowRect = {
  x: 800,
  y: 600,
  width: 300,
  height: 500,
  name: "Chat",
  ownerName: "Chat",
  pid: 9,
  windowNumber: 9,
  ownLabel: null,
};

const noopLog = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

type PerchProbe = { seatPx: { x: number; y: number }; charHpx: number };

function createRenderer(probe: PerchProbe | null = null) {
  const ticks: Array<(ctx: { dt: number; elapsed: number }) => void> = [];
  const motions: Array<{ id: string; fade_ms?: number } | null> = [];
  const viewWindows: Array<{ x: number; y: number; width: number; height: number } | null> = [];
  let current: { id: string; vrma_path: string; kind: "ambient" | "reactive" } = {
    id: "idle",
    vrma_path: "",
    kind: "ambient",
  };
  let claim: MotionClaim | null = null;
  const armchairCuts: string[] = [];

  return {
    armchairCuts,
    cutArmchair() {
      armchairCuts.push("cut");
    },
    ticks,
    motions,
    viewWindows,
    onTick(cb: (ctx: { dt: number; elapsed: number }) => void) {
      ticks.push(cb);
      return () => {
        const index = ticks.indexOf(cb);
        if (index >= 0) ticks.splice(index, 1);
      };
    },
    playMotion(motion: { id: string; fade_ms?: number } | null): MotionClaim | null {
      motions.push(motion);
      // A hand-back lands on the ambient idle clip the renderer holds by default.
      if (motion === null) {
        current = { id: "idle", vrma_path: "", kind: "ambient" };
        claim = null;
        return null;
      }
      current = { id: motion.id, vrma_path: "", kind: "reactive" };
      const own: MotionClaim = {
        id: motion.id,
        isActive: () => claim === own,
        release: () => {
          if (claim !== own) return false;
          motions.push(null);
          current = { id: "idle", vrma_path: "", kind: "ambient" };
          claim = null;
          return true;
        },
      };
      claim = own;
      return own;
    },
    getCurrentMotion: () => current,
    getCharacterAnchor: () => ({ x: 200, y: 500 }),
    getPxPerMetre: () => 100,
    getHandAnchors: () => null,
    isPerched: () => false,
    setPerchTarget: () => {},
    setBodyYaw: () => {},
    getMotionDuration: () => 1,
    getPerchProbe: () => probe,
    getCharacterWidthPx: () => 100,
    setViewWindow(view: { x: number; y: number; width: number; height: number } | null) {
      viewWindows.push(view);
    },
    async resizeWith(
      framing: Parameters<Renderer["resizeWith"]>[0],
      resizeWindow: () => Promise<void>,
    ) {
      viewWindows.push(framing.viewWindow);
      await resizeWindow();
    },
  };
}

describe("wireLocomotion", () => {
  let current: { dispose(): void } | null = null;

  beforeEach(() => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    vi.stubGlobal("navigator", { platform: "Linux" });
  });

  afterEach(() => {
    vi.useRealTimers();
    current?.dispose();
    current = null;
    vi.unstubAllGlobals();
    tauri.listeners.clear();
    tauri.window = null;
    tauri.monitors = [];
  });

  const setup = async (
    opts: {
      position?: { x: number; y: number };
      windows?: WindowRect[];
      probe?: PerchProbe;
      config?: AppConfig;
      isFree?: () => boolean;
      skipInitialPlace?: boolean;
      fallEnabled?: boolean;
      /** Holds back every read of where she is until it settles. */
      footprintGate?: Promise<void>;
    } = {},
  ) => {
    const position = { ...(opts.position ?? { x: 800, y: 580 }) };
    const windows = opts.windows ?? [];
    const size = { width: 400, height: 600 };
    const pushes: Array<{ event_name: string }> = [];
    const commands: string[] = [];
    const responses: unknown[] = [];
    const frameWrites: Array<Record<string, number>> = [];
    const moves: Array<{ x: number; y: number }> = [];
    const sizes: Array<{ width: number; height: number }> = [];
    const resizeSaves: Array<{ x: number; y: number; width: number; height: number }> = [];
    const dragReleases: number[] = [];
    const strollEnds: boolean[] = [];
    const hitTestMoves: boolean[] = [];
    const teardowns: Array<() => void> = [];
    const moved = new Set<() => void>();
    const resized = new Set<() => void>();
    const renderer = createRenderer(opts.probe ?? { seatPx: { x: 200, y: 300 }, charHpx: 400 });

    let frameHold: Promise<void> | null = null;
    let onFrameWrite: (() => void) | null = null;
    let onResponse: (() => void) | null = null;

    tauri.monitors = [MONITOR];
    tauri.window = {
      async outerPosition() {
        return { ...position };
      },
      async outerSize() {
        return { ...size };
      },
      // The pet window draws edge to edge: its content area is its frame.
      async innerPosition() {
        return { ...position };
      },
      async innerSize() {
        return { ...size };
      },
      async scaleFactor() {
        return 1;
      },
      async setPosition(pos: { x: number; y: number }) {
        moves.push({ x: pos.x, y: pos.y });
      },
      async setSize(next: { width: number; height: number }) {
        sizes.push({ width: next.width, height: next.height });
      },
      async onMoved(cb: () => void) {
        moved.add(cb);
        return () => moved.delete(cb);
      },
      async onResized(cb: () => void) {
        resized.add(cb);
        return () => resized.delete(cb);
      },
    };
    tauri.invoke = async (cmd, args) => {
      commands.push(cmd);
      if (cmd === "set_frame_logical") {
        if (frameHold) await frameHold;
        frameWrites.push(args as Record<string, number>);
        onFrameWrite?.();
        return;
      }
      if (cmd === "avatar_rpc_response") {
        responses.push(args);
        onResponse?.();
        return;
      }
      if (cmd === "list_windows") return windows;
      if (cmd === "window_bounds") return null;
      return undefined;
    };

    const wheelTarget = new EventTarget();
    vi.stubGlobal("window", wheelTarget);

    const climbSubscribers = new Set<(state: { enabled: boolean }) => void>();
    const locomotion = wireLocomotion({
      bus: { push: (event: { event_name: string }) => pushes.push(event) } as never,
      renderer: renderer as unknown as Renderer,
      footprint: createFootprintReader({
        renderer: renderer as unknown as Renderer,
        contentOrigin: async () => {
          await opts.footprintGate;
          return { ...position };
        },
      }),
      getConfig: () => opts.config ?? config,
      dispatcher: {
        getPosture: () => "standing",
        noteAvatarMoved: () => {},
        isPipelineBusy: () => false,
        subscribeBusy: () => () => {},
        inFlight: () => null,
      } as never,
      hitTest: { setMoving: (moving: boolean) => hitTestMoves.push(moving) },
      peekActive: () => false,
      fallSettings: { get: () => ({ enabled: opts.fallEnabled ?? true }) } as never,
      skipInitialPlace: opts.skipInitialPlace,
      climbSettings: {
        get: () => ({ enabled: true }),
        subscribe: (cb: (state: { enabled: boolean }) => void) => {
          climbSubscribers.add(cb);
          return () => climbSubscribers.delete(cb);
        },
      } as never,
      isFree: opts.isFree ?? (() => true),
      agentNotifySettings: { get: () => ({ enabled: false, port: 8770 }) } as never,
      state: { read: async () => ({}) as never },
      onStrollEnd: (bodyReleased: boolean) => strollEnds.push(bodyReleased),
      windowGeometry: {
        onResizeApplied: (bounds: { x: number; y: number; width: number; height: number }) =>
          resizeSaves.push(bounds),
        onDragReleased: async () => {
          dragReleases.push(1);
        },
      },
      register: (teardown: () => void) => teardowns.push(teardown),
      log: noopLog,
    });

    await vi.waitFor(() => {
      expect(tauri.listeners.get("window_drop_release")?.size).toBe(1);
      expect(tauri.listeners.get("avatar-rpc")?.size).toBe(1);
      expect(renderer.ticks).toHaveLength(4);
    });

    const deliver = (channel: string, payload: unknown) => {
      for (const handler of tauri.listeners.get(channel) ?? []) handler({ payload });
    };

    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      for (const teardown of teardowns) teardown();
    };
    current = { dispose };

    return {
      locomotion,
      renderer,
      dispose,
      motions: renderer.motions,
      viewWindows: renderer.viewWindows,
      pushes,
      responses,
      frameWrites,
      moves,
      sizes,
      resizeSaves,
      dragReleases,
      strollEnds,
      hitTestMoves,
      tick(elapsed: number, dt = 0.016) {
        for (const cb of [...renderer.ticks]) cb({ dt, elapsed });
      },
      emitClimb(enabled: boolean) {
        for (const cb of climbSubscribers) cb({ enabled });
      },
      wheel(deltaY = -100) {
        const event = new Event("wheel") as Event & { ctrlKey: boolean; deltaY: number };
        event.ctrlKey = true;
        event.deltaY = deltaY;
        wheelTarget.dispatchEvent(event);
      },
      fireMoved() {
        for (const cb of moved) cb();
      },
      deliverRpc(request: { id: string; method: string; params?: unknown }) {
        deliver("avatar-rpc", request);
      },
      async armDrag() {
        const surface = new EventTarget();
        await initDrag(surface);
        const down = Object.assign(new Event("pointerdown"), {
          buttons: 1,
          pointerId: 1,
          clientX: 0,
          clientY: 0,
        });
        surface.dispatchEvent(down);
        const move = Object.assign(new Event("pointermove"), {
          pointerId: 1,
          clientX: 40,
          clientY: 0,
        });
        surface.dispatchEvent(move);
        await vi.waitFor(() => expect(commands).toContain("drag_window"));
      },
      deliverDrop() {
        deliver("window_drop_release", "yui");
      },
      holdFrameWrites() {
        let release!: () => void;
        frameHold = new Promise<void>((resolve) => {
          release = () => {
            frameHold = null;
            resolve();
          };
        });
        return release;
      },
      onFrameWrite(cb: () => void) {
        onFrameWrite = cb;
      },
      onResponse(cb: () => void) {
        onResponse = cb;
      },
      holdResizeWrites() {
        let release!: () => void;
        frameHold = new Promise<void>((resolve) => {
          release = () => {
            frameHold = null;
            resolve();
          };
        });
        return release;
      },
    };
  };

  type Harness = Awaited<ReturnType<typeof setup>>;
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
  const perchWalkStarts = (s: Harness): number =>
    s.pushes.filter((e) => e.event_name === "avatar.walk_start").length;
  const climbStarts = (s: Harness): number =>
    s.pushes.filter((e) => e.event_name === "avatar.climb_start").length;
  const pumpTicks = async (s: Harness, from: number, seconds: number): Promise<number> => {
    let t = from;
    for (let i = 0; i < Math.round(seconds * 10); i += 1) {
      t = Number((t + 0.1).toFixed(3));
      s.tick(t, 0.1);
      await settle();
    }
    return t;
  };
  const armPerch = async (s: Harness): Promise<number> => {
    await s.locomotion.drop({ landOnSeam: true });
    let t = 0;
    for (let i = 0; i < 40 && s.locomotion.armedSit() === null; i += 1) {
      t = Number((t + 0.25).toFixed(3));
      s.tick(t, 0.25);
      await settle();
    }
    await vi.waitFor(() => expect(s.locomotion.armedSit()?.windowNumber).toBe(7));
    return t;
  };

  it("holds her still: a running stroll ends and no new one starts until released", async () => {
    const s = await setup();
    const walkStarts = () => s.pushes.filter((e) => e.event_name === "avatar.walk_start").length;

    s.tick(0);
    s.tick(200);
    await vi.waitFor(() => expect(walkStarts()).toBe(1));

    s.locomotion.hold("menu", true);
    expect(s.motions.at(-1)).toBeNull();
    expect(s.pushes.at(-1)?.event_name).toBe("avatar.walk_end");
    expect(s.strollEnds).toEqual([true]);

    s.tick(300);
    s.tick(400);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(walkStarts()).toBe(1);

    s.locomotion.hold("menu", false);
    s.tick(500);
    await vi.waitFor(() => expect(walkStarts()).toBe(2));
  });

  it.each([
    [
      "an agent move",
      (s: Harness) =>
        s.deliverRpc({ id: "stand-1", method: "command", params: { action: "stand" } }),
    ],
    ["release()", (s: Harness) => s.locomotion.release()],
  ])("takes her out of the armchair on %s", async (_, move) => {
    const s = await setup();

    move(s);

    await vi.waitFor(() => expect(s.renderer.armchairCuts).toEqual(["cut"]));
  });

  it("cancel() ends a running stroll", async () => {
    const s = await setup();
    s.tick(0);
    s.tick(200);
    await vi.waitFor(() => expect(s.motions.at(-1)).toEqual({ id: "walk" }));

    s.locomotion.cancel();

    expect(s.pushes.at(-1)?.event_name).toBe("avatar.walk_end");
    expect(s.strollEnds).toEqual([true]);
    expect(s.motions.at(-1)).toBeNull();
  });

  it("keeps her held while another holder still holds her, and tells listeners at each release", async () => {
    const s = await setup();
    let released = 0;
    s.locomotion.onHoldReleased(() => {
      released += 1;
    });
    s.locomotion.hold("settings-visit", true, { keepsGeometry: true });
    s.locomotion.hold("menu", true);

    s.locomotion.hold("menu", false);

    expect([s.locomotion.keepsGeometry(), released]).toEqual([true, 1]);

    s.locomotion.hold("settings-visit", false);

    expect([s.locomotion.keepsGeometry(), released]).toEqual([false, 2]);
  });

  it("widens to an end frame by parking the travel frame over it at its size", async () => {
    const s = await setup();

    await s.locomotion.widen({ x: 1000, y: 200, width: 400, height: 600 });

    expect(s.frameWrites).toEqual([{ x: 800, y: 200, width: 600, height: 980 }]);
    expect(s.viewWindows.at(-1)).toEqual({ x: 0, y: 380, width: 400, height: 600 });
    expect(s.locomotion.isTravelling()).toBe(true);
  });

  it("hands a fall that lands on a window to the percher, which arms the seat", async () => {
    const target: WindowRect = {
      x: 870,
      y: 950,
      width: 260,
      height: 200,
      name: "Editor",
      ownerName: "Editor",
      pid: 42,
      windowNumber: 7,
      ownLabel: null,
    };
    const s = await setup({
      position: { x: 800, y: 400 },
      windows: [target],
      probe: { seatPx: { x: 200, y: 300 }, charHpx: 400 },
    });

    await s.locomotion.drop({ landOnSeam: true });
    s.tick(0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (const elapsed of [0.25, 0.5, 0.75, 1]) {
      s.tick(elapsed, 0.25);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    await vi.waitFor(() =>
      expect(s.locomotion.armedSit()).toEqual({
        windowNumber: 7,
        origin: "commit",
        charHpx: 400,
      }),
    );
  });

  it("a perched stroll waits while she is not free, and starts once she is", async () => {
    let free = false;
    const s = await setup({
      position: { x: 800, y: 400 },
      windows: [PERCH_HOST],
      config: quietConfig({ perchDwellMs: 1000 }),
      isFree: () => free,
    });
    const armedAt = await armPerch(s);
    const startsBeforeDwell = perchWalkStarts(s);

    s.tick(armedAt + 1);
    await pumpTicks(s, armedAt + 1, 2);
    expect(perchWalkStarts(s)).toBe(startsBeforeDwell);

    free = true;
    await pumpTicks(s, armedAt + 3, 3);
    expect(perchWalkStarts(s)).toBe(startsBeforeDwell + 1);
  });

  it("a climb waits while she is not free, and starts once she is", async () => {
    let free = false;
    const s = await setup({
      windows: [CLIMB_WALL],
      config: quietConfig({ climbIntervalMs: 90_000 }),
      isFree: () => free,
    });

    s.tick(0);
    s.tick(91);
    await pumpTicks(s, 91, 1);
    expect(climbStarts(s)).toBe(0);

    free = true;
    s.tick(182);
    await vi.waitFor(() => expect(climbStarts(s)).toBe(1));
  });

  it("gives her window back once an agent move's holds let go and its travel unparked, before the move", async () => {
    const s = await setup();
    const order: string[] = [];
    s.locomotion.hold("settings-visit", true, {
      onAbort: async () => {
        order.push("let go");
      },
    });
    s.locomotion.onMoverTakesOver(async () => {
      order.push("given back");
    });
    await s.locomotion.widen({ x: 1000, y: 200, width: 400, height: 600 });

    const unpark = s.holdFrameWrites();
    s.onFrameWrite(() => order.push("unparked"));
    s.onResponse(() => order.push("move"));
    s.deliverRpc({ id: "stand-1", method: "command", params: { action: "stand" } });

    await vi.waitFor(() => expect(order).toEqual(["let go"]));
    unpark();

    await vi.waitFor(() => expect(order).toEqual(["let go", "unparked", "given back", "move"]));
  });

  it("gives her window back at a drag's drop", async () => {
    const s = await setup();
    let given = 0;
    s.locomotion.onMoverTakesOver(async () => {
      given += 1;
    });
    await s.armDrag();

    s.deliverDrop();

    await vi.waitFor(() => expect(given).toBe(1));
    await vi.waitFor(() => expect(s.dragReleases).toHaveLength(1));
  });

  it("hands a relocated window to the faller", async () => {
    const s = await setup({
      position: { x: 800, y: 400 },
      probe: { seatPx: { x: 200, y: 300 }, charHpx: 400 },
    });

    s.deliverRpc({
      id: "move-1",
      method: "command",
      params: { action: "move_to", spot: "center" },
    });

    await vi.waitFor(() => expect(s.motions.at(-1)).toEqual({ id: "falling" }));
    expect(s.hitTestMoves.at(-1)).toBe(true);
    await vi.waitFor(() => expect(s.responses).toHaveLength(1));
  });

  it("leaves her boot placement to the entrance when skipInitialPlace is set, while an explicit place still lands her", async () => {
    const s = await setup({
      skipInitialPlace: true,
      fallEnabled: false,
      position: { x: 800, y: 300 },
    });
    await s.locomotion.ready;
    await new Promise((resolve) => setTimeout(resolve, 0));

    // The Entrance owns the boot placement, so nothing has moved her yet.
    expect(s.moves).toEqual([]);

    await s.locomotion.drop({ place: true });

    // An explicit place still lands her with the fall switch off.
    expect(s.moves).toHaveLength(1);
  });

  /** Her boot placement, cut short by a hold while it reads where she is. */
  const cutBootPlacement = async () => {
    let read!: () => void;
    const s = await setup({
      position: { x: 800, y: 300 },
      footprintGate: new Promise((resolve) => {
        read = resolve;
      }),
    });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    s.locomotion.hold("step-aside", true);
    return {
      ...s,
      settle,
      async finishRead() {
        read();
        await settle();
      },
    };
  };

  it("places her once after a hold that cut her boot placement short lets go", async () => {
    const s = await cutBootPlacement();
    await s.finishRead();

    s.locomotion.hold("step-aside", false);
    await s.settle();
    expect(s.moves).toEqual([{ x: 800, y: 580 }]);

    s.locomotion.hold("menu", true);
    s.locomotion.hold("menu", false);
    await s.settle();
    expect(s.moves).toHaveLength(1);
  });

  it("places her after the last hold lets go when a second one took her meanwhile", async () => {
    const s = await cutBootPlacement();
    await s.finishRead();
    s.locomotion.hold("menu", true);

    s.locomotion.hold("step-aside", false);
    await s.settle();
    expect(s.moves).toEqual([]);

    s.locomotion.hold("menu", false);
    await s.settle();
    expect(s.moves).toEqual([{ x: 800, y: 580 }]);
  });

  it("places her when the hold lets go before the placement has read where she is", async () => {
    const s = await cutBootPlacement();
    s.locomotion.hold("step-aside", false);
    await s.finishRead();

    await s.settle();

    expect(s.moves).toEqual([{ x: 800, y: 580 }]);
  });

  it.each([
    "before",
    "after",
  ])("drops the owed boot placement when a mover takes her %s the cut placement has read where she is", async (order) => {
    const s = await cutBootPlacement();
    if (order === "after") await s.finishRead();
    s.locomotion.cancel();
    if (order === "before") await s.finishRead();

    s.locomotion.hold("step-aside", false);
    await s.settle();

    expect(s.moves).toEqual([]);
  });

  it("locks Ctrl+wheel while a travel parks her or a hold keeps her geometry", async () => {
    const s = await setup();

    s.wheel();
    await s.locomotion.abortTravel();
    expect(s.resizeSaves).toEqual([{ x: 788, y: 550, width: 424, height: 636 }]);

    s.locomotion.hold("settings-visit", true, { keepsGeometry: true });
    s.wheel();
    await s.locomotion.abortTravel();
    expect(s.resizeSaves).toHaveLength(1);

    s.locomotion.hold("settings-visit", false);
    await s.locomotion.widen({ x: 1000, y: 200, width: 400, height: 600 });
    s.wheel();
    await s.locomotion.abortTravel();
    expect(s.resizeSaves).toHaveLength(1);
  });

  it("ends a travel abort only once a Ctrl+wheel resize in flight has landed", async () => {
    const s = await setup();
    const land = s.holdResizeWrites();
    s.wheel();
    let ended = false;

    void s.locomotion.abortTravel().then(() => {
      ended = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ended).toBe(false);

    land();

    await vi.waitFor(() => expect(ended).toBe(true));
  });

  it("tells every holder once when an agent move takes her", async () => {
    const s = await setup();
    const aborts: string[] = [];
    s.locomotion.hold("menu", true, {
      onAbort: () => {
        aborts.push("menu");
      },
    });
    s.locomotion.hold("settings-visit", true, {
      onAbort: () => {
        aborts.push("settings-visit");
      },
    });

    s.deliverRpc({ id: "stand-1", method: "command", params: { action: "stand" } });
    await vi.waitFor(() => expect(s.responses).toHaveLength(1));
    s.deliverRpc({ id: "stand-2", method: "command", params: { action: "stand" } });
    await vi.waitFor(() => expect(s.responses).toHaveLength(2));

    expect(aborts).toEqual(["menu", "settings-visit"]);
  });

  it("ends only the holds that end on a drag at a drag start, and its abort travel waits for them", async () => {
    const s = await setup();
    const aborts: string[] = [];
    let release!: () => void;
    s.locomotion.hold("menu", true, {
      onAbort: () => {
        aborts.push("menu");
      },
    });
    s.locomotion.hold("settings-visit", true, {
      onAbort: () => {
        aborts.push("settings-visit");
        return new Promise<void>((resolve) => {
          release = resolve;
        });
      },
      endsOnDrag: true,
    });

    s.locomotion.setDragging(true);
    let settled = false;
    void s.locomotion.abortTravel().then(() => {
      settled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect([aborts, settled]).toEqual([["settings-visit"], false]);

    release();
    await vi.waitFor(() => expect(settled).toBe(true));
  });

  it("lets an agent move wait for a holder's release", async () => {
    const s = await setup();
    let release!: () => void;
    s.locomotion.hold("settings-visit", true, {
      onAbort: () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    });

    s.deliverRpc({ id: "stand-1", method: "command", params: { action: "stand" } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(s.responses).toHaveLength(0);

    release();
    await vi.waitFor(() => expect(s.responses).toHaveLength(1));
  });

  it("pauses the keep-on-screen guard while a hold or a travel asks it", async () => {
    const s = await setup({ position: { x: -5000, y: 0 } });
    await vi.waitFor(() => expect(s.moves).toHaveLength(1));
    vi.useFakeTimers();

    s.locomotion.hold("settings-visit", true, { pausesKeepOnScreen: true });
    s.fireMoved();
    await vi.advanceTimersByTimeAsync(300);
    expect(s.moves).toHaveLength(1);

    s.locomotion.hold("settings-visit", false);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.moves).toHaveLength(2);

    await s.locomotion.widen({ x: 1000, y: 200, width: 400, height: 600 });
    s.fireMoved();
    await vi.advanceTimersByTimeAsync(300);
    expect(s.moves).toHaveLength(2);

    await s.locomotion.abortTravel();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.moves).toHaveLength(3);
    expect(s.moves).toEqual([
      { x: -200, y: 0 },
      { x: -200, y: 0 },
      { x: -200, y: 0 },
    ]);
  });

  it("follows the climb toggle: a disabled climb leaves the frame loop", async () => {
    const s = await setup();
    expect(s.renderer.ticks).toHaveLength(4);

    s.emitClimb(false);
    expect(s.renderer.ticks).toHaveLength(3);

    s.emitClimb(true);
    expect(s.renderer.ticks).toHaveLength(4);
  });

  it("disposes every loop and Tauri listener", async () => {
    const s = await setup();
    const listeners = [...tauri.listeners.values()];
    expect(s.renderer.ticks).toHaveLength(4);

    s.dispose();

    expect(s.renderer.ticks).toEqual([]);
    expect(listeners.map((handlers) => handlers.size)).toEqual([0, 0]);
  });

  it("saves a resize as her window geometry only while no hold keeps it", async () => {
    const s = await setup({ position: { x: 0, y: 0 } });
    const land = s.holdResizeWrites();
    s.wheel();
    s.locomotion.hold("settings-visit", true, { keepsGeometry: true });
    land();
    await s.locomotion.abortTravel();
    expect(s.resizeSaves).toEqual([]);

    s.locomotion.hold("settings-visit", false);
    s.wheel();
    await s.locomotion.abortTravel();

    expect(s.resizeSaves).toEqual([{ x: -12, y: -30, width: 424, height: 636 }]);
  });
});

describe("fallConfigFor", () => {
  const fall = { ...avatarFixture().fall, step_off_probability: 0.3 };

  it.each([
    ["passes the config through while the fall is on", true, 0.3],
    ["never steps off the ledge while the fall is off", false, 0],
  ])("%s", (_title, enabled, stepOff) => {
    expect(fallConfigFor(fall, enabled)).toEqual({ ...fall, step_off_probability: stepOff });
  });
});

describe("descendConfigFor", () => {
  const descend = { chance: 0.5, climb_down_chance: 0.5 };

  it.each([
    ["passes the config through while the fall is on", true, 0.5],
    ["always climbs down while the fall is off", false, 1],
  ])("%s", (_title, enabled, climbDown) => {
    expect(descendConfigFor(descend, enabled)).toEqual({
      ...descend,
      climb_down_chance: climbDown,
    });
  });
});

describe("createSitLossFall", () => {
  it("stops a running climb before handing the window to the fall", () => {
    const order: string[] = [];
    const climber = { cancel: () => order.push("climber.cancel") };
    const onSitLost = createSitLossFall({
      getClimber: () => climber,
      faller: {
        drop: async () => {
          order.push("faller.drop");
        },
      },
    });

    onSitLost();

    // A descent still inside its window survey would resume onto a falling window.
    expect(order).toEqual(["climber.cancel", "faller.drop"]);
  });

  it("falls when no climb is running", () => {
    const order: string[] = [];
    const onSitLost = createSitLossFall({
      getClimber: () => null,
      faller: {
        drop: async () => {
          order.push("faller.drop");
        },
      },
    });

    onSitLost();

    expect(order).toEqual(["faller.drop"]);
  });
});
