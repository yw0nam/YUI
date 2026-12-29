/** Window push: she kicks or pushes one of YUI's own windows aside. */

import type { HoldOptions } from "../../../../ambient/locomotion/hold/holds";
import type { WalkConfig } from "../../../../config/validators/avatar/types";
import type {
  EmotionId,
  ScreenRect,
  WindowPushAction,
  WindowPushWindow,
  WindowRect,
} from "../../../../contract";
import type { ReadFootprint } from "../../../../io/window/geometry/footprint";
import type { ScreenMonitor, ScreenWindow } from "../../../../io/window/geometry/screen-geometry";
import { createLogger } from "../../../../logger";
import type { FaceLease, Renderer } from "../../../../renderer";
import { type ChainClip, playClips } from "./clip-chain";
import { findTarget, type Plan, type PushTargetWindow } from "./find-target";
import type { PushClip } from "./plan";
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
  };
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
/** The clips are authored at 30 fps. */
const FPS = 30;
/** The kick's impact is frame 36 of `window_kick`. */
const KICK_CONTACT_S = 36 / FPS;
/** After she arrives beside the window, a fresh plan further than this gives up. */
const PLACE_TOLERANCE_PT = 24;

/** The reason an aborted signal carries in the end log. */
function reasonOf(signal: AbortSignal): string {
  return typeof signal.reason === "string" ? signal.reason : "cancelled";
}

function kickClip(plan: Plan): ChainClip {
  return { id: KICK_MOTION, mirror: plan.side === "left", contactS: KICK_CONTACT_S };
}

