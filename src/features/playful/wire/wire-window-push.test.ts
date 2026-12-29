import { expect, it } from "vitest";
import { avatarFixture } from "../../../config/load-test-helpers";
import type { ScreenRect, WindowRect } from "../../../contract";
import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { ScreenMonitor } from "../../../io/window/geometry/screen-geometry";
import type { OsEventPayload } from "../../../io/window/tauri-listen";
import type { MotionChangeEvent, MotionClaim, Renderer } from "../../../renderer";
import { type WindowPushWireDeps, wireWindowPush } from "./wire-window-push";

const MIN = 60_000;
const STEP_MS = 10;
/** Her on-screen scale: 200 screen points to the metre. */
const PX_PER_METRE = 200;
/** A 1920 × 1080 screen with a 40 pt dock; its floor is y = 1040. */
const MONITOR: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 40, width: 1920, height: 1000 },
  scaleFactor: 1,
};
const SETTINGS_FRAME: ScreenRect = { x: 1000, y: 300, width: 500, height: 680 };
const THREADS_FRAME: ScreenRect = { x: 900, y: 300, width: 500, height: 680 };

const DURATIONS: Record<string, number> = {
  idle: 4,
  window_kick: 7,
  window_push_in: 3,
  window_push_heave: 3.6,
  window_push_out: 5,
};
const KINDS: Record<string, "ambient" | "oneshot"> = {
  idle: "ambient",
  window_kick: "oneshot",
  window_push_in: "oneshot",
  window_push_heave: "oneshot",
  window_push_out: "oneshot",
};

type StartedMotion = Extract<MotionChangeEvent, { type: "started" }>["motion"];

interface TargetSpec {
  label: string;
  listed: ScreenRect;
}

