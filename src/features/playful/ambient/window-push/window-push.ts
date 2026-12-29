/** Window push: she kicks or pushes one of YUI's own windows aside. */

import type { HoldOptions } from "../../../../ambient/locomotion/hold/holds";
import { createPostureWait } from "../../../../ambient/locomotion/posture-wait";
import type { WalkConfig } from "../../../../config/validators/avatar/types";
import type {
  EmotionId,
  WindowPushAction,
  WindowPushWindow,
  WindowRect,
} from "../../../../contract";
import type { ReadFootprint } from "../../../../io/window/geometry/footprint";
import type { ScreenMonitor, ScreenWindow } from "../../../../io/window/geometry/screen-geometry";
import { createLogger } from "../../../../logger";
import type { FaceLease, Renderer } from "../../../../renderer";
import { type ChainClip, playClips } from "./clip-chain";
import {
  type ForeignWindowCheck,
  findTarget,
  type PushTargetId,
  type PushTargetWindow,
} from "./find-target";
import { createForeignWindow } from "./foreign-window";
import { createReachPlace } from "./reach-place";
import { type SlideResult, slideWindow } from "./slide";

export type { PushTargetWindow } from "./find-target";

const log = createLogger("window-push");

export type WindowPushCause = "settings_opened" | "idle";

/** Whether the OS lets YUI move other apps' windows. */
export type WindowMovePermission = "granted" | "denied" | "not_needed";

/** Foreign-app windows and the native commands the idle push asks about them. */
export interface OtherAppsDeps {
  /** The device-wide switch, read at each look. */
  enabled(): boolean;
  /** Whether the app is on the Excluded apps list, read at each look. */
  excluded(app: string): boolean;
  /** Read once per idle push, only while the switch is on. */
  permission(): Promise<WindowMovePermission>;
  check(pid: number, windowNumber: number): Promise<ForeignWindowCheck>;
  /** True when written, false when the app was busy. Rejects when refused or gone. */
  move(pid: number, windowNumber: number, x: number): Promise<boolean>;
  /** The window's current frame in screen points, or null when it is gone. */
  bounds(windowNumber: number): Promise<WindowRect | null>;
}

export interface WindowPushReacted {
  face?: EmotionId;
  motion?: string;
}

export interface WindowPushDone {
  windowLabel: string;
  clip: WindowPushAction;
  cause: WindowPushCause;
  /** What really played in the run: the face lease and the motion claim that started. */
  reacted: WindowPushReacted;
}

export interface WindowPushLast {
  window: WindowPushWindow;
  action: WindowPushAction;
  since: number;
}

export interface WindowPush {
  /** Kicks the Settings window `label` aside; true once she has started. */
  kickSettings(label: string): Promise<boolean>;
  /** Pushes or kicks the nearest target window at idle; true once she has started. */
  pushNearby(clip: WindowPushAction): Promise<boolean>;
  /** Called once after a push moved its window and her body has settled; returns its disposer. */
  onDone(cb: (done: WindowPushDone) => void): () => void;
  /** The last idle push and when it moved its window; null before one and for Settings openers. */
  lastPush(): WindowPushLast | null;
  dispose(): void;
}

export interface WindowPushDeps {
  listWindows(): Promise<readonly WindowRect[]>;
  windowByLabel(label: string): Promise<PushTargetWindow | null>;
  /** Whether the primary mouse button is down now. */
  primaryButtonDown(): Promise<boolean>;
  /** The OS cursor in screen points. */
  cursor: { point(fresh: boolean): Promise<{ x: number; y: number }> };
  frame: {
    frameWindow(): ScreenWindow;
    listMonitors(): Promise<ScreenMonitor[]>;
  };
  footprint: ReadFootprint;
  walk(): WalkConfig;
  /** Holds her still while the push runs; a drag or an agent move ends the hold. */
  locomotion: {
    hold(holder: "window-push", on: boolean, opts?: HoldOptions): void;
    abortTravel(): Promise<void>;
    release(): void;
    /** Places her window on the floor below where she stands, as at launch: no fall, no event. */
    drop(opts: { place: true }): Promise<void>;
    /** The window a seat is armed on, including one suspended for a stroll, or null. */
    armedSit(): { windowNumber: number } | null;
  };
  /** Leaves the side-peek she may hold. */
  peek: { active(): boolean; exit(): Promise<void> };
  /** The playful gate: Playful reactions off, DND, presentation or reduced motion ends the push. */
  gate: { etiquetteAllows(): boolean };
  /** Step aside or the screen lock suspends her; it ends the push too. */
  hold: { suspended(): boolean; subscribe(cb: () => void): () => void };
  walker: {
    walkTo(toX: number, onAccepted?: () => void): Promise<"arrived" | "lost">;
    cancel(): void;
  };
  targets: readonly string[];
  /** Foreign windows; absent for a bound character. */
  otherApps?: OtherAppsDeps;
  renderer: Pick<
    Renderer,
    | "onTick"
    | "playMotion"
    | "onMotionChange"
    | "getCurrentMotionTime"
    | "getPxPerMetre"
    | "isPerched"
    | "isSeated"
    | "showFace"
    | "showReactionMark"
    | "vanish"
    | "appear"
    | "cutPose"
  >;
  hitTest: { setMoving(moving: boolean): void };
  /** Wall clock in ms; defaults to Date.now. */
  now?: () => number;
}

