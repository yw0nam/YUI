/** window-push.test.ts — kicking and pushing a YUI window aside: clips, contacts, the slide and the way back. */

import { describe, expect, it } from "vitest";
import { avatarFixture } from "../../../../config/load-test-helpers";
import type { ScreenRect, WindowRect } from "../../../../contract";
import { containsSeat } from "../../../../io/window/geometry/perch";
import type { ScreenMonitor } from "../../../../io/window/geometry/screen-geometry";
import type { MotionChangeEvent, MotionClaim, Renderer } from "../../../../renderer";
import {
  createWindowPush,
  type PushTargetWindow,
  type WindowPushDeps,
  type WindowPushDone,
} from "./window-push";

/** A 1920 × 1080 screen with a 40 pt dock; its floor is y = 1040. */
const MONITOR: ScreenMonitor = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 40, width: 1920, height: 1000 },
  scaleFactor: 1,
};

/** Her on-screen scale: 200 screen points to the metre. */
const PX_PER_METRE = 200;

/** Clip lengths (s) the fake renderer hands back for the motions about to play. */
const DURATIONS: Record<string, number> = {
  idle: 4,
  walk: 1.267,
  window_sit: 3.2,
  window_kick: 7,
  window_push_in: 3,
  window_push_heave: 3.6,
  window_push_out: 5,
  stretch: 9.6,
  idle_10: 11,
  sulk: 4.2,
  happy: 1.8,
};

const KINDS: Record<string, "ambient" | "reactive" | "state" | "oneshot"> = {
  idle: "ambient",
  walk: "reactive",
  window_sit: "state",
  window_kick: "oneshot",
  window_push_in: "oneshot",
  window_push_heave: "oneshot",
  window_push_out: "oneshot",
  stretch: "oneshot",
  idle_10: "oneshot",
  sulk: "oneshot",
  happy: "oneshot",
};

/** The registry's priority and interrupt policy for the motions the tests play. */
const PRIORITY: Record<string, number> = {
  idle: 0,
  walk: 45,
  window_sit: 55,
  window_kick: 65,
  window_push_in: 65,
  window_push_heave: 65,
  window_push_out: 65,
  stretch: 70,
  idle_10: 70,
  sulk: 70,
  happy: 70,
};
const POLICY: Record<string, "replace" | "ignore"> = {
  idle: "replace",
  walk: "replace",
  window_sit: "replace",
  window_kick: "replace",
  window_push_in: "replace",
  window_push_heave: "replace",
  window_push_out: "replace",
  stretch: "replace",
  idle_10: "replace",
  sulk: "replace",
  happy: "replace",
};

/** One target window the fake window port serves. */
interface TargetSpec {
  label: string;
  /** The listed frame `list_windows` returns, in screen points. */
  listed: ScreenRect;
  /** The real outer frame `screenWindow(win).frame()` reads, when it differs from the listed frame. */
  outer?: ScreenRect;
  focused?: boolean;
  fullscreen?: boolean;
}

const SETTINGS_FRAME: ScreenRect = { x: 1000, y: 300, width: 500, height: 680 };
const THREADS_FRAME: ScreenRect = { x: 900, y: 300, width: 500, height: 680 };
/** A Settings window high above her reach: she can only vanish beside it. */
const HIGH_SETTINGS: ScreenRect = { x: 1000, y: 0, width: 500, height: 300 };
const FLOOR_Y = MONITOR.workArea.y + MONITOR.workArea.height;

type StartedMotion = Extract<MotionChangeEvent, { type: "started" }>["motion"];

/** Ticks in 10 ms steps: the renderer's hooks run before the mixer step, as in the app. */
const STEP_MS = 10;

