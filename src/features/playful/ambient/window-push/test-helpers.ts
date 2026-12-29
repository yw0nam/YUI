/** test-helpers.ts — the window push's fake renderer, motion playback, window port and locomotion, shared by its tests. */

import { avatarFixture } from "../../../../config/load-test-helpers";
import type { ScreenRect, WindowRect } from "../../../../contract";
import type { ScreenMonitor } from "../../../../io/window/geometry/screen-geometry";
import type { MotionChangeEvent, MotionClaim, Renderer } from "../../../../renderer";
import {
  createWindowPush,
  type PushTargetWindow,
  type WindowPushDeps,
  type WindowPushDone,
} from "./window-push";

/** A 1920 × 1080 screen with a 40 pt dock; its floor is y = 1040. */
export const MONITOR: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 40, width: 1920, height: 1000 },
  scaleFactor: 1,
};

/** Her on-screen scale: 200 screen points to the metre. */
export const PX_PER_METRE = 200;

/** Clip lengths (s) the fake renderer hands back for the motions about to play. */
export const DURATIONS: Record<string, number> = {
  idle: 4,
  walk: 1.267,
  window_kick: 7,
  window_push_in: 3,
  window_push_heave: 3.6,
  window_push_out: 5,
  sulk: 4.2,
  happy: 1.8,
};

export const KINDS: Record<string, "ambient" | "reactive" | "state" | "oneshot"> = {
  idle: "ambient",
  walk: "reactive",
  window_kick: "oneshot",
  window_push_in: "oneshot",
  window_push_heave: "oneshot",
  window_push_out: "oneshot",
  sulk: "oneshot",
  happy: "oneshot",
};

/** The registry's priority and interrupt policy for the motions the tests play. */
export const PRIORITY: Record<string, number> = {
  idle: 0,
  walk: 45,
  window_kick: 65,
  window_push_in: 65,
  window_push_heave: 65,
  window_push_out: 65,
  sulk: 70,
  happy: 70,
};
export const POLICY: Record<string, "replace" | "ignore"> = {
  idle: "replace",
  walk: "replace",
  window_kick: "replace",
  window_push_in: "replace",
  window_push_heave: "replace",
  window_push_out: "replace",
  sulk: "replace",
  happy: "replace",
};

/** One target window the fake window port serves. */
export interface TargetSpec {
  label: string;
  /** The listed frame `list_windows` returns, in screen points. */
  listed: ScreenRect;
  /** The real outer frame `screenWindow(win).frame()` reads, when it differs from the listed frame. */
  outer?: ScreenRect;
  focused?: boolean;
  fullscreen?: boolean;
}

/** One foreign app window the fake window port serves. */
export interface ForeignTargetSpec {
  ownerName: string | null;
  pid?: number;
  windowNumber?: number;
  /** The listed frame `list_windows` returns, in screen points. */
  listed: ScreenRect;
  /** The real outer frame `window_bounds` reads, when it differs from the listed frame. */
  outer?: ScreenRect;
  /** The native check's verdict; an array answers in order and repeats the last. */
  check: "movable" | "in_use" | "fixed" | readonly ("movable" | "in_use" | "fixed")[];
  /** How many writes the window shows behind the latest write; a busy answer queues its move too. */
  lag?: number;
  /** The app is busy: true answers false every time, a number answers false that many times. */
  busy?: boolean | number;
  /** The app refuses a move: every call rejects. */
  refuse?: boolean;
  /** The app accepts a move but its window stays where it was. */
  swallow?: boolean;
  /** The window closed: omitted from the list and every call rejects. */
  gone?: boolean;
}