const KICK_MOTION = "window_kick";
const PUSH_IN_MOTION = "window_push_in";
const PUSH_HEAVE_MOTION = "window_push_heave";
const PUSH_OUT_MOTION = "window_push_out";
/** The clips are authored at 30 fps. */
const FPS = 30;
/** The kick's impact is frame 36 of `window_kick`. */
const KICK_CONTACT_S = 36 / FPS;
/** Friction breaks at frame 19 of `window_push_out`. */
const PUSH_CONTACT_S = 19 / FPS;
/** Her brow wipe is frame 72 of `window_push_out`. */
const BROW_WIPE_S = 72 / FPS;
/** A window wider than this plays the heave between the brace and the shove. */
const HEAVE_WIDTH_PT = 900;
/** After she arrives beside the window, a fresh plan further than this gives up. */
const PLACE_TOLERANCE_PT = 24;

/** The reason an aborted signal carries in the end log. */
function reasonOf(signal: AbortSignal): string {
  return typeof signal.reason === "string" ? signal.reason : "cancelled";
}

/** The clips of one push, in order, with the side the window sits on mirrored. */
function chainClips(clip: WindowPushAction, side: "left" | "right", wide: boolean): ChainClip[] {
  const mirror = side === "left";
  if (clip === "kick") return [{ id: KICK_MOTION, mirror, contactS: KICK_CONTACT_S }];
  return [
    { id: PUSH_IN_MOTION, mirror },
    ...(wide ? [{ id: PUSH_HEAVE_MOTION, mirror }] : []),
    { id: PUSH_OUT_MOTION, mirror, contactS: PUSH_CONTACT_S, markS: BROW_WIPE_S },
  ];
}

/** Resolves true once the renderer holds no posture, false when a cancel or the deadline comes first. */
function awaitPostureFree(
  renderer: Pick<Renderer, "onTick" | "isPerched">,
  now: () => number,
  signal: AbortSignal,
): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  if (!renderer.isPerched()) return Promise.resolve(true);
  const wait = createPostureWait(renderer, now());
  const onAbort = (): void => wait.cancel();
  signal.addEventListener("abort", onAbort, { once: true });
  const off = renderer.onTick(() => wait.step(now()));
  return wait.promise.then((cleared) => {
    off();
    signal.removeEventListener("abort", onAbort);
    return cleared && !signal.aborted;
  });
}

/** Reports a settled run: the end log line, then lastPush and the done listeners when it moved. */
function reportDone(args: {
  label: string;
  /** The body-fact window name, or null outside the pushed windows. */
  fact: string | null;
  clip: WindowPushAction;
  cause: WindowPushCause;
  moved: number;
  /** Why the window stayed, or the abort reason, when it did not move. */
  reason: string | null;
  reacted: WindowPushReacted;
  now: number;
  listeners: ReadonlySet<(done: WindowPushDone) => void>;
}): WindowPushLast | null {
  const { label, fact, clip, cause, moved, reason, reacted, now, listeners } = args;
  log.info("window_push_end", {
    window: label,
    clip,
    cause,
    moved: Math.round(moved),
    ...(moved === 0 ? { reason: reason ?? "still" } : {}),
  });
  if (moved === 0) return null;
  const window = fact;
  const done: WindowPushDone = { windowLabel: label, clip, cause, reacted };
  for (const cb of [...listeners]) {
    try {
      cb(done);
    } catch (err) {
      log.warn("window_push_listener_failed", { error: String(err) });
    }
  }
  return cause === "idle" && window !== null ? { window, action: clip, since: now } : null;
}