function harness(
  opts: {
    targets?: TargetSpec[];
    /** Her window frame in screen points, by default (500, 680) 300 × 400. */
    pet?: ScreenRect;
    button?: boolean;
    peekActive?: boolean;
    perched?: boolean;
    allowed?: boolean;
    suspended?: boolean;
    reject?: "peek" | "abortTravel";
    /** She starts seated on a window (the bus clears the perch) or in the armchair (cut at once). */
    seat?: "window" | "armchair";
    /** The foreign window she sits on, named by `armedSit()`. */
    sitHost?: WindowRect;
    /** Who owns the seat she sits on. */
    sitOrigin?: "commit" | "adopt";
    /** Runs as the floor placement lands. */
    onDrop?: () => void;
    /** How the return to her seat fails after moving her window. */
    sitFault?: "false" | "throw";
    /** The return to her seat's sit-ease settles only when it is cancelled. */
    sitPending?: boolean;
  } = {},
) {
  const petFrame: ScreenRect = {
    ...(opts.pet ?? { x: 500, y: 680, width: 300, height: 400 }),
  };
  let seated = opts.seat !== undefined;
  let seatClearing = false;
  let hostRect: WindowRect | null = opts.sitHost ? { ...opts.sitHost } : null;
  const extraWindows: WindowRect[] = [];
  let armedWindow: number | null =
    opts.sitHost && opts.seat === "window" ? opts.sitHost.windowNumber : null;
  let hiddenAtSit = false;
  let sitAttempts = 0;
  let sitOriginSeen: "commit" | "adopt" | null = null;
  let pendingPlace:
    | ((
        result: WindowPushDeps["locomotion"] extends { placeOn(...a: never[]): Promise<infer R> }
          ? R
          : never,
      ) => void)
    | null = null;
  const timeline: string[] = [];
  // Her feet and body box follow her window: standing 150, 360 and 70, 60 inside it; seated higher.
  const footprint = async () => ({
    feet: { x: petFrame.x + 150, y: petFrame.y + (seated ? 140 : 360) },
    box: { x: petFrame.x + 70, y: petFrame.y + (seated ? 0 : 60), width: 160, height: 300 },
    seat: { x: petFrame.x + 150, y: petFrame.y + (seated ? 60 : 250) },
  });

  let clock = 1_000_000;
  let elapsedS = 0;
  let buttonDown = opts.button ?? false;
  let perched = opts.perched ?? opts.seat === "window";
  let peekActive = opts.peekActive ?? false;
  let allowed = opts.allowed ?? true;
  let suspended = opts.suspended ?? false;
  let hidden = false;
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
      if (opts.seat === "window") {
        seatClearing = true;
        armedWindow = null;
      }
    },
    drop: async (dropOpts) => {
      calls.push("drop");
      timeline.push("drop");
      drops.push(dropOpts);
      const feet = await footprint();
      petFrame.y += FLOOR_Y - feet.feet.y;
      opts.onDrop?.();
    },
    armedSit: () =>
      armedWindow !== null
        ? { windowNumber: armedWindow, origin: opts.sitOrigin ?? "commit" }
        : null,
    placeOn: async (request, placeOpts) => {
      sitAttempts += 1;
      if (request.kind !== "sit" || !("windowNumber" in request)) {
        return { ok: false, reason: "unsupported" };
      }
      const list = await listWindows();
      const index = list.findIndex((w) => w.windowNumber === request.windowNumber);
      if (index < 0) return { ok: false, reason: "not_found" };
      const fp = await footprint();
      const seatPoint = {
        x: request.at.x + (fp.seat.x - petFrame.x),
        y: request.at.y + (fp.seat.y - petFrame.y),
      };
      if (list.some((w, i) => i < index && containsSeat(w, seatPoint))) {
        return { ok: false, reason: "blocked" };
      }
      if (placeOpts?.shouldAbort?.()) return { ok: false, reason: "interrupted" };
      await petWindow.moveTo(request.at.x, request.at.y);
      if (placeOpts?.shouldAbort?.()) return { ok: false, reason: "interrupted" };
      if (opts.sitPending) {
        return new Promise((resolve) => {
          pendingPlace = resolve;
        });
      }
      if (opts.sitFault === "throw") throw new Error("sit failed");
      if (opts.sitFault === "false") return { ok: false, reason: "interrupted" };
      await playMotion({ id: "window_sit", fade_ms: 500 });
      hiddenAtSit = hidden;
      sitOriginSeen = request.origin;
      timeline.push("sit");
      seated = true;
      perched = true;
      armedWindow = request.windowNumber;
      return { ok: true, kind: "sit" };
    },
    cancel: () => {
      pendingPlace?.({ ok: false, reason: "interrupted" });
      pendingPlace = null;
    },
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
  const deferred = { vanish: false, resolve: null as (() => void) | null };

  const hitTestMoves: boolean[] = [];
  const done: WindowPushDone[] = [];
  const doneClocks: number[] = [];
  const snapshots: Array<{
    done: WindowPushDone;
    held: boolean;
    moving: boolean | null;
    faceReleased: boolean;
  }> = [];

  const push = createWindowPush({
    listWindows,
    windowByLabel: async (label) => byLabel.get(label)?.win ?? null,
    primaryButtonDown: async () => buttonDown,
    frame: {
      frameWindow: () => petWindow,
      listMonitors: async () => [MONITOR],
    },
    footprint,
    walk: () => avatarFixture().walk,
    locomotion,
    peek,
    gate: { etiquetteAllows: () => allowed },
    hold: {
      suspended: () => suspended,
      subscribe: (cb) => {
        holdSubs.add(cb);
        return () => holdSubs.delete(cb);
      },
    },
    walker,
    targets: () => targets.map((t) => t.state.listed.ownLabel as string),
    renderer: {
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
        events.push("appear");
        timeline.push("appear");
        hidden = false;
      },
    },
    hitTest: {
      setMoving: (moving) => {
        hitTestMoves.push(moving);
      },
    },
    now: () => clock,
  });
  async function listWindows(): Promise<WindowRect[]> {
    return [
      ...extraWindows,
      ...(hostRect ? [hostRect] : []),
      ...targets.filter((t) => !t.state.unlisted).map((t) => ({ ...t.state.listed })),
    ];
  }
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
    petFrame,
    petMoves,
    targets,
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
    setButton: (down: boolean) => {
      buttonDown = down;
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
    takeOver: (id: string) => {
      playMotion({ id, mirror: false });
    },
    unlist: (label: string) => {
      byLabel.get(label)!.state.unlisted = true;
    },
    moveHost: (dx: number, dy: number) => {
      if (hostRect) hostRect = { ...hostRect, x: hostRect.x + dx, y: hostRect.y + dy };
    },
    removeHost: () => {
      hostRect = null;
    },
    addCover: (rect: WindowRect) => {
      extraWindows.push(rect);
    },
    hiddenAtSit: () => hiddenAtSit,
    sitAttempts: () => sitAttempts,
    sitOriginSeen: () => sitOriginSeen,
    isSeated: () => seated || perched,
    deferWalk: () => {
      defer.walk = true;
    },
    walkCancels: () => walkCancels,
  };
}

const round = (n: number): number => Math.round(n * 1000) / 1000;

