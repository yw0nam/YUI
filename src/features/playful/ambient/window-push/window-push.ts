/** Window push: she kicks or pushes one of YUI's own windows aside. */

import type { HoldOptions } from "../../../../ambient/locomotion/hold/holds";
import { usableFloorSegments } from "../../../../ambient/locomotion/walk/walker";
import type { WalkConfig } from "../../../../config/validators/avatar/types";
import type {
  EmotionId,
  WindowPushAction,
  WindowPushWindow,
  WindowRect,
} from "../../../../contract";
import type { ReadFootprint } from "../../../../io/window/geometry/footprint";
import {
  floorPx,
  monitorUnderFeet,
  type ScreenMonitor,
  type ScreenWindow,
} from "../../../../io/window/geometry/screen-geometry";
import { createLogger } from "../../../../logger";
import type { FaceLease, MotionClaim, Renderer } from "../../../../renderer";
import {
  CONTACT_HEIGHTS,
  type PlanPushResult,
  type PushClip,
  planPush,
  type WalkableSegment,
} from "./plan";
import { type SlideResult, slideWindow } from "./slide";

const log = createLogger("window-push");

/** One target window: its real outer frame and whether the user is using it. */
export interface PushTargetWindow extends Pick<ScreenWindow, "frame" | "moveTo"> {
  isFocused(): Promise<boolean>;
  isFullscreen(): Promise<boolean>;
}

export type WindowPushCause = "settings_opened" | "idle";

export interface WindowPushDone {
  windowLabel: string;
  clip: PushClip;
  cause: WindowPushCause;
}

export interface WindowPushReacted {
  face?: EmotionId;
  motion?: string;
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
  /** What really played in the last run: the face lease and the motion claim that started. */
  reacted: WindowPushReacted;
  /** The last idle push and when it moved its window; null before one and for Settings openers. */
  lastPush(): WindowPushLast | null;
  dispose(): void;
}

export interface WindowPushDeps {
  /** The OS window list front to back, YUI's own windows named. */
  listWindows(): Promise<readonly WindowRect[]>;
  /** A target window by its Tauri label, or null when it is gone. */
  windowByLabel(label: string): Promise<PushTargetWindow | null>;
  /** Whether the primary mouse button is down now. */
  primaryButtonDown(): Promise<boolean>;
  /** Her window and the monitors, as the Settings visit reads them. */
  frame: {
    frameWindow(): ScreenWindow;
    listMonitors(): Promise<ScreenMonitor[]>;
  };
  /** Her feet and body box in screen points. */
  footprint: ReadFootprint;
  /** Her walk tuning: the floor tolerance and the least walkable segment. */
  walk(): WalkConfig;
  /** Holds her still, waits out a travel and lets a seat or a peek go. */
  locomotion: {
    hold(holder: "window-push", on: boolean, opts?: HoldOptions): void;
    abortTravel(): Promise<void>;
    release(): void;
  };
  /** The directed walk to a window x. */
  walker: {
    walkTo(toX: number, onAccepted?: () => void): Promise<"arrived" | "lost">;
    cancel(): void;
  };
  /** Leaves the side-peek she may hold. */
  peek: { active(): boolean; exit(): Promise<void> };
  /** The playful gate: Playful reactions off, DND, presentation or reduced motion ends the push. */
  gate: { etiquetteAllows(): boolean };
  /** Step aside or the screen lock suspends her; it ends the push too. */
  hold: { suspended(): boolean };
  /** The own labels this window may push (main: settings, threads; bound: settings-<id>). */
  targets(): readonly string[];
  renderer: Pick<
    Renderer,
    | "onTick"
    | "playMotion"
    | "onMotionChange"
    | "getCurrentMotionTime"
    | "getMotionDuration"
    | "isPerched"
    | "getPxPerMetre"
    | "showFace"
    | "showReactionMark"
    | "vanish"
    | "appear"
  >;
  hitTest: { setMoving(moving: boolean): void };
  /** Wall clock in ms; defaults to Date.now. */
  now?: () => number;
}

const HOLD = "window-push";
const WALK_MOTION = "walk";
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
/** The brow wipe is frame 72 of `window_push_out`. */
const BROW_WIPE_S = 72 / FPS;
/** A window wider than this plays the heave between the brace and the shove. */
const HEAVE_WIDTH_PT = 900;
/** After she arrives beside the window, a fresh plan further than this gives up. */
const PLACE_TOLERANCE_PT = 24;
/** How long a released seat may take to let go of her posture before the push gives up. */
const POSTURE_WAIT_MS = 1000;
/** Playhead slack before a clip's end: the next clip is asked for before the clip finishes and idles. */
const CLIP_END_SLACK_S = 0.001;

