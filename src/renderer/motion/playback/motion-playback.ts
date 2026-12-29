/** Mixer-driven motion playback: controller decisions, action crossfade, finish → next, idle baseline. */
// concept-owner: motion-claims

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { MotionRegistry } from "../../../contract";
import type { Logger } from "../../../logger";
import type { VrmParticipant } from "../../vrm-participant";
import type { ClipLibrary } from "../clip/clip-library";
import { playbackClip } from "../clip/self-crossfade";
import { createCycleDwell } from "./cycle-dwell";
import { resolveDefaultClip, resolveFallback } from "./fallback";
import { createKeptMotion } from "./kept-motion";
import {
  createMotionController,
  type MotionController,
  poolSelectionChanged,
  type RenderMotionSignal,
  type ResolvedMotion,
  shouldRestartIdle,
} from "./motion-controller";
import { createMotionStartGeneration } from "./motion-start-generation";
import { baselineWhileHeld, type HeldPosture, suppressWhileHeld } from "./perch-hold";

/** Ambient baseline pool id — the only pool whose variants the user selects. */
const IDLE_POOL_ID = "idle";

export type MotionChangeEvent =
  | { type: "started"; motion: ResolvedMotion }
  | { type: "ended"; id: string; reason: "finished" | "replaced" };

/**
 * A caller's hold on the clip one `playMotion` started. It is active until anything else
 * replaces, ends or returns that clip; releasing it returns to baseline only while active.
 */
export interface MotionClaim {
  readonly id: string;
  isActive(): boolean;
  /** Returns to baseline if this claim still holds the clip; true when it did. */
  release(): boolean;
}

export interface MotionPlayback extends VrmParticipant {
  onVrmLoaded(vrm: VRM): void;
  onVrmDisposed(): void;
  step(ctx: { dt: number }): void;
  /** True while a non-baseline motion clip is actively playing. */
  isConverging(): boolean;
  /** Starts `motion` (null returns to baseline); the claim, or null when nothing started. */
  playMotion(motion: RenderMotionSignal | null): MotionClaim | null;
  /** Ends `id` as a oneshot ends; no-op unless `id` is current. */
  finishMotion(id: string, fadeMs?: number): void;
  /** Subscribes to motion start and end events; returns an unsubscribe function. */
  onMotionChange(listener: (event: MotionChangeEvent) => void): () => void;
  /** Ends a kept oneshot's keep; a return to baseline asked while it was kept plays now. */
  releaseKept(): void;
  /** Ends a state motion: back to baseline (over `fadeMs`, else its own fade) where it plays, else no longer the return target of a clip covering it. */
  endStateMotion(id: string, fadeMs?: number): void;
  /** Cuts to the baseline at once: no crossfade; resolves once the baseline clip has started. */
  cutToBaseline(): Promise<void>;
  current(): ResolvedMotion | null;
  /** Clip-local playhead (s) of the committed motion; null when the running action is not its own. */
  currentTime(): number | null;
  setRegistry(registry: MotionRegistry): void;
  setIdleVariants(paths: readonly string[]): void;
  /** Share of the pose (0..1) coming from grounded actions — follows the crossfade. */
  groundedWeight(): number;
}