describe("createWindowPush", () => {
  it("moves the window only from the contact frame on, away from her, and it stays", async () => {
    const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });

    expect(await h.push.kickSettings("settings")).toBe(true);
    await h.flush();

    // She walked to Settings' left edge: 1000 - 0.68 m - her 150 pt feet offset.
    expect(h.walkedTo).toEqual([714]);
    expect(h.played).toEqual([
      { id: "walk", mirror: false },
      { id: "idle", mirror: false },
      { id: "window_kick", mirror: true },
    ]);

    // The kick's contact is frame 36 at 30 fps: 1.2 s. Before it the window has not moved.
    await h.advance(1200);
    expect(h.x("settings")).toBe(1000);
    expect(h.written("settings")).toEqual([]);

    // Crossing the contact frame starts the 700 ms slide: 420 pt right, ease-out cubic.
    await h.advance(STEP_MS);
    expect(h.x("settings")).toBe(1000);
    await h.advance(700);
    expect(h.x("settings")).toBe(1420);
    const xs = h.written("settings");
    expect(xs[0]).toBeGreaterThan(1000);
    expect(xs.at(-1)).toBe(1420);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));

    // The clip plays out and the window stays where it landed.
    await h.advance(6000);
    expect(h.x("settings")).toBe(1420);
    expect(h.written("settings").at(-1)).toBe(1420);
  });

  it("calls onDone once, after the clip, with what played", async () => {
    const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });

    expect(await h.push.kickSettings("settings")).toBe(true);
    await h.flush();

    expect(h.faces).toEqual(["angry"]);
    expect(h.marks).toEqual(["anger"]);
    // Nothing is reported while the clip still plays.
    await h.advance(6900);
    expect(h.done).toEqual([]);
    expect(h.releasedFaces).toEqual([]);

    await h.advance(100);
    expect(h.done).toEqual([
      {
        windowLabel: "settings",
        clip: "kick",
        cause: "settings_opened",
        reacted: { face: "angry", motion: "window_kick" },
      },
    ]);
    // The face is given back and the hit test is released before onDone fires.
    expect(h.snapshots).toEqual([
      {
        done: {
          windowLabel: "settings",
          clip: "kick",
          cause: "settings_opened",
          reacted: { face: "angry", motion: "window_kick" },
        },
        held: false,
        moving: false,
        faceReleased: true,
      },
    ]);
    await h.advance(2000);
    expect(h.done).toHaveLength(1);
  });

  it("vanishes beside a window she cannot walk to, then returns to her place before onDone", async () => {
    const h = harness({ targets: [{ label: "settings", listed: HIGH_SETTINGS }] });

    expect(await h.push.kickSettings("settings")).toBe(true);
    await h.flush();

    // She vanishes and appears beside the high Settings window, then kicks.
    expect(h.walkedTo).toEqual([]);
    expect(h.events).toEqual(["vanish", "appear"]);
    expect(h.petFrame.x).toBe(714);
    expect(h.petFrame.y).toBe(108);
    expect(h.played).toEqual([{ id: "window_kick", mirror: true }]);

    // The kick moves the window; she stays beside it until the clip ends.
    await h.advance(6900);
    expect(h.x("settings")).toBe(1420);
    expect(h.events).toEqual(["vanish", "appear"]);
    expect(h.done).toEqual([]);

    // The clip ends: she vanishes, appears back in her place, and then onDone fires.
    await h.advance(100);
    expect(h.events).toEqual(["vanish", "appear", "vanish", "appear"]);
    expect(h.petFrame.x).toBe(500);
    expect(h.petFrame.y).toBe(680);
    expect(h.isHidden()).toBe(false);
    expect(h.done).toEqual([
      {
        windowLabel: "settings",
        clip: "kick",
        cause: "settings_opened",
        reacted: { face: "angry", motion: "window_kick" },
      },
    ]);
  });

  type ContactCase = {
    name: string;
    /** Starts from a Settings kick; else an idle push of the Threads window. */
    kick: boolean;
    /** "start": focused before the plan; "contact": focused only from just before contact. */
    focused?: "start" | "contact";
    fullscreen?: boolean;
    button?: boolean;
  };

  it.each<ContactCase>([
    {
      name: "a pressed button on the focused Settings window",
      kick: true,
      focused: "start",
      button: true,
    },
    { name: "a fullscreen window", kick: true, fullscreen: true },
    { name: "a focused window at idle", kick: false, focused: "contact" },
  ])("$name at contact: the clip plays on and nothing moves or is reported", async ({
    kick,
    focused,
    fullscreen,
    button,
  }) => {
    const h = harness({
      targets: kick
        ? [{ label: "settings", listed: SETTINGS_FRAME, focused: focused === "start" }]
        : [{ label: "threads", listed: THREADS_FRAME }],
    });
    const label = kick ? "settings" : "threads";
    const started = kick ? await h.push.kickSettings("settings") : await h.push.pushNearby("kick");
    expect(started).toBe(true);
    await h.flush();

    // Just before the contact frame (1.2 s) the user has the window.
    await h.advance(1100);
    if (button) h.setButton(true);
    if (focused === "contact") h.target(label).focused = true;
    if (fullscreen) h.target(label).fullscreen = true;
    await h.advance(900);

    expect(h.x(label)).toBe(kick ? 1000 : 900);
    expect(h.written(label)).toEqual([]);

    // The clip plays on to its end; onDone fires only for a window that moved.
    await h.advance(5200);
    expect(h.played.filter((p) => p.id === "window_kick")).toHaveLength(1);
    expect(h.done).toEqual([]);
  });
});

it.each<["x" | "y"]>([
  ["x"],
  ["y"],
])("a foreign frame moved in %s during the slide stops the writes", async (axis) => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();

  // Contact at 1.2 s; 300 ms into the slide the window is part-way.
  await h.advance(1200);
  await h.advance(STEP_MS);
  await h.advance(300);
  const written = h.written("settings");
  const at = h.x("settings");
  expect(written.length).toBeGreaterThan(0);
  expect(at).toBeLessThan(1420);

  // Someone moves the window: the next frame is far outside the written span.
  if (axis === "x") h.target("settings").outer.x = at + 200;
  else h.target("settings").outer.y = 350;
  await h.advance(1000);

  expect(h.written("settings")).toEqual(written);
  expect(h.x("settings")).toBe(axis === "x" ? at + 200 : at);

  // Her clip plays on; the window stays where it was put.
  await h.advance(5000);
  expect(h.x("settings")).toBe(axis === "x" ? at + 200 : at);
  expect(h.done).toHaveLength(1);
});