type Plan = PlanPushResult<WindowRect>;

/** The body-fact window name of an own window label, or null outside the push's own windows. */
function pushWindowOf(label: string): WindowPushWindow | null {
  if (label === "threads") return "Threads";
  if (label === "settings" || label.startsWith("settings-")) return "Settings";
  return null;
}

interface ChainClip {
  id: string;
  mirror: boolean;
  /** Playhead time (s) of the contact frame, when this clip's contact moves the window. */
  contactS?: number;
  /** Playhead time (s) where the brow wipe mark shows. */
  browWipeS?: number;
}

export function createWindowPush(deps: WindowPushDeps): WindowPush {
  const now = deps.now ?? Date.now;
  let disposed = false;
  let active = false;
  let generation = 0;
  /** The motion id the push expects to hold the body: the walk or a chain clip. */
  let expecting: string | null = null;
  let cancelled = false;
  let cancelReason: string | null = null;
  let hidden = false;
  let moved = 0;
  let faceLease: FaceLease | null = null;
  let lastReacted: WindowPushReacted = {};
  let lastPushValue: WindowPushLast | null = null;
  let stopSlide: (() => void) | null = null;
  let settlePosture: (() => void) | null = null;
  const doneListeners = new Set<(done: WindowPushDone) => void>();
  const offMotion = deps.renderer.onMotionChange((event) => {
    if (expecting === null || cancelled || event.type !== "started") return;
    const id = event.motion.id;
    if (id === expecting) return;
    // The walker hands the body back to the baseline when the directed walk arrives.
    if (expecting === WALK_MOTION && id === "idle") return;
    cancelReason ??= "lost_clip";
    cancel();
  });

  function cancel(reason = "cancelled"): void {
    if (!cancelled) {
      cancelled = true;
      cancelReason ??= reason;
      expecting = null;
      stopSlide?.();
      stopSlide = null;
      settlePosture?.();
      deps.walker.cancel();
    }
  }

  function resetRun(): void {
    cancelled = false;
    cancelReason = null;
    expecting = null;
    hidden = false;
    moved = 0;
    faceLease = null;
    lastReacted = {};
    stopSlide = null;
    settlePosture = null;
  }

  async function planFor(
    clip: PushClip,
    cause: WindowPushCause,
    onlyLabel?: string,
  ): Promise<Plan | null> {
    const [windows, monitors, footprint, petFrame] = await Promise.all([
      deps.listWindows(),
      deps.frame.listMonitors(),
      deps.footprint(),
      deps.frame.frameWindow().frame(),
    ]);
    const pxPerMetre = deps.renderer.getPxPerMetre();
    if (!footprint || pxPerMetre === null || !(pxPerMetre > 0)) return null;
    const wanted = onlyLabel !== undefined ? [onlyLabel] : deps.targets();
    const allowed: string[] = [];
    for (const label of wanted) {
      if (!windows.some((w) => w.ownLabel === label)) continue;
      const win = await deps.windowByLabel(label);
      if (!win) continue;
      if (await win.isFullscreen()) continue;
      if (cause === "idle" && (await win.isFocused())) continue;
      allowed.push(label);
    }
    if (allowed.length === 0) return null;
    const cfg = deps.walk();
    const monitor = monitorUnderFeet(monitors, footprint.feet, cfg.floor_tolerance_px);
    const walkable: WalkableSegment[] =
      monitor && Math.abs(footprint.feet.y - floorPx(monitor)) <= cfg.floor_tolerance_px
        ? usableFloorSegments(
            monitors,
            monitor,
            { left: footprint.box.x - petFrame.x, width: footprint.box.width },
            petFrame.width,
            petFrame.y + petFrame.height - footprint.feet.y,
            cfg,
          )
        : [];
    return planPush({
      windows,
      targets: allowed,
      monitors,
      body: footprint.box,
      feet: footprint.feet,
      petFrame,
      walkable,
      pxPerMetre,
      contactHeights: CONTACT_HEIGHTS,
      floorOnly: cause === "idle",
      clip,
    });
  }

  function awaitPostureFree(gen: number): Promise<boolean> {
    if (!deps.renderer.isPerched()) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      const until = now() + POSTURE_WAIT_MS;
      let off: () => void = () => {};
      const finish = (): void => {
        off();
        settlePosture = null;
        const cleared = !deps.renderer.isPerched();
        resolve(gen === generation && !cancelled && cleared);
      };
      settlePosture = finish;
      off = deps.renderer.onTick(() => {
        if (gen !== generation || cancelled) return finish();
        if (!deps.renderer.isPerched() || now() >= until) finish();
      });
    });
  }

  async function reachPlace(gen: number, plan: Plan): Promise<boolean> {
    if (!plan.walk) {
      cancelReason ??= "unreachable";
      return false;
    }
    expecting = WALK_MOTION;
    const outcome = await deps.walker.walkTo(plan.standX, () => {
      if (gen === generation && !cancelled) deps.hitTest.setMoving(true);
    });
    if (expecting === WALK_MOTION) expecting = null;
    if (gen !== generation || cancelled) return false;
    if (outcome !== "arrived") {
      cancelReason ??= "walk_lost";
      return false;
    }
    return true;
  }

  async function clipsFor(
    clip: PushClip,
    plan: Plan,
    target: PushTargetWindow,
  ): Promise<ChainClip[] | null> {
    const mirror = plan.side === "left";
    if (clip === "kick") return [{ id: KICK_MOTION, mirror, contactS: KICK_CONTACT_S }];
    const outer = await target.frame();
    const clips: ChainClip[] = [{ id: PUSH_IN_MOTION, mirror }];
    if (outer.width > HEAVE_WIDTH_PT) clips.push({ id: PUSH_HEAVE_MOTION, mirror });
    clips.push({ id: PUSH_OUT_MOTION, mirror, contactS: PUSH_CONTACT_S, browWipeS: BROW_WIPE_S });
    return clips;
  }

  async function playChain(
    gen: number,
    clip: PushClip,
    plan: Plan,
    target: PushTargetWindow,
  ): Promise<void> {
    const clips = await clipsFor(clip, plan, target);
    if (!clips || gen !== generation || cancelled) return;
    if (clip === "kick") {
      faceLease = deps.renderer.showFace({ id: "angry" });
      if (faceLease) lastReacted.face = "angry";
      deps.renderer.showReactionMark("anger");
    }
    let index = 0;
    let claim: MotionClaim | null = null;
    let contacted = false;
    let browWiped = false;
    let prevTime = 0;
    let stopped = false;
    const running: { slideDone: Promise<SlideResult> | null } = { slideDone: null };
    let resolveChain!: () => void;
    const chainDone = new Promise<void>((resolve) => {
      resolveChain = resolve;
    });

    const stopChain = (release: boolean): void => {
      if (stopped) return;
      stopped = true;
      offTick();
      if (expecting === clips[index]?.id) expecting = null;
      if (release) claim?.release();
      claim = null;
      resolveChain();
    };

    const startClip = (i: number): boolean => {
      index = i;
      contacted = false;
      browWiped = false;
      prevTime = 0;
      expecting = clips[i].id;
      const next = deps.renderer.playMotion({ id: clips[i].id, mirror: clips[i].mirror });
      if (next === null) {
        cancelReason ??= "clip_dropped";
        stopChain(false);
        return false;
      }
      claim = next;
      lastReacted.motion = clips[i].id;
      return true;
    };

    const onContact = async (): Promise<void> => {
      if (gen !== generation || cancelled) return;
      const travel = plan.endX - plan.window.x;
      const next = slideWindow({
        window: target,
        travel,
        now,
        buttonDown: () => deps.primaryButtonDown(),
        onTick: (cb) => deps.renderer.onTick(cb),
      });
      stopSlide = () => next.stop();
      running.slideDone = next.done;
    };

    const offTick = deps.renderer.onTick(({ dt }) => {
      if (stopped) return;
      if (cancelled) return stopChain(true);
      if (!deps.gate.etiquetteAllows()) {
        cancelReason ??= "gate";
        return cancel();
      }
      if (deps.hold.suspended()) {
        cancelReason ??= "suspended";
        return cancel();
      }
      if (!claim?.isActive()) return;
      const t = deps.renderer.getCurrentMotionTime();
      if (t === null) return;
      const c = clips[index];
      if (c.contactS !== undefined && !contacted && prevTime < c.contactS && t >= c.contactS) {
        contacted = true;
        void onContact();
      }
      if (c.browWipeS !== undefined && !browWiped && prevTime < c.browWipeS && t >= c.browWipeS) {
        browWiped = true;
        deps.renderer.showReactionMark("sweat");
      }
      prevTime = t;
      const duration = deps.renderer.getMotionDuration(c.id);
      if (duration !== null && t + dt >= duration - CLIP_END_SLACK_S) {
        if (index + 1 < clips.length) startClip(index + 1);
        else stopChain(false);
      }
    });

    if (!startClip(0)) return;
    await chainDone;
    if (running.slideDone) {
      const result = await running.slideDone;
      moved = result.moved;
    }
    stopSlide = null;
  }

  async function execute(
    gen: number,
    clip: PushClip,
    cause: WindowPushCause,
    plan: Plan,
  ): Promise<void> {
    if (!(await reachPlace(gen, plan))) return;
    if (gen !== generation || cancelled) return;
    const label = plan.window.ownLabel ?? undefined;
    const fresh = await planFor(clip, cause, label);
    if (gen !== generation || cancelled) return;
    const current = await deps.frame.frameWindow().frame();
    if (
      !fresh ||
      Math.hypot(fresh.standX - current.x, fresh.standY - current.y) > PLACE_TOLERANCE_PT
    ) {
      cancelReason ??= "off_place";
      return;
    }
    const freshLabel = fresh.window.ownLabel ?? "";
    const freshTarget = await deps.windowByLabel(freshLabel);
    if (!freshTarget || gen !== generation || cancelled) return;
    await playChain(gen, clip, fresh, freshTarget);
  }

  async function start(
    clip: PushClip,
    cause: WindowPushCause,
    onlyLabel?: string,
  ): Promise<boolean> {
    if (disposed || active) return false;
    active = true;
    const gen = ++generation;
    resetRun();
    let resolveStarted!: (started: boolean) => void;
    const started = new Promise<boolean>((resolve) => {
      resolveStarted = resolve;
    });
    void (async () => {
      let label = "";
      let plan: Plan | null = null;
      try {
        plan = await planFor(clip, cause, onlyLabel);
        if (gen !== generation || disposed || !plan) {
          resolveStarted(false);
          return;
        }
        if (!deps.gate.etiquetteAllows() || deps.hold.suspended()) {
          resolveStarted(false);
          return;
        }
        label = plan.window.ownLabel ?? "";
        const target = await deps.windowByLabel(label);
        if (gen !== generation || disposed || !target) {
          resolveStarted(false);
          return;
        }
        deps.locomotion.hold(HOLD, true, { endsOnDrag: true });
        if (deps.peek.active()) await deps.peek.exit();
        await deps.locomotion.abortTravel();
        deps.locomotion.release();
        if (gen !== generation || disposed) {
          resolveStarted(false);
          return;
        }
        if (!(await awaitPostureFree(gen)) || gen !== generation || disposed) {
          resolveStarted(false);
          return;
        }
        log.info("window_push_start", { window: label, clip, cause });
        resolveStarted(true);
        await execute(gen, clip, cause, plan);
      } catch (err) {
        log.warn("window_push_failed", { window: label || null, clip, error: String(err) });
        resolveStarted(false);
      } finally {
        faceLease?.release();
        faceLease = null;
        deps.hitTest.setMoving(false);
        deps.locomotion.hold(HOLD, false);
        if (hidden) {
          hidden = false;
          try {
            await deps.renderer.appear();
          } catch (err) {
            log.warn("window_push_show_failed", { error: String(err) });
          }
        }
      }
      if (moved !== 0 && !disposed) {
        if (cause === "idle") {
          const named = pushWindowOf(label);
          if (named) lastPushValue = { window: named, action: clip, since: now() };
        }
        for (const cb of [...doneListeners]) {
          try {
            cb({ windowLabel: label, clip, cause });
          } catch (err) {
            log.warn("window_push_listener_failed", { error: String(err) });
          }
        }
      }
      log.info("window_push_end", {
        window: label || null,
        clip,
        cause,
        moved: Math.round(moved),
        ...(moved === 0 ? { reason: cancelReason ?? "still" } : {}),
      });
      if (gen === generation) active = false;
    })();
    return started;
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
    get reacted() {
      return { ...lastReacted };
    },
    lastPush: () => lastPushValue,
    dispose() {
      if (disposed) return;
      disposed = true;
      cancel();
      offMotion();
      doneListeners.clear();
    },
  };
}