export function createWindowPush(deps: WindowPushDeps): WindowPush {
  const now = deps.now ?? Date.now;
  let disposed = false;
  /** The one run's abort controller, null between runs. */
  let active: AbortController | null = null;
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

  async function walkTo(standX: number, signal: AbortSignal): Promise<"arrived" | "lost"> {
    if (signal.aborted) return "lost";
    const cancel = (): void => deps.walker.cancel();
    signal.addEventListener("abort", cancel, { once: true });
    try {
      const outcome = await deps.walker.walkTo(standX, () => {
        if (!signal.aborted) deps.hitTest.setMoving(true);
      });
      if (signal.aborted) return "lost";
      return outcome;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  }

  async function run(
    abort: AbortController,
    clip: PushClip,
    cause: WindowPushCause,
    onlyLabel: string | undefined,
    resolveStarted: (started: boolean) => void,
  ): Promise<void> {
    const { signal } = abort;
    let label: string | null = null;
    let started = false;
    let moved = 0;
    let faceLease: FaceLease | null = null;
    const reacted: WindowPushReacted = {};
    /** Her window frame where she stood before she vanished to reach the window. */
    let home: ScreenRect | null = null;
    /** Her window sits at the place she vanished to and must go back to `home`. */
    let away = false;
    /** Why the window stayed at contact, when the user had it. */
    let stillReason: string | null = null;
    let marked = false;
    /** Her canvas is faded out by a vanish no appear has undone yet. */
    let hidden = false;
    try {
      const plan = await findTarget(targetDeps, { clip, idle: cause === "idle", onlyLabel });
      if (signal.aborted || disposed || !plan) {
        resolveStarted(false);
        return;
      }
      label = plan.window.ownLabel;
      if (label === null) {
        resolveStarted(false);
        return;
      }
      const target = await deps.windowByLabel(label);
      if (signal.aborted || disposed || !target) {
        resolveStarted(false);
        return;
      }
      started = true;
      deps.locomotion.hold("window-push", true, {
        endsOnDrag: true,
        onAbort: (by) => abort.abort(by),
      });
      log.info("window_push_start", { window: label, clip, cause });
      resolveStarted(true);

      if (plan.walk) {
        const walked = await walkTo(plan.standX, signal);
        if (signal.aborted) return;
        if (walked !== "arrived") {
          abort.abort("walk_lost");
          return;
        }
      } else {
        if (cause !== "settings_opened") {
          abort.abort("unreachable");
          return;
        }
        home = await deps.frame.frameWindow().frame();
        if (signal.aborted) return;
        deps.hitTest.setMoving(true);
        hidden = true;
        await deps.renderer.vanish();
        if (signal.aborted) return;
        await deps.frame.frameWindow().moveTo(plan.standX, plan.standY);
        away = true;
        if (signal.aborted) return;
        hidden = false;
        await deps.renderer.appear();
        if (signal.aborted) return;
      }
      // Plan again on fresh frames; further than the tolerance from where she stands gives up.
      const fresh = await findTarget(targetDeps, {
        clip,
        idle: cause === "idle",
        onlyLabel: label,
      });
      if (signal.aborted) return;
      const current = await deps.frame.frameWindow().frame();
      if (
        signal.aborted ||
        !fresh ||
        Math.hypot(fresh.standX - current.x, fresh.standY - current.y) > PLACE_TOLERANCE_PT
      ) {
        abort.abort("off_place");
        return;
      }
      const freshLabel = fresh.window.ownLabel;
      const freshTarget = freshLabel === null ? null : await deps.windowByLabel(freshLabel);
      if (signal.aborted) return;
      if (!freshTarget) {
        abort.abort("target_gone");
        return;
      }
      faceLease = deps.renderer.showFace({ id: "angry" });
      if (faceLease) reacted.face = "angry";
      deps.renderer.showReactionMark("anger");
      marked = true;

      const contact: {
        work: Promise<void> | null;
        slide: Promise<{ moved: number }> | null;
      } = { work: null, slide: null };
      const atContact = async (): Promise<void> => {
        if (signal.aborted) return;
        if (cause === "idle" && (await freshTarget.isFocused())) {
          stillReason ??= "focused";
          return;
        }
        if (await freshTarget.isFullscreen()) {
          stillReason ??= "fullscreen";
          return;
        }
        if (await deps.primaryButtonDown()) {
          stillReason ??= "button";
          return;
        }
        if (signal.aborted) return;
        contact.slide = slideWindow({
          window: freshTarget,
          travel: fresh.endX - fresh.window.x,
          now,
          buttonDown: () => deps.primaryButtonDown(),
          signal,
          onTick: (cb) => deps.renderer.onTick(cb),
        });
      };
      const result = await playClips({
        renderer: deps.renderer,
        clips: [kickClip(fresh)],
        signal,
        onContact: () => {
          contact.work = atContact();
        },
      });
      if (result.played !== null) reacted.motion = result.played;
      if (result.end !== "finished" && !signal.aborted) abort.abort("lost_clip");
      if (contact.work) await contact.work;
      if (contact.slide) moved = (await contact.slide).moved;
    } catch (err) {
      if (!started) resolveStarted(false);
      if (!signal.aborted)
        log.warn("window_push_failed", { window: label, clip, error: String(err) });
    } finally {
      faceLease?.release();
      faceLease = null;
      if (marked) {
        marked = false;
        deps.renderer.hideReactionMark();
      }
      const mover = signal.aborted && (signal.reason === "drag" || signal.reason === "agent");
      if (away && home !== null && !mover) {
        try {
          if (!hidden) {
            hidden = true;
            await deps.renderer.vanish();
          }
          await deps.frame.frameWindow().moveTo(home.x, home.y);
          away = false;
          hidden = false;
          await deps.renderer.appear();
        } catch (err) {
          log.warn("window_push_return_failed", { error: String(err) });
        }
      }
      if (hidden) {
        hidden = false;
        try {
          await deps.renderer.appear();
        } catch (err) {
          log.warn("window_push_show_failed", { error: String(err) });
        }
      }
      if (started) {
        deps.hitTest.setMoving(false);
        deps.locomotion.hold("window-push", false);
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
      if (started && moved !== 0 && !disposed) {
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
    lastPush: () => null,
    dispose() {
      if (disposed) return;
      disposed = true;
      active?.abort("disposed");
      doneListeners.clear();
    },
  };
}