export const SETTINGS_FRAME: ScreenRect = { x: 1000, y: 300, width: 500, height: 680 };
export const THREADS_FRAME: ScreenRect = { x: 900, y: 300, width: 500, height: 680 };
/** A laptop below two upper screens: 1728 × 1117 at scale 2, floor y = 1117. */
export const LAPTOP_MONITOR: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1728, height: 1117 },
  workArea: { x: 0, y: 0, width: 1728, height: 1117 },
  scaleFactor: 2,
};
/** Two 1920 × 1080 screens above the laptop, floors at y = 0. */
export const UPPER_LEFT_MONITOR: ScreenMonitor = {
  bounds: { x: -1042, y: -1080, width: 1920, height: 1080 },
  workArea: { x: -1042, y: -1080, width: 1920, height: 1080 },
  scaleFactor: 1,
};
export const UPPER_RIGHT_MONITOR: ScreenMonitor = {
  bounds: { x: 878, y: -1080, width: 1920, height: 1080 },
  workArea: { x: 878, y: -1080, width: 1920, height: 1080 },
  scaleFactor: 1,
};
/** A second screen directly to the right of MONITOR. */
export const RIGHT_MONITOR: ScreenMonitor = {
  bounds: { x: 2400, y: 0, width: 1280, height: 1080 },
  workArea: { x: 2400, y: 40, width: 1280, height: 1000 },
  scaleFactor: 1,
};
/** A Settings window on RIGHT_MONITOR, out of her walk. */
export const FAR_SETTINGS: ScreenRect = { x: 2700, y: 300, width: 500, height: 680 };
export const FLOOR_Y = MONITOR.workArea.y + MONITOR.workArea.height;

type StartedMotion = Extract<MotionChangeEvent, { type: "started" }>["motion"];

/** Ticks in 10 ms steps: the renderer's hooks run before the mixer step, as in the app. */
export const STEP_MS = 10;

const round = (n: number): number => Math.round(n * 1000) / 1000;

export interface PushSceneOpts {
  targets?: TargetSpec[];
  /** Foreign app windows, listed after the own targets. */
  foreign?: ForeignTargetSpec[];
  /** The other-apps switch, excluded list and permission; defaults to on, none excluded, granted. */
  otherApps?: {
    enabled?: boolean;
    excluded?: readonly string[];
    permission?:
      | "granted"
      | "denied"
      | "not_needed"
      | readonly ("granted" | "denied" | "not_needed")[]
      | (() => Promise<"granted" | "denied" | "not_needed">);
  };
  /** The monitors `listMonitors` serves; defaults to the one 1920 × 1080 screen. */
  monitors?: ScreenMonitor[];
  /** Her window frame in screen points, by default (500, 680) 300 × 400. */
  pet?: ScreenRect;
  button?: boolean;
  /** The OS cursor in screen points; defaults to (0, 0). */
  cursor?: { x: number; y: number };
  peekActive?: boolean;
  perched?: boolean;
  allowed?: boolean;
  suspended?: boolean;
  reject?: "peek" | "abortTravel";
  /** She starts seated on a window (the bus clears the perch) or in the armchair (cut at once). */
  seat?: "window" | "armchair";
  /** She starts strolling along a window top: a seat is armed and suspended, and she is off the floor. */
  stroll?: boolean;
  /** Her next pose cut waits for `releaseCut()` before resolving. */
  deferCut?: boolean;
  /** Her next pose cut rejects after it resolves. */
  rejectCut?: boolean;
}