function harness(opts: { targets?: TargetSpec[]; boundId?: string | null } = {}) {
  const petFrame: ScreenRect = { x: 500, y: 680, width: 300, height: 400 };
  const footprint = async () => ({
    feet: { x: petFrame.x + 150, y: petFrame.y + 360 },
    box: { x: petFrame.x + 70, y: petFrame.y + 60, width: 160, height: 300 },
    seat: { x: petFrame.x + 150, y: petFrame.y + 250 },
  });

  let clock = 1_000_000;
  let elapsedS = 0;
  let tickHandler: ((e: { payload: OsEventPayload }) => void) | undefined;
  const pushes: BusEnvelope[] = [];
  const played: Array<{ id: string; mirror: boolean }> = [];
  const faces: string[] = [];
  const byLabelCalls: string[] = [];
  const preloaded: string[] = [];
  const tickListeners = new Set<Parameters<Renderer["onTick"]>[0]>();
  const motionListeners = new Set<(event: MotionChangeEvent) => void>();

  type Playing = { id: string; time: number; duration: number; oneshot: boolean };
  let current: Playing = { id: "idle", time: 0, duration: DURATIONS.idle, oneshot: false };
  let activeClaim: MotionClaim | null = null;

  const motionOf = (id: string): StartedMotion =>
    ({
      id,
      vrma_path: "",
      kind: KINDS[id] ?? "oneshot",
      transient: false,
    }) as unknown as StartedMotion;
  const emit = (event: MotionChangeEvent): void => {
    for (const cb of [...motionListeners]) cb(event);
  };
  const startClip = (id: string): Playing => ({
    id,
    time: 0,
    duration: DURATIONS[id] ?? 1,
    oneshot: KINDS[id] === "oneshot",
  });

  const playMotion: WindowPushWireDeps["renderer"]["playMotion"] = (signal) => {
    if (signal === null) {
      emit({ type: "ended", id: current.id, reason: "replaced" });
      current = startClip("idle");
      activeClaim = null;
      emit({ type: "started", motion: motionOf("idle") });
      return null;
    }
    emit({ type: "ended", id: current.id, reason: "replaced" });
    current = startClip(signal.id);
    played.push({ id: signal.id, mirror: signal.mirror === true });
    const claim: MotionClaim = {
      id: signal.id,
      isActive: () => activeClaim === claim,
      release: () => {
        if (activeClaim !== claim) return false;
        activeClaim = null;
        playMotion(null);
        return true;
      },
    };
    activeClaim = claim;
    emit({ type: "started", motion: motionOf(signal.id) });
    return claim;
  };
  const stepPlayback = (dt: number): void => {
    // Rounded like the mixer's playhead, so 10 ms steps land on the clip's end tick.
    current.time = Math.round((current.time + dt) * 1e6) / 1e6;
    if (!current.oneshot || current.time < current.duration) return;
    const finished = current.id;
    activeClaim = null;
    emit({ type: "ended", id: finished, reason: "finished" });
    // A listener that started the next clip took the body; the baseline is skipped.
    if (current.id !== finished) return;
    current = startClip("idle");
    emit({ type: "started", motion: motionOf("idle") });
  };
  const tick = (ms: number): void => {
    clock += ms;
    elapsedS += ms / 1000;
    const ctx = { dt: ms / 1000, elapsed: elapsedS, vrm: null as never };
    for (const cb of [...tickListeners]) cb(ctx);
    stepPlayback(ms / 1000);
  };
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 100; i++) await Promise.resolve();
  };
  const advance = async (ms: number, step = STEP_MS): Promise<void> => {
    for (let left = ms; left > 0; left -= step) {
      tick(Math.min(step, left));
      await flush();
    }
  };

  const targets = (opts.targets ?? []).map((spec) => {
    const listed: WindowRect = {
      name: null,
      ownerName: null,
      pid: 1,
      windowNumber: 1,
      ownLabel: spec.label,
      ...spec.listed,
    };
    const state = { listed, outer: { ...spec.listed }, writes: [] as Array<[number, number]> };
    const win = {
      frame: async () => ({ ...state.outer }),
      moveTo: async (x: number, y: number) => {
        state.writes.push([x, y]);
        state.outer.x = x;
        state.outer.y = y;
      },
      isFocused: async () => false,
      isFullscreen: async () => false,
    };
    return { state, win };
  });
  const byLabel = new Map(targets.map((t) => [t.state.listed.ownLabel as string, t]));

  const petWindow = {
    frame: async () => ({ ...petFrame }),
    moveTo: async (x: number, y: number) => {
      petFrame.x = x;
      petFrame.y = y;
    },
    setFrame: async (rect: ScreenRect) => {
      Object.assign(petFrame, rect);
    },
  };
  const walker = {
    walkTo: async (toX: number, onAccepted?: () => void) => {
      onAccepted?.();
      petFrame.x = toX;
      return "arrived" as const;
    },
    cancel: () => {},
  };
  const renderer = {
    onTick: (cb) => {
      tickListeners.add(cb);
      return () => tickListeners.delete(cb);
    },
    playMotion,
    onMotionChange: (cb) => {
      motionListeners.add(cb);
      return () => motionListeners.delete(cb);
    },
    getCurrentMotionTime: () => current.time,
    getPxPerMetre: () => PX_PER_METRE,
    isPerched: () => false,
    isSeated: () => false,
    showFace: (signal) => {
      faces.push(signal.id);
      return { release: () => {}, releaseAfterHold: () => {} };
    },
    showReactionMark: () => {},
    vanish: async () => {},
    appear: async () => {},
    preloadMotion: async (id) => {
      preloaded.push(id);
    },
  } as WindowPushWireDeps["renderer"];
  const hold = {
    suspended: () => false,
    subscribe: () => () => {},
  };
  const locomotion: WindowPushWireDeps["locomotion"] = {
    hold: () => {},
    abortTravel: async () => {},
    release: () => {},
    drop: async () => {},
    armedSit: () => null,
    placeOn: async () => ({ ok: false, reason: "unsupported" }),
    cancel: () => {},
    frame: { frameWindow: () => petWindow, listMonitors: async () => [MONITOR] },
    walker,
  };

  const wiring = wireWindowPush({
    boundId: opts.boundId ?? null,
    bus: {
      push: (env) => {
        pushes.push(env);
        return true;
      },
    },
    gate: {
      canKickWindow: () => true,
      markWindowKick: () => {},
      etiquetteAllows: () => true,
    },
    renderer,
    locomotion,
    peek: { active: () => false, exit: async () => {} },
    availability: {
      isFree: () => true,
      isConversationFree: () => true,
      canClaimBody: () => true,
      canStartMotion: () => true,
    },
    hold,
    footprint,
    hitTest: { setMoving: () => {} },
    walk: () => avatarFixture().walk,
    mood: () => null,
    config: () => ({ window_push_wait_min: [20, 40], window_push_idle_ms: 10_000 }),
    reducedMotion: () => false,
    random: () => 0,
    now: () => clock,
    listWindows: async () => targets.map((t) => ({ ...t.state.listed })),
    windowByLabel: async (label) => {
      byLabelCalls.push(label);
      return byLabel.get(label)?.win ?? null;
    },
    primaryButtonDown: async () => false,
    listen: async (_event, handler) => {
      tickHandler = handler;
      return () => {};
    },
  });

  const emitIdle = (idleMs: number): void => {
    tickHandler?.({
      payload: { event_name: "os_idle_tick", ts: clock, data: { os_idle_ms: idleMs } },
    });
  };

  return {
    wiring,
    pushes,
    played,
    faces,
    byLabelCalls,
    preloaded,
    advance,
    flush,
    emitIdle,
    setNow: (at: number) => {
      clock = at;
    },
    target: (label: string) => byLabel.get(label)?.state,
  };
}