export function createWindowPush(deps: WindowPushDeps): WindowPush {
  const now = deps.now ?? Date.now;
  let disposed = false;
  /** The one run's abort controller, null between runs. */
  let active: AbortController | null = null;
  let lastPushValue: WindowPushLast | null = null;
  const doneListeners = new Set<(done: WindowPushDone) => void>();
  const otherApps = deps.otherApps;
  const targetDeps = {
    listWindows: deps.listWindows,
    windowByLabel: deps.windowByLabel,
    ...(otherApps
      ? {
          foreign: {
            allowed: (app: string) => otherApps.enabled() && !otherApps.excluded(app),
            check: (pid: number, windowNumber: number) => otherApps.check(pid, windowNumber),
            window: (pid: number, windowNumber: number, app: string) =>
              createForeignWindow(otherApps, pid, windowNumber, app),
          },
        }
      : {}),
    frame: deps.frame,
    footprint: deps.footprint,
    walk: deps.walk,
    targets: deps.targets,
    pxPerMetre: () => deps.renderer.getPxPerMetre(),
  };

  async function run(
    abort: AbortController,
    clip: WindowPushAction,
    cause: WindowPushCause,
    onlyLabel: string | undefined,
    resolveStarted: (started: boolean) => void,
  ): Promise<void> {
    const { signal } = abort;
    const idle = cause === "idle";
    let answer: ((started: boolean) => void) | null = resolveStarted;
    const answerStarted = (value: boolean): void => {
      const fn = answer;
      answer = null;
      fn?.(value);
    };
    let label = "";
    let factWindow: string | null = null;
    let claimed = false;
    let logged = false;
    let moved = 0;
    let faceLease: FaceLease | null = null;
    let stillReason: string | null = null;
    let offGuard: (() => void) | null = null;
    let offHold: (() => void) | null = null;
    /** A drag or an agent move took her window, apart from the first abort reason the signal keeps. */
    let taken = false;
    const reacted: WindowPushReacted = {};
    const place = createReachPlace({
      frame: deps.frame,
      walker: deps.walker,
      renderer: deps.renderer,
      hitTest: deps.hitTest,
      drop: (opts) => deps.locomotion.drop(opts),
    });
    try {
      // The permission is read once per idle push, and only while the switch is on.
      let foreignAllowed = false;
      if (idle && otherApps?.enabled()) {
        const permission = await otherApps.permission().catch(() => "denied" as const);
        foreignAllowed = permission !== "denied";
      }
      // A first look only answers whether there is a target with room: her seated offsets are stale.
      const first = await findTarget(targetDeps, {
        clip,
        idle,
        ...(onlyLabel !== undefined ? { only: { kind: "own" as const, label: onlyLabel } } : {}),
        foreignAllowed,
      });
      if (signal.aborted || !first) {
        return;
      }
      // A held seat, window sit, peek or a seat suspended for a stroll: vanish first, so the floor placement is unseen.
      const held =
        deps.peek.active() || deps.renderer.isSeated() || deps.locomotion.armedSit() !== null;
      claimed = true;
      deps.locomotion.hold("window-push", true, {
        endsOnDrag: true,
        onAbort: (by) => {
          taken = true;
          abort.abort(by);
        },
      });
      // The gate closing or a suspension ends the run wherever it is; a suspension
      // suspends the frame loop at once, so it is watched by subscription.
      offGuard = deps.renderer.onTick(() => {
        if (signal.aborted) return;
        if (!deps.gate.etiquetteAllows()) abort.abort("gate");
      });
      offHold = deps.hold.subscribe(() => {
        if (!deps.hold.suspended()) return;
        if (!signal.aborted) abort.abort("suspended");
      });
      if (deps.hold.suspended()) {
        abort.abort("suspended");
        return;
      }
      // She vanishes first, then a seat or a peek lets her go and the first clip waits for it.
      if (held) await place.vanishHeld();
      if (taken) return;
      await deps.locomotion.abortTravel();
      if (taken) return;
      deps.locomotion.release();
      if (deps.peek.active()) await deps.peek.exit();
      if (signal.aborted) {
        return;
      }
      if (!(await awaitPostureFree(deps.renderer, now, signal)) || signal.aborted) {
        return;
      }
      // She stands now: place her on the floor below where she sat, then plan again on it.
      if (held) {
        await place.placeOnFloor();
        if (signal.aborted) return;
      }
      const planned = await findTarget(targetDeps, {
        clip,
        idle,
        ...(onlyLabel !== undefined ? { only: { kind: "own" as const, label: onlyLabel } } : {}),
        foreignAllowed,
      });
      if (signal.aborted) return;
      if (!planned) return;
      label = planned.label;
      factWindow = planned.fact;
      const targetId: PushTargetId = planned.id;
      log.info("window_push_start", { window: label, clip, cause });
      logged = true;
      answerStarted(true);

      // Walk, or vanish, to the place beside the window.
      const reached = await place.go(planned.plan, abort);
      if (signal.aborted) return;
      if (reached !== "arrived") {
        abort.abort("walk_lost");
        return;
      }

      // Plan again on fresh frames; further than the tolerance from where she stands gives up.
      const fresh = await findTarget(targetDeps, {
        clip,
        idle,
        only: targetId,
        foreignAllowed,
      });
      if (signal.aborted) return;
      const current = await deps.frame.frameWindow().frame();
      if (
        !fresh ||
        Math.hypot(fresh.plan.standX - current.x, fresh.plan.standY - current.y) >
          PLACE_TOLERANCE_PT
      ) {
        abort.abort("off_place");
        return;
      }
      const plan = fresh.plan;
      const target = fresh.target;

      // A kick shows her angry face until the clip ends; its anger mark leaves on its own.
      if (clip === "kick") {
        faceLease = deps.renderer.showFace({ id: "angry" });
        if (faceLease) reacted.face = "angry";
        deps.renderer.showReactionMark("anger");
      }

      // Play the clips; at the contact frame, slide the window if the user has not got it.
      let wide = false;
      if (clip === "push") {
        try {
          wide = (await target.frame()).width > HEAVE_WIDTH_PT;
        } catch {
          abort.abort("target_gone");
          return;
        }
      }
      if (signal.aborted) return;
      const contact: { slide: Promise<SlideResult> | null } = { slide: null };
      const result = await playClips({
        renderer: deps.renderer,
        clips: chainClips(clip, plan.side, wide),
        signal,
        onContact: () => {
          contact.slide = slideWindow({
            window: target,
            idle,
            travel: plan.endX - plan.window.x,
            now,
            buttonDown: deps.primaryButtonDown,
            cursor: deps.cursor,
            abort,
            onTick: (cb) => deps.renderer.onTick(cb),
          });
        },
        onMark: () => {
          deps.renderer.showReactionMark("sweat");
        },
      });
      if (result.played !== null) reacted.motion = result.played;
      if (result.end !== "finished" && !signal.aborted) abort.abort("lost_clip");
      if (contact.slide !== null) {
        const outcome = await contact.slide;
        if (outcome.stillReason !== null) stillReason ??= outcome.stillReason;
        moved = outcome.moved;
      }
    } catch (err) {
      if (!signal.aborted) {
        log.warn("window_push_failed", { window: label || null, clip, error: String(err) });
      }
    } finally {
      offGuard?.();
      faceLease?.release();
      if (claimed) await place.finish(() => taken);
      offHold?.();
      if (claimed) {
        deps.hitTest.setMoving(false);
        deps.locomotion.hold("window-push", false);
      }
      if (logged) {
        const next = reportDone({
          label,
          fact: factWindow,
          clip,
          cause,
          moved,
          reason: signal.aborted ? reasonOf(signal) : stillReason,
          reacted: { ...reacted },
          now: now(),
          listeners: doneListeners,
        });
        if (next) lastPushValue = next;
      }
      if (active === abort) active = null;
      answerStarted(false);
    }
  }

  function start(
    clip: WindowPushAction,
    cause: WindowPushCause,
    onlyLabel?: string,
  ): Promise<boolean> {
    if (disposed || active !== null) return Promise.resolve(false);
    const abort = new AbortController();
    active = abort;
    return new Promise<boolean>((resolveStarted) => {
      void run(abort, clip, cause, onlyLabel, resolveStarted);
    });
  }

  return {
    kickSettings: (label) => start("kick", "settings_opened", label),
    pushNearby: (clip) => start(clip, "idle"),
    onDone(cb) {
      doneListeners.add(cb);
      return () => {
        doneListeners.delete(cb);
      };
    },
    lastPush: () => lastPushValue,
    dispose() {
      if (disposed) return;
      disposed = true;
      active?.abort("disposed");
      doneListeners.clear();
    },
  };
}