export function createPushScene(opts: PushSceneOpts = {}) {
  const petFrame: ScreenRect = {
    ...(opts.pet ?? { x: 500, y: 680, width: 300, height: 400 }),
  };
  let seated = opts.seat !== undefined;
  let seatClearing = false;
  const timeline: string[] = [];
  const preloaded: string[] = [];
  const byLabelCalls: string[] = [];
  // Her feet and body box follow her window: standing 150, 360 and 70, 60 inside it; seated higher.
  const footprint = async () => ({
    feet: { x: petFrame.x + 150, y: petFrame.y + (seated ? 140 : 360) },
    box: { x: petFrame.x + 70, y: petFrame.y + (seated ? 0 : 60), width: 160, height: 300 },
    seat: { x: petFrame.x + 150, y: petFrame.y + (seated ? 60 : 250) },
  });

  let clock = 1_000_000;
  let elapsedS = 0;
  let buttonDown = opts.button ?? false;
  let cursorPoint = { ...(opts.cursor ?? { x: 0, y: 0 }) };
  const cursorReads: boolean[] = [];
  const deferredCursor = { defer: false, resolve: null as (() => void) | null };
  let perched = opts.perched ?? opts.seat === "window";
  let armedWindow: number | null = opts.stroll ? 7 : null;
  let peekActive = opts.peekActive ?? false;
  let allowed = opts.allowed ?? true;
  let suspended = opts.suspended ?? false;
  let hidden = false;
  // Releasing her pose starts a 500 ms sit-to-stand blend; a cut makes her standing at once.
  const startsPosed = opts.seat !== undefined || opts.peekActive === true || opts.stroll === true;
  let poseBlendMs = 0;
  const appearStanding: boolean[] = [];
  const POSE_FADE_MS = 500;
  const holdSubs = new Set<() => void>();
  const calls: string[] = [];
  let rejectNext = opts.reject ?? null;
  const defer = { walk: false };

  const played: Array<{ id: string; mirror: boolean }> = [];
  const faces: string[] = [];
  const releasedFaces: string[] = [];
  const marks: string[] = [];
  const events: string[] = [];
  const tickListeners = new Set<Parameters<Renderer["onTick"]>[0]>();
  const motionListeners = new Set<(event: MotionChangeEvent) => void>();

  type Playing = { id: string; time: number; duration: number; oneshot: boolean };
  const priorityOf = (id: string): number => PRIORITY[id] ?? 0;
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

  const playMotion: WindowPushDeps["renderer"]["playMotion"] = (signal) => {
    if (signal === null) {
      if (current.id === "idle") return null;
      emit({ type: "ended", id: current.id, reason: "replaced" });
      current = startClip("idle");
      played.push({ id: "idle", mirror: false });
      activeClaim = null;
      emit({ type: "started", motion: motionOf("idle") });
      return null;
    }
    // The motion controller's rule: a higher-priority motion holds the body unless the
    // incoming one replaces, and a same-or-higher priority always plays.
    const incoming = priorityOf(signal.id);
    if (incoming < priorityOf(current.id) && (POLICY[signal.id] ?? "replace") !== "replace") {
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

  /** The mixer step after the hooks: a oneshot that reaches its end returns to the baseline. */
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
    played.push({ id: "idle", mirror: false });
    emit({ type: "started", motion: motionOf("idle") });
  };

  const tick = (ms: number): void => {
    // The real app suspends the frame loop at once under a screen lock or Step aside.
    if (suspended) return;
    // A released window sit's pin clears through the dispatcher pump on the next frame.
    if (seatClearing) {
      seatClearing = false;
      perched = false;
    }
    if (poseBlendMs > 0) poseBlendMs = Math.max(0, poseBlendMs - ms);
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
    const state = {
      listed,
      outer: { ...(spec.outer ?? spec.listed) },
      focused: spec.focused ?? false,
      fullscreen: spec.fullscreen ?? false,
      /** The window closed: every call rejects. */
      gone: false,
      /** Left out of the OS window list. */
      unlisted: false,
      writes: [] as Array<[number, number]>,
    };
    const alive = () => {
      if (state.gone) throw new Error("window gone");
    };
    const win: PushTargetWindow = {
      frame: async () => {
        alive();
        return { ...state.outer };
      },
      moveTo: async (x, y) => {
        alive();
        state.writes.push([x, y]);
        state.outer.x = x;
        state.outer.y = y;
        return true;
      },
      isFocused: async () => {
        alive();
        return state.focused;
      },
      isFullscreen: async () => {
        alive();
        return state.fullscreen;
      },
    };
    return { state, win };
  });
  const byLabel = new Map(targets.map((t) => [t.state.listed.ownLabel as string, t]));
  const foreignTargets = (opts.foreign ?? []).map((spec, i) => {
    const pid = spec.pid ?? 200 + i;
    const windowNumber = spec.windowNumber ?? 20 + i;
    const listed: WindowRect = {
      name: null,
      ownerName: spec.ownerName,
      pid,
      windowNumber,
      ownLabel: null,
      ...spec.listed,
    };
    const state = {
      listed,
      outer: { ...(spec.outer ?? spec.listed) },
      check: spec.check as
        | "movable"
        | "in_use"
        | "fixed"
        | readonly ("movable" | "in_use" | "fixed")[],
      checkIndex: 0,
      lag: spec.lag ?? 0,
      pending: [] as number[],
      busyRemaining: spec.busy === true ? Infinity : typeof spec.busy === "number" ? spec.busy : 0,
      refuse: spec.refuse ?? false,
      swallow: spec.swallow ?? false,
      gone: spec.gone ?? false,
      writes: [] as Array<[number, number]>,
    };
    return { state };
  });
  const foreignOf = (pid: number, windowNumber: number) =>
    foreignTargets.find(
      (t) => t.state.listed.pid === pid && t.state.listed.windowNumber === windowNumber,
    );
  const nextCheck = (state: (typeof foreignTargets)[number]["state"]) => {
    const c = state.check;
    if (!Array.isArray(c)) return c as "movable" | "in_use" | "fixed";
    const verdict = c[Math.min(state.checkIndex, c.length - 1)]!;
    state.checkIndex += 1;
    return verdict;
  };
  let otherAppsEnabled = opts.otherApps?.enabled ?? true;
  const excludedApps = [...(opts.otherApps?.excluded ?? [])];
  const permissionSpec = opts.otherApps?.permission ?? "granted";
  let permissionCalls = 0;
  const permission = async (): Promise<"granted" | "denied" | "not_needed"> => {
    permissionCalls += 1;
    if (typeof permissionSpec === "function") return permissionSpec();
    if (typeof permissionSpec === "string") return permissionSpec;
    return permissionSpec[Math.min(permissionCalls - 1, permissionSpec.length - 1)]!;
  };
  const foreignCheck = async (
    pid: number,
    windowNumber: number,
  ): Promise<"movable" | "in_use" | "fixed"> => {
    const t = foreignOf(pid, windowNumber);
    if (!t || t.state.gone) throw new Error("window gone");
    return nextCheck(t.state);
  };
  const moveForeignWindow = async (
    pid: number,
    windowNumber: number,
    x: number,
  ): Promise<boolean> => {
    const t = foreignOf(pid, windowNumber);
    if (!t || t.state.gone) throw new Error("window gone");
    if (t.state.refuse) throw new Error("refused");
    const busy = t.state.busyRemaining > 0;
    if (busy) t.state.busyRemaining -= 1;
    if (!busy) t.state.writes.push([x, t.state.outer.y]);
    if (!busy && t.state.swallow) return true;
    if (t.state.lag <= 0) {
      if (!busy) t.state.outer.x = x;
    } else {
      t.state.pending.push(x);
      if (t.state.pending.length > t.state.lag) {
        t.state.outer.x = t.state.pending.shift()!;
      }
    }
    return !busy;
  };
  const windowBounds = async (windowNumber: number): Promise<WindowRect | null> => {
    const t = foreignTargets.find((f) => f.state.listed.windowNumber === windowNumber);
    if (!t || t.state.gone) return null;
    return { ...t.state.listed, ...t.state.outer };
  };
  const otherApps = {
    enabled: () => otherAppsEnabled,
    excluded: (app: string) =>
      excludedApps.some((name) => name.trim().toLowerCase() === app.trim().toLowerCase()),
    permission,
    check: foreignCheck,
    move: moveForeignWindow,
    bounds: windowBounds,
  };

  const petMoves: Array<[number, number]> = [];
  const petWindow = {
    frame: async () => ({ ...petFrame }),
    moveTo: async (x: number, y: number) => {
      petMoves.push([round(x), round(y)]);
      timeline.push(`move ${round(x)},${round(y)}`);
      petFrame.x = x;
      petFrame.y = y;
    },
    setFrame: async (rect: ScreenRect) => {
      petMoves.push([round(rect.x), round(rect.y)]);
      timeline.push(`move ${round(rect.x)},${round(rect.y)}`);
      Object.assign(petFrame, rect);
    },
  };

  const walkedTo: number[] = [];
  let walkCancels = 0;
  let finishWalk: ((outcome: "arrived" | "lost") => void) | null = null;
  let walkClaim: MotionClaim | null = null;
  const walker: WindowPushDeps["walker"] = {
    walkTo: async (toX, onAccepted) => {
      walkedTo.push(toX);
      timeline.push("walk");
      // The real walker plays its clip, then releases it to the baseline on arrival or cancel.
      walkClaim = playMotion({ id: "walk", mirror: false });
      onAccepted?.();
      const end = (outcome: "arrived" | "lost"): "arrived" | "lost" => {
        walkClaim?.release();
        walkClaim = null;
        if (outcome === "arrived") petFrame.x = toX;
        return outcome;
      };
      if (defer.walk) {
        defer.walk = false;
        return new Promise<"arrived" | "lost">((resolve) => {
          finishWalk = (outcome) => resolve(end(outcome));
        });
      }
      return end("arrived");
    },
    cancel: () => {
      walkCancels += 1;
      finishWalk?.("lost");
      finishWalk = null;
    },
  };

  const holds: Array<{
    holder: string;
    on: boolean;
    opts?: { endsOnDrag?: boolean; onAbort?: (by: "agent" | "drag") => void };
  }> = [];
  let held = false;
  const drops: Array<{ place: true }> = [];
  const locomotion: WindowPushDeps["locomotion"] = {
    hold: (holder, on, opts) => {
      held = on;
      if (on) armedWindow = null;
      holds.push({ holder, on, opts });
      calls.push(on ? "hold" : "hold-off");
      timeline.push(on ? "hold" : "hold-off");
    },
    abortTravel: async () => {
      calls.push("abort-travel");
      timeline.push("abort-travel");
      if (rejectNext === "abortTravel") {
        rejectNext = null;
        throw new Error("travel failed");
      }
    },
    release: () => {
      calls.push("release");
      timeline.push("release");
      // The armchair is cut at once; a window sit's pin clears through the dispatcher pump.
      seated = false;
      if (opts.seat === "window") seatClearing = true;
      if (startsPosed) poseBlendMs = POSE_FADE_MS;
    },
    drop: async (dropOpts) => {
      calls.push("drop");
      timeline.push("drop");
      drops.push(dropOpts);
      const feet = await footprint();
      petFrame.y += FLOOR_Y - feet.feet.y;
    },
    armedSit: () => (armedWindow !== null ? { windowNumber: armedWindow } : null),
  };
  const peek: WindowPushDeps["peek"] = {
    active: () => peekActive,
    exit: async () => {
      calls.push("peek-exit");
      timeline.push("peek-exit");
      if (rejectNext === "peek") {
        rejectNext = null;
        throw new Error("peek failed");
      }
      peekActive = false;
    },
  };
  const deferred = {
    vanish: false,
    resolve: null as (() => void) | null,
    cut: opts.deferCut ?? false,
    cutReject: opts.rejectCut ?? false,
    cutResolve: null as (() => void) | null,
  };

  const hitTestMoves: boolean[] = [];
  const done: WindowPushDone[] = [];
  const doneClocks: number[] = [];
  const snapshots: Array<{
    done: WindowPushDone;
    held: boolean;
    moving: boolean | null;
    faceReleased: boolean;
  }> = [];

  async function listWindows(): Promise<WindowRect[]> {
    return [
      ...targets.filter((t) => !t.state.unlisted).map((t) => ({ ...t.state.listed })),
      ...foreignTargets.filter((t) => !t.state.gone).map((t) => ({ ...t.state.listed })),
    ];
  }

  async function windowByLabel(label: string): Promise<PushTargetWindow | null> {
    byLabelCalls.push(label);
    return byLabel.get(label)?.win ?? null;
  }

  async function primaryButtonDown(): Promise<boolean> {
    return buttonDown;
  }

  const cursor: WindowPushDeps["cursor"] = {
    point: async (fresh) => {
      cursorReads.push(fresh);
      if (deferredCursor.defer) {
        deferredCursor.defer = false;
        await new Promise<void>((resolve) => {
          deferredCursor.resolve = resolve;
        });
      }
      return { ...cursorPoint };
    },
  };

  const frame = {
    frameWindow: () => petWindow,
    listMonitors: async (): Promise<ScreenMonitor[]> => opts.monitors ?? [MONITOR],
  };

  const gate = { etiquetteAllows: () => allowed };

  const hold = {
    suspended: () => suspended,
    subscribe: (cb: () => void) => {
      holdSubs.add(cb);
      return () => holdSubs.delete(cb);
    },
  };

  const hitTest = {
    setMoving: (moving: boolean) => {
      hitTestMoves.push(moving);
    },
  };

  const targetNames = targets.map((t) => t.state.listed.ownLabel as string);

  const renderer: WindowPushDeps["renderer"] & Pick<Renderer, "preloadMotion"> = {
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
    isPerched: () => perched,
    isSeated: () => seated || perched,
    showFace: (signal) => {
      faces.push(signal.id);
      return {
        release: () => {
          releasedFaces.push(signal.id);
        },
        releaseAfterHold: () => {},
      };
    },
    showReactionMark: (mark) => {
      marks.push(mark);
    },
    vanish: async () => {
      events.push("vanish");
      timeline.push("vanish");
      hidden = true;
      if (deferred.vanish) {
        deferred.vanish = false;
        await new Promise<void>((resolve) => {
          deferred.resolve = resolve;
        });
      }
    },
    appear: async () => {
      appearStanding.push(poseBlendMs === 0);
      events.push("appear");
      timeline.push("appear");
      hidden = false;
    },
    cutPose: async () => {
      poseBlendMs = 0;
      if (deferred.cut) {
        deferred.cut = false;
        await new Promise<void>((resolve) => {
          deferred.cutResolve = resolve;
        });
      }
      if (deferred.cutReject) {
        deferred.cutReject = false;
        throw new Error("cut failed");
      }
    },
    preloadMotion: async (id) => {
      preloaded.push(id);
    },
  };

  const push = createWindowPush({
    listWindows,
    windowByLabel,
    primaryButtonDown,
    cursor,
    frame,
    footprint,
    walk: () => avatarFixture().walk,
    locomotion,
    peek,
    gate,
    hold,
    walker,
    targets: targetNames,
    otherApps,
    renderer,
    hitTest,
    now: () => clock,
  });
  push.onDone((d) => {
    done.push(d);
    doneClocks.push(clock);
    snapshots.push({
      done: d,
      held,
      moving: hitTestMoves.at(-1) ?? null,
      faceReleased: releasedFaces.length > 0,
    });
  });

  return {
    push,
    listWindows,
    windowByLabel,
    primaryButtonDown,
    cursor,
    cursorReads,
    frame,
    footprint,
    walk: () => avatarFixture().walk,
    locomotion,
    peek,
    gate,
    hold,
    walker,
    targetNames,
    renderer,
    hitTest,
    now: () => clock,
    preloaded,
    byLabelCalls,
    setNow: (at: number) => {
      clock = at;
    },
    petFrame,
    petMoves,
    targets,
    foreign: (index: number) => foreignTargets[index]!.state,
    otherApps,
    permissionCalls: () => permissionCalls,
    setOtherAppsEnabled: (on: boolean) => {
      otherAppsEnabled = on;
    },
    setExcludedApps: (apps: readonly string[]) => {
      excludedApps.splice(0, excludedApps.length, ...apps);
    },
    target: (label: string) => byLabel.get(label)!.state,
    /** The target window's current outer x. */
    x: (label: string) => byLabel.get(label)!.state.outer.x,
    /** The x of each write to the target window. */
    written: (label: string) => byLabel.get(label)!.state.writes.map(([x]) => x),
    played,
    faces,
    releasedFaces,
    marks,
    holds,
    isHeld: () => held,
    abort: (by: "agent" | "drag") => holds.findLast((h) => h.on)?.opts?.onAbort?.(by),
    events,
    timeline,
    calls,
    drops,
    walkedTo,
    hitTestMoves,
    done,
    doneClocks,
    snapshots,
    tick,
    advance,
    flush,
    isHidden: () => hidden,
    appearStanding: () => appearStanding,
    setButton: (down: boolean) => {
      buttonDown = down;
    },
    setCursor: (x: number, y: number) => {
      cursorPoint = { x, y };
    },
    deferCursorRead: () => {
      deferredCursor.defer = true;
    },
    releaseCursorRead: () => {
      deferredCursor.resolve?.();
      deferredCursor.resolve = null;
    },
    setPerched: (on: boolean) => {
      perched = on;
    },
    setAllowed: (on: boolean) => {
      allowed = on;
    },
    setSuspended: (on: boolean) => {
      if (suspended === on) return;
      suspended = on;
      for (const cb of [...holdSubs]) cb();
    },
    deferVanish: () => {
      deferred.vanish = true;
    },
    releaseVanish: () => {
      deferred.resolve?.();
      deferred.resolve = null;
    },
    releaseCut: () => {
      deferred.cutResolve?.();
      deferred.cutResolve = null;
    },
    takeOver: (id: string) => {
      playMotion({ id, mirror: false });
    },
    unlist: (label: string) => {
      byLabel.get(label)!.state.unlisted = true;
    },
    isSeated: () => seated || perched,
    deferWalk: () => {
      defer.walk = true;
    },
    releaseWalk: () => {
      finishWalk?.("arrived");
      finishWalk = null;
    },
    walkCancels: () => walkCancels,
  };
}