it("sends one proactive.window_kicked with what played after an angry Settings kick, and none for an idle push", async () => {
  const kick = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  await kick.wiring.onSettingsOpenedAngry();
  await kick.flush();

  expect(kick.played).toEqual([{ id: "window_kick", mirror: true }]);
  await kick.advance(6900);
  expect(kick.pushes).toEqual([]);
  await kick.advance(100);
  expect(kick.pushes).toEqual([
    {
      source: "os_event_watcher",
      event_name: "proactive.window_kicked",
      ts: expect.any(Number),
      payload: { reacted: { face: "angry", motion: "window_kick" } },
    },
  ]);
  expect(kick.faces).toEqual(["angry"]);
  expect(kick.target("settings")!.writes.length).toBeGreaterThan(0);

  const idle = harness({ targets: [{ label: "threads", listed: THREADS_FRAME }] });
  idle.setNow(1_000_000 + 20 * MIN);
  idle.emitIdle(10_000);
  await idle.flush();
  await idle.advance(9000);

  expect(idle.played).toEqual([
    { id: "window_push_in", mirror: true },
    { id: "window_push_out", mirror: true },
  ]);
  expect(idle.target("threads")!.writes.length).toBeGreaterThan(0);
  expect(idle.pushes).toEqual([]);
});

it("a bound pet never targets or moves the main window's Settings or Threads", async () => {
  const targets = [
    { label: "settings", listed: SETTINGS_FRAME },
    { label: "threads", listed: THREADS_FRAME },
    { label: "settings-mio", listed: { x: 300, y: 300, width: 400, height: 680 } },
  ];
  const idle = harness({ boundId: "mio", targets });
  idle.setNow(1_000_000 + 20 * MIN);
  idle.emitIdle(10_000);
  await idle.flush();
  await idle.advance(9000);

  expect(idle.byLabelCalls.length).toBeGreaterThan(0);
  expect(idle.byLabelCalls.every((label) => label === "settings-mio")).toBe(true);
  expect(idle.target("settings")!.writes).toEqual([]);
  expect(idle.target("threads")!.writes).toEqual([]);
  expect(idle.target("settings-mio")!.writes.length).toBeGreaterThan(0);

  const kick = harness({ boundId: "mio", targets });
  await kick.wiring.onSettingsOpenedAngry();
  await kick.flush();
  await kick.advance(7000);

  expect(kick.byLabelCalls.length).toBeGreaterThan(0);
  expect(kick.byLabelCalls.every((label) => label === "settings-mio")).toBe(true);
  expect(kick.target("settings")!.writes).toEqual([]);
  expect(kick.target("threads")!.writes).toEqual([]);
  expect(kick.target("settings-mio")!.writes.length).toBeGreaterThan(0);
});