it.each<["drag" | "agent"]>([
  ["drag"],
  ["agent"],
])("a %s ends the push and releases her hold, face, mark and hit test", async (by) => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();

  expect(h.holds).toEqual([
    {
      holder: "window-push",
      on: true,
      opts: expect.objectContaining({ endsOnDrag: true, onAbort: expect.any(Function) }),
    },
  ]);
  expect(h.faces).toEqual(["angry"]);
  expect(h.marks).toEqual(["anger"]);
  expect(h.hitTestMoves.at(-1)).toBe(true);

  await h.advance(500);
  await h.abort(by);
  await h.flush();

  expect(h.isHeld()).toBe(false);
  expect(h.releasedFaces).toEqual(["angry"]);
  expect(h.hitTestMoves.at(-1)).toBe(false);

  // The window stays where it is and nothing is reported.
  await h.advance(8000);
  expect(h.x("settings")).toBe(1000);
  expect(h.written("settings")).toEqual([]);
  expect(h.done).toEqual([]);
});

it("a lost clip after the vanish leaves her visible and back in her place", async () => {
  const h = harness({ targets: [{ label: "settings", listed: HIGH_SETTINGS }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();

  // She appeared beside the window and is kicking when another motion takes the clip.
  await h.advance(500);
  h.takeOver("happy");
  await h.flush();

  expect(h.events).toEqual(["vanish", "appear", "vanish", "appear"]);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([500, 680]);
  expect(h.releasedFaces).toEqual(["angry"]);
  expect(h.x("settings")).toBe(1000);
  expect(h.isHidden()).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.hitTestMoves.at(-1)).toBe(false);
  expect(h.done).toEqual([]);
});

it.each<"drag" | "agent">([
  "drag",
  "agent",
])("a %s while she is vanished to the window leaves her visible where the mover has her", async (by) => {
  const h = harness({ targets: [{ label: "settings", listed: HIGH_SETTINGS }] });
  h.deferVanish();
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  expect(h.isHidden()).toBe(true);

  // The mover takes her window while she is vanished.
  h.abort(by);
  h.petFrame.x = 900;
  h.petFrame.y = 500;
  h.releaseVanish();
  await h.flush();

  expect(h.events).toEqual(["vanish", "appear"]);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([900, 500]);
  expect(h.isHidden()).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.hitTestMoves.at(-1)).toBe(false);
  expect(h.done).toEqual([]);
});

it("a button pressed during the slide stops the writes", async () => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();

  await h.advance(1200);
  await h.advance(STEP_MS);
  await h.advance(300);
  const written = h.written("settings");
  const at = h.x("settings");
  expect(written.length).toBeGreaterThan(0);
  expect(at).toBeLessThan(1420);

  h.setButton(true);
  await h.advance(1000);

  expect(h.written("settings")).toEqual(written);
  expect(h.x("settings")).toBe(at);

  await h.advance(5000);
  expect(h.x("settings")).toBe(at);
  expect(h.done).toHaveLength(1);
});

async function armWayHome(): Promise<ReturnType<typeof harness>> {
  const h = harness({ targets: [{ label: "settings", listed: HIGH_SETTINGS }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  await h.advance(6900);
  // The clip ends and she starts for home; hold that vanish.
  h.deferVanish();
  await h.advance(100);
  expect(h.events).toEqual(["vanish", "appear", "vanish"]);
  expect(h.isHidden()).toBe(true);
  return h;
}

it.each<"drag" | "agent">([
  "drag",
  "agent",
])("a %s while she is vanished on her way home leaves her where the mover has her", async (by) => {
  const h = await armWayHome();
  h.abort(by);
  h.petFrame.x = 900;
  h.petFrame.y = 500;
  h.releaseVanish();
  await h.flush();

  // She is not moved back: the mover has her, visible; the kick is reported once.
  expect(h.events).toEqual(["vanish", "appear", "vanish", "appear"]);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([900, 500]);
  expect(h.isHidden()).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.done).toEqual([
    {
      windowLabel: "settings",
      clip: "kick",
      cause: "settings_opened",
      reacted: { face: "angry", motion: "window_kick" },
    },
  ]);
});

it.each<"drag" | "agent">([
  "drag",
  "agent",
])("a %s about to move her on her way home leaves her where the mover has her", async (by) => {
  const h = await armWayHome();
  h.releaseVanish();
  h.abort(by);
  h.petFrame.x = 900;
  h.petFrame.y = 500;
  await h.flush();

  expect(h.events).toEqual(["vanish", "appear", "vanish", "appear"]);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([900, 500]);
  expect(h.isHidden()).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.done).toEqual([
    {
      windowLabel: "settings",
      clip: "kick",
      cause: "settings_opened",
      reacted: { face: "angry", motion: "window_kick" },
    },
  ]);
});

it("plays the push in and out with the sweat mark on her floor", async () => {
  // Threads is listed 8 pt smaller on each side than its outer frame.
  const threads: TargetSpec = {
    label: "threads",
    listed: { x: 908, y: 300, width: 500, height: 680 },
    outer: { x: 900, y: 300, width: 516, height: 680 },
  };
  const push = harness({ targets: [threads] });
  expect(await push.push.pushNearby("push")).toBe(true);
  await push.flush();

  // She walked to the free side; the push starts with the in clip.
  expect(push.walkedTo).toEqual([622]);
  expect(push.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_push_in", mirror: true },
  ]);
  expect(push.faces).toEqual([]);
  expect(push.marks).toEqual([]);

  // The out clip starts at 3.0 s with no idle clip between them; its contact frame 19
  // (0.633 s) starts a 300 pt slide from the outer frame.
  await push.advance(3600);
  expect(push.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_push_in", mirror: true },
    { id: "window_push_out", mirror: true },
  ]);
  expect(push.written("threads")).toEqual([]);
  await push.advance(50);
  await push.advance(700);
  expect(push.x("threads")).toBe(1200);
  expect(push.marks).toEqual([]);

  // The sweat mark shows at the brow wipe: frame 72, 2.4 s into the out clip.
  await push.advance(1100);
  expect(push.marks).toEqual(["sweat"]);
  expect(push.faces).toEqual([]);

  // The out clip ends at 8.0 s: the window stays and the idle push is reported once.
  await push.advance(2600);
  expect(push.x("threads")).toBe(1200);
  expect(push.done).toEqual([
    { windowLabel: "threads", clip: "push", cause: "idle", reacted: { motion: "window_push_out" } },
  ]);
});

