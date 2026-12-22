import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  FallConfig,
  JumpConfig,
  PerchWalkConfig,
} from "../../../config/validators/avatar/types";
import type { WindowRect } from "../../../contract";
import type { MotionClaim, Renderer } from "../../../renderer";

// Tauri is the only boundary faked here; the percher, the jumper and the wiring run for real.
const env = vi.hoisted(() => ({
  state: {
    position: { x: 1000, y: 600 },
    size: { width: 400, height: 600 },
    scale: 1,
    windows: [] as WindowRect[],
  },
  invoke: vi.fn<typeof import("@tauri-apps/api/core").invoke>(),
  getCurrentWindow: vi.fn<typeof import("@tauri-apps/api/window").getCurrentWindow>(),
  availableMonitors: vi.fn<typeof import("@tauri-apps/api/window").availableMonitors>(),
  cursorPosition: vi.fn<typeof import("@tauri-apps/api/window").cursorPosition>(),
  primaryMonitor: vi.fn<typeof import("@tauri-apps/api/window").primaryMonitor>(),
}));

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  invoke: env.invoke,
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: env.getCurrentWindow,
  availableMonitors: env.availableMonitors,
  cursorPosition: env.cursorPosition,
  primaryMonitor: env.primaryMonitor,
}));

import type { Window } from "@tauri-apps/api/window";
import { wirePercher } from "./wire-perch";

const noopLog = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never;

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

const NEIGHBOUR: WindowRect = {
  x: 1560,
  y: 900,
  width: 400,
  height: 600,
  name: "Chat",
  ownerName: "Messages",
  pid: 12,
  windowNumber: 7,
  threadsWindow: false,
};