export function createMotionPlayback(deps: {
  clips: Pick<ClipLibrary, "load" | "isDead">;
  registry: MotionRegistry | undefined;
  /** The posture a holder keeps her in, else null. */
  heldPosture: () => HeldPosture | null;
  log: Pick<Logger, "debug" | "info" | "warn" | "error">;
}): MotionPlayback {
  const { log } = deps;

  let motionRegistry: MotionRegistry | undefined = deps.registry;
  /** User-selected ambient idle variants; null until the settings overlay is applied. */
  let idleVariants: readonly string[] | null = null;
  /** The pool a resolve may pick from: the ambient selection where there is one, and no dead clip. */
  function liveVariants(id: string, variants: readonly string[]): readonly string[] {
    // A supplied list is the whole pool: the caller already picked it from the catalog.
    const pool = id === IDLE_POOL_ID && idleVariants ? idleVariants : variants;
    return pool.filter((path) => !deps.clips.isDead(path));
  }
  /** Every controller resolves the ambient pool through the live selection. */
  function newMotionController(registry: MotionRegistry): MotionController {
    return createMotionController(registry, { variantFilter: liveVariants });
  }
  let controller: MotionController | undefined = motionRegistry
    ? newMotionController(motionRegistry)
    : undefined;
  /** AnimationMixer for current VRM only (recreated on each hotswap). */
  let mixer: THREE.AnimationMixer | undefined;
  let vrm: VRM | undefined;
  /** Currently playing AnimationAction (prev in crossfade). */
  let currentAction: THREE.AnimationAction | undefined;
  let currentActionId: string | undefined;
  let lastStateMotion: RenderMotionSignal | null = null;
  /** mixer "finished" event → AnimationAction → motion id reverse lookup. */
  const actionToId = new Map<THREE.AnimationAction, string>();
  /** Whether each started action plays a grounded motion. */
  const actionGrounded = new Map<THREE.AnimationAction, boolean>();
  /** Clips cloned so a new motion never reuses an action still on screen, keyed by the base clip's uuid. */
  const xfadeClones = new Map<string, THREE.AnimationClip[]>();
  /** Subscribers notified when a motion starts or ends. */
  const changeListeners = new Set<(event: MotionChangeEvent) => void>();
  /** An action still held in the pose, including one that has not drawn a frame yet. */
  const drawn = (action: THREE.AnimationAction): boolean => action.enabled && action.isScheduled();
  const motionStartGeneration = createMotionStartGeneration();
  /** Scheduler for dwell (settling frame hold) before cycle motion variant swap — startMotion is cancel chokepoint. */
  const cycleDwell = createCycleDwell();
  const kept = createKeptMotion();
  /** The claim of the clip a `playMotion` started and nothing has replaced since. */
  let activeClaim: MotionClaim | null = null;
  /** The latest motion start, so a cut can wait for it. */
  let lastStart: Promise<void> = Promise.resolve();

  function mintClaim(id: string): MotionClaim {
    const claim: MotionClaim = {
      id,
      isActive: () => activeClaim === claim,
      release() {
        if (activeClaim !== claim) return false;
        activeClaim = null;
        playMotion(null);
        return true;
      },
    };
    return claim;
  }

  function emitMotionChange(event: MotionChangeEvent): void {
    for (const listener of [...changeListeners]) {
      try {
        listener(event);
      } catch (err) {
        log.error("motion_change_listener_error", { error: String(err) });
      }
    }
  }

  /** Completes `id` via controller.finish, notifies listeners, and plays the next motion unless replaced. */
  function completeMotion(id: string, fadeMs?: number): void {
    if (!controller) return;
    const finishing = controller.current();
    const decision = controller.finish(id);
    controller.commit(decision);
    if (decision.action !== "play") return;
    // A cycle rotation keeps its clip; a transient override's claim ends with its clip.
    if (decision.motion.id !== id || finishing?.transient) activeClaim = null;
    const next = fadeMs !== undefined ? { ...decision.motion, fade_ms: fadeMs } : decision.motion;
    emitMotionChange({ type: "ended", id, reason: "finished" });
    if (controller.current() !== decision.motion) return;
    kept.start(next.id, false);
    lastStart = startMotion(next);
    emitMotionChange({ type: "started", motion: next });
  }

  /** mixer "finished" handler (oneshot end → controller.finish → return playback). */
  const onMixerFinished = (e: { action: THREE.AnimationAction }): void => {
    try {
      const id = actionToId.get(e.action);
      actionToId.delete(e.action);
      if (!controller || !id) return;
      // if cycle motion, hold settling final frame for cycle_dwell_ms then swap.
      const isCycle = controller.current()?.cycle ?? false;
      const dwell = motionRegistry?.[id]?.cycle_dwell_ms;
      const swap = (): void => completeMotion(id);
      if (kept.park(id, swap)) return;
      cycleDwell.onFinish(isCycle, dwell, swap);
    } catch (err) {
      log.error("motion_finish_handler_error", { error: String(err) });
    }
  };

  /** Plays the resolved motion; `canFallback` allows one fallback attempt for this playback. */
  async function startMotion(motion: ResolvedMotion, canFallback = true): Promise<void> {
    const startToken = motionStartGeneration.begin();
    // Single play sink — cancel any pending dwell swap for new motion (prevents interrupt delay/stale swap).
    cycleDwell.cancel();
    if (!vrm || !mixer) return;
    try {
      let clip = await deps.clips.load(
        motion.vrma_path,
        motion.root_lock_y,
        motion.root_keep_xz,
        motion.mirror,
        motion.root_at,
      );
      if (!motionStartGeneration.isCurrent(startToken)) return;
      if (!clip) {
        // Real load failure (clip missing/invalid for the live VRM) → play the fallback chain.
        // A hotswap/teardown drop (no vrm / no mixer) just returns silently.
        if (vrm && mixer) recoverFailedMotion(motion, canFallback);
        return;
      }
      if (!mixer) return;

      log.debug("start_motion", { id: motion.id, vrma_path: motion.vrma_path });

      const fadeMs = Math.max(0, motion.fade_ms);
      const prev = currentAction;
      const activeMixer = mixer;
      clip = playbackClip(
        clip,
        (c) => {
          const a = activeMixer.existingAction(c);
          return a !== null && drawn(a);
        },
        fadeMs,
        xfadeClones,
      );

      const action = activeMixer.clipAction(clip);
      actionGrounded.set(action, motion.grounded);
      action.timeScale = motion.speed;
      if (motion.loop && !motion.cycle) {
        // plain loop or single-variant pingpong (continuous).
        action.setLoop(motion.pingpong ? THREE.LoopPingPong : THREE.LoopRepeat, Infinity);
        action.clampWhenFinished = false;
      } else {
        // oneshot or cycle: if pingpong then after 2N reps, otherwise once then controller.finish via finished.
        action.setLoop(
          motion.pingpong ? THREE.LoopPingPong : THREE.LoopOnce,
          motion.pingpong ? motion.loop_reps : 1,
        );
        action.clampWhenFinished = true;
        actionToId.set(action, motion.id);
      }
      // The outgoing action keeps advancing during the fade and can still cross its own
      // clip end, dispatching a stale "finished" for it once a new motion has replaced it.
      if (prev && prev !== action) actionToId.delete(prev);

      const fade = fadeMs / 1000;
      // three sets weights only in update(): a clip started since the last frame reads 1 though it drew nothing.
      if (fade > 0) mixer.update(0);
      action.reset();
      action.enabled = true;
      action.setEffectiveWeight(1);
      for (const other of actionGrounded.keys()) {
        if (other === action || !drawn(other)) continue;
        if (fade > 0) {
          // Fade out from the weight drawn now; three's crossFadeFrom restarts it from 1.
          other.setEffectiveWeight(other.getEffectiveWeight()).fadeOut(fade);
        } else {
          other.stop();
        }
      }
      if (fade > 0) {
        action.fadeIn(fade);
      } else {
        // A hard cut drops every binding's useCount to 0, so play() saves the weights it finds as the
        // state stop() restores later. Zero the clip's own expression tracks first, so that state is neutral.
        for (const track of clip.tracks) {
          const written = /^VRMExpression_(.+)\.weight$/.exec(track.name);
          if (written) vrm?.expressionManager?.setValue(written[1], 0);
        }
      }
      action.play();
      currentAction = action;
      currentActionId = motion.id;
      if (motion.kind === "state" && !motion.transient) {
        lastStateMotion = { id: motion.id, mirror: motion.mirror };
      }
    } catch (err) {
      log.error("start_motion", { error: String(err) });
      // Loader threw for the live VRM → play the fallback chain. Drops (hotswap/teardown) return silently.
      if (motionStartGeneration.isCurrent(startToken) && vrm && mixer) {
        recoverFailedMotion(motion, canFallback);
      }
    }
  }

  /** Recovers a failed clip: the entry's authored clip under an override, its fallback, else idle. */
  function recoverFailedMotion(failed: ResolvedMotion, canFallback: boolean): void {
    if (!controller) return;
    const entry = motionRegistry?.[failed.id];
    const fallbackId = canFallback ? entry?.fallback : undefined;
    log.warn("motion_fallback", { failed_id: failed.id, fallback_id: fallbackId ?? null });
    const defaultPath = canFallback ? entry?.default_vrma_path : undefined;
    const fromDefault =
      defaultPath !== undefined ? resolveDefaultClip(controller, failed, defaultPath) : null;
    const next = fromDefault ?? resolveFallback(controller, failed.id, fallbackId, failed.mirror);
    // The same place playing on (its authored clip, or its configured fallback) keeps the claim.
    const keepsClaim = next !== null && (next.id === failed.id || next.id === fallbackId);
    if (!keepsClaim) activeClaim = null;
    emitMotionChange({ type: "ended", id: failed.id, reason: "replaced" });
    if (!next || controller.current() !== next) return;
    lastStart = startMotion(next, false);
    emitMotionChange({ type: "started", motion: next });
  }

  /** If registry exists, lay down baseline so ambient always plays. */
  function playIdleBaseline(): void {
    if (!controller) return;
    const held = deps.heldPosture() !== null;
    playMotion(baselineWhileHeld(held, lastStateMotion, controller.baseline()));
  }

  /** playMotion implementation — request → (play/queue/ignore) → commit + actual playback. */
  function playMotion(
    motion: RenderMotionSignal | null,
    returnFadeMs?: number,
  ): MotionClaim | null {
    if (!controller) {
      log.warn("play_motion_no_registry");
      return null;
    }
    if (!vrm || !mixer) return null; // Playback not possible if VRM not loaded.
    if (motion === null && kept.deferReturn()) return null;
    const held = deps.heldPosture();
    const kindOf = (id: string) => motionRegistry?.[id]?.kind;
    if (suppressWhileHeld(motion, held !== null, kindOf, held?.admitted ?? new Set())) {
      if (motion) {
        log.info("motion_dropped_held_posture", {
          id: motion.id,
          posture: held?.posture,
        });
      }
      return null;
    }
    try {
      const prevId = controller.current()?.id;
      let decision = controller.request(motion);
      if (decision.action === "play") {
        const next = { ...decision.motion };
        if (returnFadeMs !== undefined) next.fade_ms = returnFadeMs;
        if (held?.rootAt) next.root_at = held.rootAt;
        decision = { action: "play", motion: next };
      }
      controller.commit(decision);
      // "ignore" starts no clip, so the held claim stays.
      if (decision.action !== "play") return null;
      const claim = motion === null ? null : mintClaim(decision.motion.id);
      // Set before the start events, so a listener that plays again replaces this claim.
      activeClaim = claim;
      kept.start(decision.motion.id, motion?.keep === true);
      lastStart = startMotion(decision.motion);
      if (prevId !== undefined) emitMotionChange({ type: "ended", id: prevId, reason: "replaced" });
      emitMotionChange({ type: "started", motion: decision.motion });
      return claim !== null && activeClaim === claim ? claim : null;
    } catch (err) {
      log.error("play_motion", { error: String(err) });
      return null;
    }
  }

  /** Ends `id` the way a oneshot ends, returning to queue, cycle or last stable motion; no-op unless current. */
  function finishMotion(id: string, fadeMs?: number): void {
    if (!controller || !vrm || !mixer) return;
    if (controller.current()?.id !== id) return;
    // Clear any pending mixer finish for this action so it cannot fire a second time during fade-out.
    if (currentAction && actionToId.get(currentAction) === id) actionToId.delete(currentAction);
    completeMotion(id, fadeMs);
  }

  /** Ends a state motion: back to baseline where it plays, else no longer the return target of a covering clip. */
  function endStateMotion(id: string, fadeMs?: number): void {
    if (!controller) return;
    const fallback = motionRegistry?.[id]?.fallback;
    const ids = fallback === undefined ? [id] : [id, fallback];
    const currentId = controller.current()?.id;
    if (currentId !== undefined && ids.includes(currentId)) {
      playMotion(null, fadeMs);
      return;
    }
    // A covering clip hands the body to its own return target when it ends, never back to this state.
    for (const each of ids) controller.invalidatePool(each);
  }

  function setRegistry(registry: MotionRegistry): void {
    const cutId = controller?.current()?.id;
    motionRegistry = registry;
    controller = newMotionController(registry);
    activeClaim = null;
    // If VRM is already loaded, immediately start idle baseline.
    if (!vrm || !mixer) return;
    if (cutId !== undefined) emitMotionChange({ type: "ended", id: cutId, reason: "replaced" });
    playIdleBaseline();
  }

  function setIdleVariants(paths: readonly string[]): void {
    const previous = idleVariants;
    const next = [...paths];
    idleVariants = next;
    if (!poolSelectionChanged(previous, next)) return;
    // Nothing is playable before a VRM+mixer exist, so no motion can be stuck yet.
    const playing = vrm && mixer ? (controller?.current() ?? null) : null;
    if (shouldRestartIdle(previous, next, playing, IDLE_POOL_ID)) {
      // A pool of one loops without ever finishing — only a replay picks the change up.
      playIdleBaseline();
      return;
    }
    // Otherwise the change rides the next re-resolve. Drop the cached return target so a motion
    // playing over the pool cannot restore a resolution captured before the change.
    controller?.invalidatePool(IDLE_POOL_ID);
  }

  return {
    onVrmLoaded(next) {
      vrm = next;
      // New mixer for this VRM (clips are VRM-specific so start fresh).
      mixer = new THREE.AnimationMixer(next.scene);
      mixer.addEventListener("finished", onMixerFinished as never);
      playIdleBaseline(); // If registry exists, auto-play idle ambient.
    },
    onVrmDisposed() {
      cycleDwell.cancel(); // prevent stale swap on mixer being disposed.
      motionStartGeneration.invalidate();
      if (mixer) {
        mixer.removeEventListener("finished", onMixerFinished as never);
        mixer.stopAllAction();
        if (vrm) mixer.uncacheRoot(vrm.scene);
        mixer = undefined;
      }
      actionToId.clear();
      actionGrounded.clear();
      xfadeClones.clear();
      currentAction = undefined;
      currentActionId = undefined;
      // Controller has no simple no-op reset, so recreate to empty current/queue.
      // (Clips are VRM-specific so idle baseline must be replayed on next VRM anyway.)
      if (motionRegistry) controller = newMotionController(motionRegistry);
      vrm = undefined;
      activeClaim = null;
    },
    step(ctx) {
      if (mixer) {
        try {
          mixer.update(ctx.dt);
        } catch (err) {
          log.error("mixer_update_error", { error: String(err) });
        }
      }
    },
    isConverging(): boolean {
      if (!currentAction?.isRunning()) return false;
      const id = controller?.current()?.id;
      return id != null && id !== controller?.baseline();
    },
    playMotion,
    finishMotion,
    onMotionChange(listener) {
      changeListeners.add(listener);
      return () => {
        changeListeners.delete(listener);
      };
    },
    releaseKept: () => kept.release(() => playMotion(null)),
    endStateMotion,
    /** Cuts any crossfade to the baseline at once: no fade, even from a return already in flight. */
    cutToBaseline() {
      if (!controller) return Promise.resolve();
      if (controller.current()?.id !== controller.baseline()) return lastStart;
      lastStart = Promise.resolve();
      playMotion({ id: controller.baseline(), fade_ms: 0 });
      return lastStart;
    },
    current() {
      return controller?.current() ?? null;
    },
    currentTime(): number | null {
      const current = controller?.current();
      if (!current || !currentAction || current.id !== currentActionId) return null;
      // A start is asynchronous, so the action can still be holding the previous clip.
      return currentAction.time;
    },
    setRegistry,
    setIdleVariants,
    groundedWeight() {
      let grounded = 0;
      let all = 0;
      actionGrounded.forEach((isGrounded, action) => {
        // A stopped action keeps its last weight; only scheduled ones contribute to the pose.
        if (!action.enabled || !action.isScheduled()) return;
        const w = action.getEffectiveWeight();
        all += w;
        if (isGrounded) grounded += w;
      });
      // The mixer normalises only when the weights sum above 1.
      return grounded / Math.max(1, all);
    },
  };
}