it("an idle push takes a place on her floor only", async () => {
  const offFloor = harness({
    targets: [{ label: "threads", listed: { x: 900, y: 300, width: 500, height: 680 } }],
    pet: { x: 500, y: 600, width: 300, height: 400 },
  });
  expect(await offFloor.push.pushNearby("push")).toBe(false);
  await offFloor.flush();
  expect(offFloor.played).toEqual([]);
  expect(offFloor.events).toEqual([]);
});

it("an idle kick keeps its angry face and mark", async () => {
  const kick = harness({
    targets: [{ label: "threads", listed: { x: 900, y: 300, width: 500, height: 680 } }],
  });
  expect(await kick.push.pushNearby("kick")).toBe(true);
  await kick.flush();
  expect(kick.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_kick", mirror: true },
  ]);
  expect(kick.faces).toEqual(["angry"]);
  expect(kick.marks).toEqual(["anger"]);
});

it("adds one heave between the push clips for a window wider than 900 pt, with no idle clip", async () => {
  const h = harness({
    targets: [{ label: "threads", listed: { x: 900, y: 300, width: 920, height: 680 } }],
  });
  expect(await h.push.pushNearby("push")).toBe(true);
  await h.flush();
  expect(h.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_push_in", mirror: true },
  ]);

  // The in clip ends at 3.0 s; the heave plays once between the brace and the shove.
  await h.advance(3000);
  expect(h.played.map((p) => p.id)).toEqual([
    "walk",
    "idle",
    "window_push_in",
    "window_push_heave",
  ]);
  await h.advance(3600);
  expect(h.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_push_in", mirror: true },
    { id: "window_push_heave", mirror: true },
    { id: "window_push_out", mirror: true },
  ]);

  // The out clip's contact frame (19) starts the slide at 7.23 s.
  await h.advance(600);
  expect(h.written("threads")).toEqual([]);
  await h.advance(100);
  await h.advance(700);
  expect(h.x("threads")).toBe(1200);

  // The out clip ends at 11.6 s and the push is reported once.
  await h.advance(4000);
  expect(h.played.slice(0, 5).map((p) => p.id)).toEqual([
    "walk",
    "idle",
    "window_push_in",
    "window_push_heave",
    "window_push_out",
  ]);
  expect(h.done).toEqual([
    { windowLabel: "threads", clip: "push", cause: "idle", reacted: { motion: "window_push_out" } },
  ]);
});

it("lets a seat or a peek go first, waits for her posture to clear before the first clip, and does nothing with no plan", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    peekActive: true,
    perched: true,
  });
  const started = h.push.kickSettings("settings");
  await h.flush();

  // She is held, leaves the peek, waits out a travel and lets the seat go first.
  expect(h.calls).toEqual(["hold", "peek-exit", "abort-travel", "release"]);
  expect(h.played).toEqual([]);

  // A held posture holds the first clip back.
  h.tick(STEP_MS);
  await h.flush();
  expect(h.played).toEqual([]);
  expect(h.isHeld()).toBe(true);

  h.setPerched(false);
  h.tick(STEP_MS);
  await h.flush();
  expect(await started).toBe(true);
  expect(h.played).toEqual([{ id: "window_kick", mirror: true }]);

  // With no plan nothing touches her: no hold and no release.
  const none = harness({ targets: [], peekActive: true, perched: true });
  expect(await none.push.kickSettings("settings")).toBe(false);
  await none.flush();
  expect(none.calls).toEqual([]);
  expect(none.hitTestMoves).toEqual([]);
});

it.each<{ name: string; allowed?: boolean; suspended?: boolean }>([
  { name: "Playful reactions turn off", allowed: false },
  { name: "Step aside or the screen lock holds her", suspended: true },
])("$name during a push ends it", async ({ allowed, suspended }) => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  await h.advance(500);

  if (allowed === false) h.setAllowed(false);
  if (suspended) h.setSuspended(true);
  await h.advance(STEP_MS);
  await h.flush();

  expect(h.isHeld()).toBe(false);
  expect(h.releasedFaces).toEqual(["angry"]);
  expect(h.hitTestMoves.at(-1)).toBe(false);
  // The clip stops and the window stays where it was; nothing is reported.
  expect(h.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_kick", mirror: true },
    { id: "idle", mirror: false },
  ]);
  await h.advance(8000);
  expect(h.x("settings")).toBe(1000);
  expect(h.written("settings")).toEqual([]);
  expect(h.done).toEqual([]);
});

it("sets lastPush on an idle push that moved a window and leaves it null after a Settings kick", async () => {
  const threads = harness({
    targets: [{ label: "threads", listed: { x: 900, y: 300, width: 500, height: 680 } }],
  });
  expect(threads.push.lastPush()).toBeNull();
  expect(await threads.push.pushNearby("push")).toBe(true);
  await threads.flush();
  await threads.advance(8100);

  expect(threads.done).toHaveLength(1);
  expect(threads.doneClocks).toHaveLength(1);
  expect(threads.push.lastPush()).toEqual({
    window: "Threads",
    action: "push",
    since: threads.doneClocks[0],
  });

  const kick = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await kick.push.kickSettings("settings")).toBe(true);
  await kick.flush();
  await kick.advance(7100);
  expect(kick.done).toHaveLength(1);
  expect(kick.push.lastPush()).toBeNull();

  // A push that the user stopped at contact moved nothing and sets nothing.
  const stopped = harness({
    targets: [{ label: "threads", listed: { x: 900, y: 300, width: 500, height: 680 } }],
  });
  expect(await stopped.push.pushNearby("push")).toBe(true);
  await stopped.flush();
  await stopped.advance(3600);
  stopped.setButton(true);
  await stopped.advance(5000);
  expect(stopped.done).toEqual([]);
  expect(stopped.push.lastPush()).toBeNull();
});

