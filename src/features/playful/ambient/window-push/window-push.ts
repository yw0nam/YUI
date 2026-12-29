/** Window push: she kicks or pushes one of YUI's own windows aside. */

import type { HoldOptions } from "../../../../ambient/locomotion/hold/holds";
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
import { findTarget, type PushTargetWindow } from "./find-target";
import type { PushClip } from "./plan";
import { createReachPlace } from "./reach-place";
import { slideWindow } from "./slide";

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
    | "showFace"
    | "showReactionMark"
    | "hideReactionMark"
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
/** How long a released seat may take to let go of her posture before the push gives up. */
const POSTURE_WAIT_MS = 1000;
/** After she arrives beside the window, a fresh plan further than this gives up. */
const PLACE_TOLERANCE_PT = 24;

/** The body-fact window name of an own window label, or null outside the push's own windows. */
function pushWindowOf(label: string): WindowPushWindow | null {
  if (label === "threads") return "Threads";
  if (label === "settings" || label.startsWith("settings-")) return "Settings";
  return null;
}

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
  return new Promise<boolean>((resolve) => {
    const until = now() + POSTURE_WAIT_MS;
    let off: () => void = () => {};
    const finish = (cleared: boolean): void => {
      off();
      signal.removeEventListener("abort", onAbort);
      resolve(cleared && !signal.aborted);
    };
    const onAbort = (): void => finish(false);
    signal.addEventListener("abort", onAbort, { once: true });
    off = renderer.onTick(() => {
      if (signal.aborted) return finish(false);
      if (!renderer.isPerched() || now() >= until) finish(!renderer.isPerched());
    });
  });
}

/** Why the window stays at contact, or null when she may slide it: the user has it. */
async function contactBlock(
  target: PushTargetWindow,
  idle: boolean,
  primaryButtonDown: () => Promise<boolean>,
): Promise<string | null> {
  const [focused, fullscreen, button] = await Promise.all([
    idle ? target.isFocused() : Promise.resolve(false),
    target.isFullscreen(),
    primaryButtonDown(),
  ]);
  if (focused) return "focused";
  if (fullscreen) return "fullscreen";
  if (button) return "button";
  return null;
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
    let label: string | null = null;
    let started = false;
    let logged = false;
    let moved = 0;
    let faceLease: FaceLease | null = null;
    let stillReason: string | null = null;
    let marked = false;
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
    });
    try {
      // A first look only answers whether there is a target with room: her seated offsets are stale.
      const first = await findTarget(targetDeps, { clip, idle, onlyLabel });
      if (signal.aborted || !first) {
        answerStarted(false);
        return;
      }
      started = true;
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
        if (!signal.aborted && deps.hold.suspended()) abort.abort("suspended");
      });
      if (deps.hold.suspended()) abort.abort("suspended");
      // A seat or a peek lets her go before the push starts, and the first clip waits for it.
      if (deps.peek.active()) await deps.peek.exit();
      await deps.locomotion.abortTravel();
      deps.locomotion.release();
      if (signal.aborted) {
        answerStarted(false);
        return;
      }
      if (!(await awaitPostureFree(deps.renderer, now, signal)) || signal.aborted) {
        if (!signal.aborted) abort.abort("posture_held");
        answerStarted(false);
        return;
      }
      // She stands now: put her on the floor below where she sat, then plan again and travel on it.
      await deps.locomotion.drop({ place: true });
      if (signal.aborted) {
        answerStarted(false);
        return;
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

      // Walk, or vanish for a Settings kick, to the place beside the window.
      const reached = await place.go(planned.plan, cause === "settings_opened", abort);
      if (signal.aborted) return;
      if (reached === "unreachable") {
        abort.abort("unreachable");
        return;
      }
      if (reached !== "arrived") {
        abort.abort("walk_lost");
        return;
      }

      // Plan again on fresh frames; further than the tolerance from where she stands gives up.
      const fresh = await findTarget(targetDeps, { clip, idle, onlyLabel: label });
      if (signal.aborted) return;
      const current = await deps.frame.frameWindow().frame();
      if (
        signal.aborted ||
        !fresh ||
        Math.hypot(fresh.plan.standX - current.x, fresh.plan.standY - current.y) >
          PLACE_TOLERANCE_PT
      ) {
        abort.abort("off_place");
        return;
      }
      const plan = fresh.plan;
      const target = fresh.target;

      // A kick shows her angry face and mark, held until the clip ends.
      if (clip === "kick") {
        faceLease = deps.renderer.showFace({ id: "angry" });
        if (faceLease) reacted.face = "angry";
        deps.renderer.showReactionMark("anger");
        marked = true;
      }

      // Play the clips; at the contact frame, slide the window if the user has not got it.
      const contact: {
        work: Promise<void> | null;
        slide: Promise<{ moved: number }> | null;
      } = { work: null, slide: null };
      const atContact = async (): Promise<void> => {
        if (signal.aborted) return;
        let blocked: string | null;
        try {
          blocked = await contactBlock(target, idle, deps.primaryButtonDown);
        } catch {
          // The target closed before the contact.
          abort.abort("target_gone");
          return;
        }
        if (blocked !== null) {
          stillReason ??= blocked;
          return;
        }
        if (signal.aborted) return;
        contact.slide = slideWindow({
          window: target,
          travel: plan.endX - plan.window.x,
          now,
          buttonDown: () => deps.primaryButtonDown(),
          signal,
          onTick: (cb) => deps.renderer.onTick(cb),
        });
      };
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
      const result = await playClips({
        renderer: deps.renderer,
        clips: chainClips(clip, plan.side, wide),
        signal,
        onContact: () => {
          contact.work = atContact();
        },
        onMark: () => {
          deps.renderer.showReactionMark("sweat");
          marked = true;
        },
      });
      if (result.played !== null) reacted.motion = result.played;
      if (result.end !== "finished" && !signal.aborted) abort.abort("lost_clip");
      if (contact.work) await contact.work;
      if (contact.slide) moved = (await contact.slide).moved;
    } catch (err) {
      answerStarted(false);
      if (!signal.aborted)
        log.warn("window_push_failed", { window: label, clip, error: String(err) });
    } finally {
      answerStarted(false);
      offGuard?.();
      offHold?.();
      offGuard = null;
      offHold = null;
      faceLease?.release();
      faceLease = null;
      if (marked) {
        marked = false;
        deps.renderer.hideReactionMark();
      }
      await place.back(() => takenBy !== null);
      if (started) {
        deps.hitTest.setMoving(false);
        deps.locomotion.hold("window-push", false);
      }
      if (logged) {
        log.info("window_push_end", {
          window: label,
          clip,
          cause,
          moved: Math.round(moved),
          ...(moved === 0
            ? { reason: signal.aborted ? reasonOf(signal) : (stillReason ?? "still") }
            : {}),
        });
      }
      if (logged && moved !== 0 && !disposed) {
        if (cause === "idle") {
          const named = pushWindowOf(label as string);
          if (named) lastPushValue = { window: named, action: clip, since: now() };
        }
        const done: WindowPushDone = {
          windowLabel: label as string,
          clip,
          cause,
          reacted: { ...reacted },
        };
        for (const cb of [...doneListeners]) {
          try {
            cb(done);
          } catch (err) {
            log.warn("window_push_listener_failed", { error: String(err) });
          }
        }
      }
      if (active === abort) active = null;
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
