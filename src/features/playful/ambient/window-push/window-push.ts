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
import type {
  PlacementOptions,
  PlacementRequest,
  PlacementResult,
} from "../../../../io/window/geometry/perch";
import type { ScreenMonitor, ScreenWindow } from "../../../../io/window/geometry/screen-geometry";
import { createLogger } from "../../../../logger";
import type { FaceLease, Renderer } from "../../../../renderer";
import { type ChainClip, playClips } from "./clip-chain";
import { type ContactOutcome, contactAt } from "./contact";
import { findTarget, type PushTargetWindow } from "./find-target";
import { pushWindowOf } from "./own-window";
import type { PushClip } from "./plan";
import { createReachPlace } from "./reach-place";

export type { PushTargetWindow } from "./find-target";

const log = createLogger("window-push");

export type WindowPushCause = "settings_opened" | "idle";

export interface WindowPushReacted {
  face?: EmotionId;
  motion?: string;
}

export interface WindowPushDone {
  windowLabel: string;
  clip: PushClip;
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
  pushNearby(clip: PushClip): Promise<boolean>;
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
    /** The window she sits on and who owns the seat, or null. */
    armedSit(): { windowNumber: number; origin: "commit" | "adopt" } | null;
    /** Places her on a named window through the drop placement. */
    placeOn(request: PlacementRequest, opts?: PlacementOptions): Promise<PlacementResult>;
    /** Cancels the loops in flight, as a drag start does. */
    cancel(): void;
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
  targets(): readonly string[];
  renderer: Pick<
    Renderer,
    | "onTick"
    | "playMotion"
    | "onMotionChange"
    | "getCurrentMotionTime"
    | "getMotionDuration"
    | "getPxPerMetre"
    | "isPerched"
    | "isSeated"
    | "showFace"
    | "showReactionMark"
    | "vanish"
    | "appear"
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
function chainClips(clip: PushClip, side: "left" | "right", wide: boolean): ChainClip[] {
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
  clip: PushClip;
  cause: WindowPushCause;
  moved: number;
  /** Why the window stayed, or the abort reason, when it did not move. */
  reason: string | null;
  reacted: WindowPushReacted;
  now: number;
  listeners: ReadonlySet<(done: WindowPushDone) => void>;
}): WindowPushLast | null {
  const { label, clip, cause, moved, reason, reacted, now, listeners } = args;
  log.info("window_push_end", {
    window: label,
    clip,
    cause,
    moved: Math.round(moved),
    ...(moved === 0 ? { reason: reason ?? "still" } : {}),
  });
  if (moved === 0) return null;
  const window = pushWindowOf(label);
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
  const targetDeps = {
    listWindows: deps.listWindows,
    windowByLabel: deps.windowByLabel,
    frame: deps.frame,
    footprint: deps.footprint,
    walk: deps.walk,
    targets: deps.targets,
    pxPerMetre: () => deps.renderer.getPxPerMetre(),
  };

  async function run(
    abort: AbortController,
    clip: PushClip,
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
    let claimed = false;
    let logged = false;
    let moved = 0;
    let faceLease: FaceLease | null = null;
    let stillReason: string | null = null;
    let offGuard: (() => void) | null = null;
    let offHold: (() => void) | null = null;
    /** The mover that grabbed her, apart from the first abort reason the signal keeps. */
    let takenBy: "drag" | "agent" | null = null;
    const reacted: WindowPushReacted = {};
    const place = createReachPlace({
      frame: deps.frame,
      walker: deps.walker,
      renderer: deps.renderer,
      hitTest: deps.hitTest,
      dropToFloor: () => deps.locomotion.drop({ place: true }),
      armedSit: () => deps.locomotion.armedSit(),
      listWindows: deps.listWindows,
      placeOn: (request, opts) => deps.locomotion.placeOn(request, opts),
      suspended: () => deps.hold.suspended(),
    });
    try {
      // A first look only answers whether there is a target with room: her seated offsets are stale.
      const first = await findTarget(targetDeps, { clip, idle, onlyLabel });
      if (signal.aborted || !first) {
        return;
      }
      // A held seat, window sit or peek: vanish first, so the floor placement is unseen.
      const held = deps.peek.active() || deps.renderer.isSeated();
      claimed = true;
      deps.locomotion.hold("window-push", true, {
        endsOnDrag: true,
        onAbort: (by) => {
          takenBy = by;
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
        // A suspension ends the run at once; cancel also drops a sit in flight.
        deps.locomotion.cancel();
        if (!signal.aborted) abort.abort("suspended");
      });
      if (deps.hold.suspended()) abort.abort("suspended");
      // She vanishes first, then a seat or a peek lets her go and the first clip waits for it.
      if (held) await place.vanishHeld();
      if (deps.peek.active()) await deps.peek.exit();
      await deps.locomotion.abortTravel();
      deps.locomotion.release();
      if (signal.aborted) {
        return;
      }
      if (!(await awaitPostureFree(deps.renderer, now, signal)) || signal.aborted) {
        if (!signal.aborted) abort.abort("posture_held");
        return;
      }
      // She stands now: place her on the floor below where she sat, then plan again on it.
      if (held) {
        await place.placeHome();
        if (signal.aborted) return;
      }
      const planned = await findTarget(targetDeps, { clip, idle, onlyLabel });
      if (signal.aborted) return;
      if (!planned) {
        abort.abort("off_place");
        return;
      }
      label = planned.label;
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
      const fresh = await findTarget(targetDeps, { clip, idle, onlyLabel: label });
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
      // Hand the body to the baseline, so a motion that outranks the clip cannot hold it.
      deps.renderer.playMotion(null);
      const contact: { work: Promise<ContactOutcome> | null } = { work: null };
      const result = await playClips({
        renderer: deps.renderer,
        clips: chainClips(clip, plan.side, wide),
        signal,
        onContact: () => {
          contact.work = contactAt({
            target,
            idle,
            primaryButtonDown: deps.primaryButtonDown,
            travel: plan.endX - plan.window.x,
            now,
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
      const pendingContact = contact.work;
      if (pendingContact) {
        const outcome = await pendingContact;
        if (outcome.stillReason !== null) stillReason ??= outcome.stillReason;
        if (outcome.slide) moved = (await outcome.slide).moved;
      }
    } catch (err) {
      if (!signal.aborted) {
        log.warn("window_push_failed", { window: label || null, clip, error: String(err) });
      }
    } finally {
      offGuard?.();
      faceLease?.release();
      await place.back(() => takenBy !== null);
      offHold?.();
      if (claimed) {
        deps.hitTest.setMoving(false);
        deps.locomotion.hold("window-push", false);
      }
      if (logged) {
        const next = reportDone({
          label,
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

  function start(clip: PushClip, cause: WindowPushCause, onlyLabel?: string): Promise<boolean> {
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