it("a screen lock or Step aside ends the run without a tick, leaving her visible and released", async () => {
  const h = harness({ targets: [{ label: "settings", listed: HIGH_SETTINGS }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  await h.advance(500);
  expect(h.events).toEqual(["vanish", "appear"]);

  // The frame loop stops at once on a lock; no tick will come again.
  h.setSuspended(true);
  h.tick(STEP_MS);
  await h.flush();

  expect(h.isHeld()).toBe(false);
  expect(h.releasedFaces).toEqual(["angry"]);
  expect(h.hitTestMoves.at(-1)).toBe(false);
  // She is back in her place and visible, and the clip was let go.
  expect(h.events).toEqual(["vanish", "appear", "vanish", "appear"]);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([500, 680]);
  expect(h.isHidden()).toBe(false);
  expect(h.played).toEqual([
    { id: "window_kick", mirror: true },
    { id: "idle", mirror: false },
  ]);
  expect(h.done).toEqual([]);
});

it("ends the run and cancels the walker when her walk clip is lost to another motion", async () => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  h.deferWalk();
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  expect(h.walkedTo).toEqual([714]);
  expect(h.hitTestMoves).toEqual([true]);

  // Another motion takes the body while she walks: the walk is lost and the run ends.
  h.takeOver("happy");
  await h.flush();

  expect(h.walkCancels()).toBe(1);
  expect(h.isHeld()).toBe(false);
  expect(h.hitTestMoves).toEqual([true, false]);
  expect(h.played).toEqual([
    { id: "walk", mirror: false },
    { id: "happy", mirror: false },
  ]);
  expect(h.faces).toEqual([]);
  expect(h.marks).toEqual([]);
  await h.advance(8000);
  expect(h.done).toEqual([]);
  expect(h.x("settings")).toBe(1000);
});

it.each<"peek" | "abortTravel">([
  "peek",
  "abortTravel",
])("a throw from %s answers the start false and lets the push run again", async (reject) => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    peekActive: true,
    reject,
  });

  const first = h.push.kickSettings("settings");
  let answered: boolean | undefined;
  void first.then((value) => {
    answered = value;
  });
  await h.flush();

  expect(answered).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.done).toEqual([]);

  // The failed run let the push go: a later one starts.
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  expect(h.played).toEqual([
    ...(reject === "peek"
      ? []
      : [
          { id: "walk", mirror: false },
          { id: "idle", mirror: false },
        ]),
    { id: "window_kick", mirror: true },
  ]);
});

it.each<["gate" | "lost_clip"]>([
  ["gate"],
  ["lost_clip"],
])("after %s a drag on the way home keeps her where the drag has her", async (firstAbort) => {
  const h = harness({ targets: [{ label: "settings", listed: HIGH_SETTINGS }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  await h.advance(500);

  h.deferVanish();
  if (firstAbort === "gate") {
    h.setAllowed(false);
    h.tick(STEP_MS);
  } else {
    h.takeOver("happy");
  }
  await h.flush();
  expect(h.events).toEqual(["vanish", "appear", "vanish"]);
  expect(h.isHidden()).toBe(true);

  // The drag takes her while she is on her way home; the run already ended with its own reason.
  h.abort("drag");
  h.petFrame.x = 900;
  h.petFrame.y = 500;
  h.releaseVanish();
  await h.flush();

  expect(h.events).toEqual(["vanish", "appear", "vanish", "appear"]);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([900, 500]);
  expect(h.isHidden()).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.done).toEqual([]);
});

it.each<{
  name: string;
  target: ScreenRect;
  seat?: "window" | "armchair";
  peek?: boolean;
  timeline: string[];
  finalTimeline: string[];
  endPet: [number, number];
}>([
  {
    name: "a window seat by a window she cannot walk to",
    target: HIGH_SETTINGS,
    seat: "window",
    timeline: ["hold", "vanish", "abort-travel", "release", "drop", "move 714,108", "appear"],
    finalTimeline: [
      "hold",
      "vanish",
      "abort-travel",
      "release",
      "drop",
      "move 714,108",
      "appear",
      "vanish",
      "move 500,680",
      "appear",
      "hold-off",
    ],
    endPet: [500, 680],
  },
  {
    name: "a window seat by a window she could walk to",
    target: SETTINGS_FRAME,
    seat: "window",
    timeline: ["hold", "vanish", "abort-travel", "release", "drop", "move 714,680", "appear"],
    finalTimeline: [
      "hold",
      "vanish",
      "abort-travel",
      "release",
      "drop",
      "move 714,680",
      "appear",
      "vanish",
      "move 500,680",
      "appear",
      "hold-off",
    ],
    endPet: [500, 680],
  },
  {
    name: "an armchair by a window she cannot walk to",
    target: HIGH_SETTINGS,
    seat: "armchair",
    timeline: ["hold", "vanish", "abort-travel", "release", "drop", "move 714,108", "appear"],
    finalTimeline: [
      "hold",
      "vanish",
      "abort-travel",
      "release",
      "drop",
      "move 714,108",
      "appear",
      "vanish",
      "move 500,680",
      "appear",
      "hold-off",
    ],
    endPet: [500, 680],
  },
  {
    name: "a peek by a window she could walk to",
    target: SETTINGS_FRAME,
    peek: true,
    timeline: [
      "hold",
      "vanish",
      "peek-exit",
      "abort-travel",
      "release",
      "drop",
      "move 714,680",
      "appear",
    ],
    finalTimeline: [
      "hold",
      "vanish",
      "peek-exit",
      "abort-travel",
      "release",
      "drop",
      "move 714,680",
      "appear",
      "vanish",
      "move 500,680",
      "appear",
      "hold-off",
    ],
    endPet: [500, 680],
  },
])("vanishes first for $name, then lets her go, places her on the floor and travels", async ({
  target,
  seat,
  peek,
  timeline,
  finalTimeline,
  endPet,
}) => {
  const h = harness({
    targets: [{ label: "settings", listed: target }],
    ...(seat ? { seat } : {}),
    ...(peek ? { peekActive: true } : {}),
    pet: { x: 500, y: 480, width: 300, height: 400 },
  });
  const started = h.push.kickSettings("settings");
  await h.flush();
  h.tick(STEP_MS);
  await h.flush();
  expect(await started).toBe(true);
  await h.flush();

  expect(h.timeline).toEqual(timeline);
  expect(h.walkedTo).toEqual([]);
  expect(h.drops).toEqual([{ place: true }]);

  await h.advance(7000);
  expect(h.timeline).toEqual(finalTimeline);
  expect(h.x("settings")).toBe(1420);
  expect([h.petFrame.x, h.petFrame.y]).toEqual(endPet);
  expect(h.isHidden()).toBe(false);
  expect(h.done).toHaveLength(1);
});

it("an abort in the middle of the vanish leaves her visible on the floor", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: HIGH_SETTINGS }],
    seat: "window",
    pet: { x: 500, y: 480, width: 300, height: 400 },
  });
  h.deferVanish();
  const started = h.push.kickSettings("settings");
  let answered: boolean | undefined;
  void started.then((value) => {
    answered = value;
  });
  await h.flush();
  expect(h.isHidden()).toBe(true);

  // A suspension ends the run while she is vanished and before the floor placement.
  h.setSuspended(true);
  await h.flush();
  h.releaseVanish();
  await h.flush();

  expect(answered).toBe(false);
  expect(h.timeline).toEqual([
    "hold",
    "vanish",
    "abort-travel",
    "release",
    "drop",
    "appear",
    "hold-off",
  ]);
  expect(h.isHidden()).toBe(false);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([500, 680]);
  expect(h.isHeld()).toBe(false);
  expect(h.done).toEqual([]);
});