const PERCH_CFG: PerchWalkConfig = {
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

const MONITOR = {
  name: "",
  scaleFactor: 1,
  position: { x: 0, y: 0 },
  size: { width: 3000, height: 2000 },
  workArea: { position: { x: 0, y: 0 }, size: { width: 3000, height: 1900 } },
};

type Tick = (ctx: { dt: number; elapsed: number; vrm: unknown }) => void;

describe("wirePercher", () => {
  let handles: Array<{ dispose(): void }> = [];

  beforeEach(() => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    vi.stubGlobal("navigator", { platform: "Linux", userAgent: "" });
    env.invoke.mockImplementation((async (cmd: string, args?: unknown) => {
      if (cmd === "list_windows") return env.state.windows;
      if (cmd === "set_frame_logical") {
        const rect = args as { x: number; y: number; width: number; height: number };
        env.state.position = { x: rect.x, y: rect.y };
        env.state.size = { width: rect.width, height: rect.height };
      }
      return undefined;
    }) as never);
    env.getCurrentWindow.mockReturnValue({ label: "pet" } as unknown as Window);
    env.availableMonitors.mockResolvedValue([MONITOR] as never);
    env.cursorPosition.mockResolvedValue({ x: 0, y: 0 } as never);
    env.primaryMonitor.mockResolvedValue(null);
  });

  afterEach(async () => {
    for (const handle of handles) handle.dispose();
    handles = [];
    await new Promise((resolve) => setTimeout(resolve, 0));
    vi.unstubAllGlobals();
  });

  const setup = async (
    opts: {
      position?: { x: number; y: number };
      windows?: WindowRect[];
      jumpProbability?: number;
      stepOffProbability?: number;
      holdWalk?: boolean;
    } = {},
  ) => {
    env.state.position = { ...(opts.position ?? { x: 1000, y: 600 }) };
    env.state.size = { width: 400, height: 600 };
    env.state.scale = 1;
    env.state.windows = opts.windows ?? [HOST];

    const fakeWindow = {
      label: "pet",
      outerPosition: async () => ({ ...env.state.position }),
      outerSize: async () => ({ ...env.state.size }),
      scaleFactor: async () => env.state.scale,
      setPosition: async (pos: { x: number; y: number }) => {
        env.state.position = { x: pos.x, y: pos.y };
      },
      setSize: async (size: { width: number; height: number }) => {
        env.state.size = { width: size.width, height: size.height };
      },
      innerPosition: async () => ({ ...env.state.position }),
      innerSize: async () => ({ ...env.state.size }),
      onMoved: async () => () => {},
      onResized: async () => () => {},
    };
    env.getCurrentWindow.mockReturnValue(fakeWindow as unknown as Window);

    const pushes: Array<{
      source: string;
      event_name: string;
      ts: number;
      payload?: Record<string, unknown>;
    }> = [];
    const renderer = {
      ticks: new Set<Tick>(),
      tickUnsubs: 0,
      current: { id: "idle", vrma_path: "", kind: "ambient" } as {
        id: string;
        vrma_path: string;
        kind: "ambient" | "reactive" | "state" | "oneshot";
      } | null,
      claim: null as MotionClaim | null,
      jump: { active: false, clipT: 0, duration: 1.6 },
      onTick(fn: Tick) {
        this.ticks.add(fn);
        return () => {
          this.tickUnsubs += 1;
          this.ticks.delete(fn);
        };
      },
      setBodyYaw() {},
      getCurrentMotion() {
        return this.current;
      },
      async preloadMotion() {},
      playMotion(motion: { id: string } | null): MotionClaim | null {
        if (!motion) {
          this.current = { id: "idle", vrma_path: "", kind: "ambient" };
          this.claim = null;
          return null;
        }
        if (motion.id === "jump") {
          this.jump.active = true;
          this.jump.clipT = 0;
        }
        this.current = { id: motion.id, vrma_path: "", kind: "reactive" };
        const own: MotionClaim = {
          id: motion.id,
          isActive: () => this.claim === own,
          release: () => {
            if (this.claim !== own) return false;
            this.current = { id: "idle", vrma_path: "", kind: "ambient" };
            this.claim = null;
            return true;
          },
        };
        this.claim = own;
        return own;
      },
      getMotionDuration(id: string) {
        return id === "jump" ? this.jump.duration : 1;
      },
      getCurrentMotionTime() {
        return this.jump.active ? this.jump.clipT : 0;
      },
    };

    const walks: number[] = [];
    const pendingWalks: Array<(outcome: "arrived" | "lost") => void> = [];
    let walkerCancels = 0;
    const walker = {
      walkTo(toX: number, onAccepted?: () => void) {
        walks.push(toX);
        if (opts.holdWalk) {
          onAccepted?.();
          return new Promise<"arrived" | "lost">((resolve) => {
            pendingWalks.push(resolve);
          });
        }
        env.state.position = { ...env.state.position, x: toX };
        onAccepted?.();
        return Promise.resolve("arrived" as const);
      },
      cancel() {
        walkerCancels += 1;
        for (const resolve of pendingWalks.splice(0)) resolve("lost");
      },
    };

    const sitDown = vi.fn(async () => "done" as const);
    const standUp = vi.fn(
      async (win: { moveTo(x: number, y: number): Promise<void> }, toY: number) => {
        await win.moveTo(env.state.position.x, toY);
        return "done" as const;
      },
    );
    const sitter = { sitDown, standUp, cancel: vi.fn() };

    const adoptSit = vi.fn(
      (
        _windowNumber: number,
        _rect: { x: number; y: number },
        _charHpx: number,
        _origin: "commit" | "adopt",
      ) => {},
    );
    const abandonSit = vi.fn();
    const armed = {
      windowNumber: HOST.windowNumber,
      origin: "commit" as const,
      rect: { x: HOST.x, y: HOST.y },
      charHpx: 500,
    };
    const dropSource = {
      armedSit: () => armed,
      suspendSit: () => armed,
      resumeSit: vi.fn(),
      abandonSit,
      adoptSit,
      release: vi.fn(),
    };

    const setHitTestMoving = vi.fn();
    const onHostLost = vi.fn();
    const onTargetLost = vi.fn();
    const onStepOff = vi.fn();

    const footprint = async () => ({
      feet: { x: env.state.position.x + 200, y: env.state.position.y + 420 },
      box: {
        x: env.state.position.x + 200 - 80,
        y: env.state.position.y + 420 - 500,
        width: 160,
        height: 500,
      },
      seat: { x: env.state.position.x + 200, y: env.state.position.y + 300 },
    });

    const handle = wirePercher({
      bus: {
        push: (event: {
          source: string;
          event_name: string;
          ts: number;
          payload?: Record<string, unknown>;
        }) => {
          pushes.push(event);
        },
      } as never,
      renderer: renderer as unknown as Renderer,
      footprint,
      getPerchWalkConfig: () => PERCH_CFG,
      getJumpConfig: () => ({ ...JUMP_CFG, probability: opts.jumpProbability ?? 0 }),
      getFallConfig: () => ({ ...FALL_CFG, step_off_probability: opts.stepOffProbability ?? 0 }),
      isBusy: () => false,
      walker,
      sitter,
      dropSource,
      onHostLost,
      onTargetLost,
      onStepOff,
      setHitTestMoving,
      log: noopLog,
    });
    handles.push(handle);
    await vi.waitFor(() => expect(renderer.ticks.size).toBe(1));

    let elapsed = 0;
    const settle = async () => {
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    const advance = async (dt: number) => {
      elapsed = Number((elapsed + dt).toFixed(3));
      if (renderer.jump.active) renderer.jump.clipT += dt;
      for (const tick of [...renderer.ticks]) tick({ vrm: {}, dt, elapsed });
      await settle();
    };
    const walkUntil = async (predicate: () => boolean, seconds: number) => {
      for (let i = 0; i < Math.ceil(seconds / 0.1); i += 1) {
        if (predicate()) return;
        await advance(0.1);
      }
    };

    return {
      handle,
      renderer,
      pushes,
      walks,
      get walkerCancels() {
        return walkerCancels;
      },
      adoptSit,
      abandonSit,
      setHitTestMoving,
      onTargetLost,
      onStepOff,
      advance,
      walkUntil,
    };
  };

  it("ends the walk on a cancelled stroll, the same as on an arrival", async () => {
    const cancelled = await setup({ holdWalk: true });
    await cancelled.advance(0.1);
    await cancelled.advance(5);
    await vi.waitFor(() => expect(cancelled.walks).toHaveLength(1));
    expect(cancelled.pushes.map((env) => env.event_name)).toEqual(["avatar.walk_start"]);
    expect(cancelled.setHitTestMoving).toHaveBeenLastCalledWith(true);

    cancelled.handle.cancel();

    expect(cancelled.pushes.map((env) => env.event_name)).toEqual([
      "avatar.walk_start",
      "avatar.walk_end",
    ]);
    expect(cancelled.setHitTestMoving).toHaveBeenLastCalledWith(false);
    expect(cancelled.walkerCancels).toBe(1);
    cancelled.handle.dispose();
    expect(cancelled.renderer.ticks.size).toBe(0);
    expect(cancelled.renderer.tickUnsubs).toBe(1);

    const arrived = await setup();
    await arrived.advance(0.1);
    await arrived.advance(5);
    await vi.waitFor(() =>
      expect(arrived.pushes.map((env) => env.event_name)).toContain("avatar.window_sit"),
    );

    expect(arrived.pushes.map((env) => env.event_name)).toEqual([
      "avatar.walk_start",
      "avatar.walk_end",
      "avatar.window_sit",
    ]);
    expect(arrived.setHitTestMoving.mock.calls).toEqual([[true], [false]]);
  });

  it("drops the character when a jump loses the window it was aiming at", async () => {
    const s = await setup({ windows: [HOST, NEIGHBOUR], jumpProbability: 1 });
    await s.advance(0.1);
    await s.advance(5);
    await vi.waitFor(() => expect(s.walks).toHaveLength(1));
    await vi.waitFor(() => expect(s.renderer.ticks.size).toBe(2));

    await s.walkUntil(() => s.pushes.some((env) => env.event_name === "avatar.jump"), 2);
    expect(s.pushes.map((env) => env.event_name)).toEqual(["avatar.walk_start", "avatar.jump"]);
    env.state.windows = [];
    await s.walkUntil(() => s.onTargetLost.mock.calls.length > 0, 2);

    expect(s.onTargetLost).toHaveBeenCalledTimes(1);

    expect(s.pushes.map((env) => env.event_name)).toEqual([
      "avatar.walk_start",
      "avatar.jump",
      "avatar.walk_end",
    ]);
    expect(s.setHitTestMoving.mock.calls).toEqual([[true], [false]]);
  });

  it("announces a takeoff as a tier-1 local avatar event", async () => {
    const s = await setup({ windows: [HOST, NEIGHBOUR], jumpProbability: 1 });
    await s.advance(0.1);
    await s.advance(5);
    await vi.waitFor(() => expect(s.walks).toHaveLength(1));
    await vi.waitFor(() => expect(s.renderer.ticks.size).toBe(2));

    await s.walkUntil(() => s.pushes.some((env) => env.event_name === "avatar.jump"), 2);

    expect(s.pushes).toEqual([
      expect.objectContaining({ source: "timer_scheduler", event_name: "avatar.walk_start" }),
      expect.objectContaining({ source: "timer_scheduler", event_name: "avatar.jump" }),
    ]);
  });

  it("drops the character when the ambient step-off walks her off the edge", async () => {
    const s = await setup({ windows: [HOST], stepOffProbability: 1 });
    await s.advance(0.1);
    await s.advance(5);
    await vi.waitFor(() => expect(s.onStepOff).toHaveBeenCalledTimes(1));

    expect(s.abandonSit).toHaveBeenCalledTimes(1);
    expect(s.pushes.map((env) => env.event_name)).toEqual(["avatar.walk_start", "avatar.walk_end"]);
    expect(s.setHitTestMoving.mock.calls).toEqual([[true], [false]]);
  });

  it("hands a window a fall came down on to the perch loop", async () => {
    const s = await setup({ windows: [HOST] });

    s.handle.landOn(HOST);
    await s.advance(0.1);
    await vi.waitFor(() =>
      expect(s.pushes.map((env) => env.event_name)).toContain("avatar.window_sit"),
    );

    expect(s.pushes.find((env) => env.event_name === "avatar.window_sit")).toEqual(
      expect.objectContaining({
        source: "os_event_watcher",
        payload: { edge_local_ypx: 300, app: "Notes", window_title: "Meeting notes" },
      }),
    );
    expect(s.adoptSit).toHaveBeenCalledWith(42, { x: 1000, y: 900 }, 500, "commit");
  });

  it("lets the jumper read the real window, target windows and config without a cue of its own", async () => {
    const s = await setup({ windows: [HOST, NEIGHBOUR], jumpProbability: 1 });
    await s.advance(0.1);
    await s.advance(5);
    await vi.waitFor(() => expect(s.walks).toHaveLength(1));
    await vi.waitFor(() => expect(s.renderer.ticks.size).toBe(2));

    await s.walkUntil(
      () =>
        s.onTargetLost.mock.calls.length > 0 ||
        s.pushes.some((env) => env.event_name === "avatar.window_sit"),
      2.5,
    );
    await vi.waitFor(() =>
      expect(s.pushes.map((env) => env.event_name)).toContain("avatar.window_sit"),
    );

    expect(s.pushes.filter((env) => env.event_name === "avatar.jump")).toHaveLength(1);
    expect(s.pushes.find((env) => env.event_name === "avatar.window_sit")).toEqual(
      expect.objectContaining({
        payload: { edge_local_ypx: 420, app: "Messages", window_title: "Chat" },
      }),
    );
    expect(s.adoptSit).toHaveBeenCalledWith(7, { x: 1560, y: 900 }, 500, "commit");
  });
});