const MUSIC_WINDOW: WindowRect = {
  x: 100,
  y: 600,
  width: 400,
  height: 300,
  name: "Slow Morning",
  ownerName: "Music",
  pid: 9,
  windowNumber: 7,
  ownLabel: null,
};

it("returns to her seat on the window she left, seated while hidden, before onDone", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    seat: "window",
    sitHost: MUSIC_WINDOW,
    sitOrigin: "adopt",
    pet: { x: 50, y: 350, width: 300, height: 400 },
  });
  const started = h.push.kickSettings("settings");
  await h.flush();
  h.tick(STEP_MS);
  await h.flush();
  expect(await started).toBe(true);
  await h.flush();
  await h.advance(7000);

  expect(h.timeline).toEqual([
    "hold",
    "vanish",
    "abort-travel",
    "release",
    "drop",
    "move 714,680",
    "appear",
    "vanish",
    "move 50,350",
    "sit",
    "appear",
    "hold-off",
  ]);
  expect(h.hiddenAtSit()).toBe(true);
  expect(h.sitAttempts()).toBe(1);
  expect(h.sitOriginSeen()).toBe("adopt");
  expect([h.petFrame.x, h.petFrame.y]).toEqual([50, 350]);
  expect(h.isSeated()).toBe(true);
  expect(h.isHidden()).toBe(false);
  expect(h.x("settings")).toBe(1420);
  expect(h.played.map((p) => p.id)).toEqual(["window_kick", "idle", "window_sit"]);
  expect(h.done).toHaveLength(1);
});

it.each([
  "false",
  "throw",
] as const)("ends on the floor at home when the return to her seat fails after moving her (%s)", async (sitFault) => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    seat: "window",
    sitHost: MUSIC_WINDOW,
    pet: { x: 150, y: 350, width: 300, height: 400 },
    sitFault,
    onDrop: () => h.unlist("settings"),
  });
  const started = h.push.kickSettings("settings");
  await h.flush();
  h.tick(STEP_MS);
  await h.flush();
  expect(await started).toBe(false);
  await h.flush();

  expect(h.timeline).toEqual([
    "hold",
    "vanish",
    "abort-travel",
    "release",
    "drop",
    "move 150,350",
    "move 150,680",
    "appear",
    "hold-off",
  ]);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([150, 680]);
  expect(h.isHidden()).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.isSeated()).toBe(false);
  expect(h.done).toEqual([]);
});

it.each([
  "gone",
  "moved",
  "blocked",
] as const)("ends on the floor below when her window is %s", async (fault) => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    seat: "window",
    sitHost: MUSIC_WINDOW,
    pet: { x: 50, y: 350, width: 300, height: 400 },
  });
  const started = h.push.kickSettings("settings");
  await h.flush();
  h.tick(STEP_MS);
  await h.flush();
  expect(await started).toBe(true);
  await h.flush();
  await h.advance(500);

  if (fault === "gone") h.removeHost();
  if (fault === "moved") h.moveHost(60, 0);
  if (fault === "blocked") {
    h.addCover({
      x: 150,
      y: 500,
      width: 300,
      height: 300,
      name: "Cover",
      ownerName: "Cover",
      pid: 10,
      windowNumber: 8,
      ownLabel: null,
    });
  }
  await h.advance(7000);

  expect(h.timeline).toEqual([
    "hold",
    "vanish",
    "abort-travel",
    "release",
    "drop",
    "move 714,680",
    "appear",
    "vanish",
    "move 50,680",
    "appear",
    "hold-off",
  ]);
  expect(h.sitAttempts()).toBe(fault === "blocked" ? 1 : 0);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([50, 680]);
  expect(h.isSeated()).toBe(false);
  expect(h.isHidden()).toBe(false);
  expect(h.x("settings")).toBe(1420);
  expect(h.done).toHaveLength(1);
});

it("a drag on the way back wins over her seat", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    seat: "window",
    sitHost: MUSIC_WINDOW,
    pet: { x: 50, y: 350, width: 300, height: 400 },
  });
  const started = h.push.kickSettings("settings");
  await h.flush();
  h.tick(STEP_MS);
  await h.flush();
  expect(await started).toBe(true);
  await h.flush();
  await h.advance(6900);
  h.deferVanish();
  await h.advance(100);
  expect(h.isHidden()).toBe(true);

  h.abort("drag");
  h.petFrame.x = 900;
  h.petFrame.y = 500;
  h.releaseVanish();
  await h.flush();

  expect(h.timeline).toEqual([
    "hold",
    "vanish",
    "abort-travel",
    "release",
    "drop",
    "move 714,680",
    "appear",
    "vanish",
    "appear",
    "hold-off",
  ]);
  expect(h.timeline).not.toContain("sit");
  expect([h.petFrame.x, h.petFrame.y]).toEqual([900, 500]);
  expect(h.isSeated()).toBe(false);
  expect(h.isHidden()).toBe(false);
  expect(h.done).toHaveLength(1);
});

it.each([
  "kick",
  "sit",
] as const)("ends on the floor, visible and free, when the hold suspends during the %s", async (when) => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    seat: "window",
    sitHost: MUSIC_WINDOW,
    pet: { x: 50, y: 350, width: 300, height: 400 },
    ...(when === "sit" ? { sitPending: true } : {}),
  });
  const started = h.push.kickSettings("settings");
  await h.flush();
  h.tick(STEP_MS);
  await h.flush();
  expect(await started).toBe(true);
  await h.flush();

  if (when === "kick") {
    await h.advance(500);
  } else {
    await h.advance(7000);
    expect(h.isHidden()).toBe(true);
  }

  h.setSuspended(true);
  await h.flush();

  expect(h.timeline).toEqual([
    "hold",
    "vanish",
    "abort-travel",
    "release",
    "drop",
    "move 714,680",
    "appear",
    "vanish",
    ...(when === "sit" ? ["move 50,350"] : []),
    "move 50,680",
    "appear",
    "hold-off",
  ]);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([50, 680]);
  expect(h.isHidden()).toBe(false);
  expect(h.isHeld()).toBe(false);
  expect(h.isSeated()).toBe(false);
  expect(h.x("settings")).toBe(when === "kick" ? 1000 : 1420);
  expect(h.done).toHaveLength(when === "kick" ? 0 : 1);
});

it.each([
  "walked",
  "vanished",
] as const)("a priority 70 motion is handed back to the baseline before the kick (%s)", async (route) => {
  const h = harness({
    targets: [{ label: "settings", listed: route === "walked" ? SETTINGS_FRAME : HIGH_SETTINGS }],
  });
  h.takeOver("stretch");
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();

  expect(h.played).toEqual([
    { id: "stretch", mirror: false },
    ...(route === "walked"
      ? [
          { id: "walk", mirror: false },
          { id: "idle", mirror: false },
        ]
      : []),
    { id: "window_kick", mirror: true },
  ]);
  await h.advance(2000);
  expect(h.x("settings")).toBe(1420);
  await h.advance(5200);
  expect(h.done).toHaveLength(1);
});

it("a target that closes before contact ends the run at once without kicking the air", async () => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  await h.advance(1100);

  // Settings closes before the contact frame (1.2 s).
  h.target("settings").gone = true;
  await h.advance(200);
  await h.flush();

  // The run ended at contact, not at the end of the clip.
  expect(h.isHeld()).toBe(false);
  expect(h.releasedFaces).toEqual(["angry"]);
  expect(h.hitTestMoves.at(-1)).toBe(false);
  expect(h.x("settings")).toBe(1000);
  expect(h.written("settings")).toEqual([]);
  expect(h.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_kick", mirror: true },
    { id: "idle", mirror: false },
  ]);
  await h.advance(6000);
  expect(h.done).toEqual([]);
});

it("refuses a start while a run is active and lets the active run finish", async () => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();

  // Another run cannot start while this one is in flight.
  expect(await h.push.kickSettings("settings")).toBe(false);
  expect(await h.push.pushNearby("push")).toBe(false);

  await h.advance(2000);
  expect(h.x("settings")).toBe(1420);
  await h.advance(5200);
  expect(h.done).toHaveLength(1);
});

it("dispose in the middle of a run ends it released and reports nothing", async () => {
  const h = harness({ targets: [{ label: "settings", listed: SETTINGS_FRAME }] });
  expect(await h.push.kickSettings("settings")).toBe(true);
  await h.flush();
  await h.advance(500);

  h.push.dispose();
  await h.flush();

  expect(h.isHeld()).toBe(false);
  expect(h.releasedFaces).toEqual(["angry"]);
  expect(h.hitTestMoves.at(-1)).toBe(false);
  expect(h.played).toEqual([
    { id: "walk", mirror: false },
    { id: "idle", mirror: false },
    { id: "window_kick", mirror: true },
    { id: "idle", mirror: false },
  ]);
  await h.advance(8000);
  expect(h.x("settings")).toBe(1000);
  expect(h.done).toEqual([]);
  expect(await h.push.kickSettings("settings")).toBe(false);
});

it("a kick that fails after the claim answers false only once she is let go and visible", async () => {
  const h = harness({
    targets: [{ label: "settings", listed: SETTINGS_FRAME }],
    seat: "window",
    pet: { x: 500, y: 480, width: 300, height: 400 },
  });
  let answered: {
    value: boolean;
    held: boolean;
    hidden: boolean;
    last: string | undefined;
  } | null = null;
  const started = h.push.kickSettings("settings");
  void started.then((value) => {
    answered = {
      value,
      held: h.isHeld(),
      hidden: h.isHidden(),
      last: h.timeline.at(-1),
    };
  });
  await h.flush();

  // She vanished for the seat and is held; the second look now finds no room.
  expect(h.timeline).toEqual(["hold", "vanish", "abort-travel", "release"]);
  h.unlist("settings");
  h.tick(STEP_MS);
  await h.flush();

  expect(answered).toEqual({ value: false, held: false, hidden: false, last: "hold-off" });
  expect(h.timeline).toEqual([
    "hold",
    "vanish",
    "abort-travel",
    "release",
    "drop",
    "appear",
    "hold-off",
  ]);
  expect(h.isHidden()).toBe(false);
  expect([h.petFrame.x, h.petFrame.y]).toEqual([500, 680]);
  expect(h.isHeld()).toBe(false);
  expect(h.done).toEqual([]);
});
