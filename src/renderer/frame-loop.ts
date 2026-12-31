/**
 * Frame loop — owns the rAF loop, the clock, the hidden-document pause/resume, the
 * explicit suspend/resume and the idle-throttle gate. Each frame steps the camera rig, then the VRM-bound steppers.
 */

import type { VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import type { Logger } from "../logger";
import { isActive, shouldRenderFrame } from "./frame-gate";
import type { BoneOffsets } from "./motion/bone-offsets/bone-offsets";
import type { BoneOffsetFn, TickContext, TickFn } from "./types";
import { anyConverging, stepParticipants, type VrmParticipant } from "./vrm-participant";

/** Idle (ambient-only) frame cap — full refresh is reserved for active animation. */
const IDLE_FPS = 30;

/** A per-frame stepper that also reports whether it is still animating. */
interface FrameStepper {
  isConverging(): boolean;
}

interface FrameLoopDeps {
  participants: readonly VrmParticipant[];
  /** Writes the lid expressions over what the mixer left, and puts that back after the frame. */
  faceBlink: { step(): void; restore(): void };
  motion: FrameStepper & { step(ctx: TickContext): void };
  rig: FrameStepper & { step(dt: number): void };
  rootYaw: FrameStepper & { step(ctx: TickContext): void };
  tickHooks: ReadonlySet<TickFn>;
  offsetHooks: ReadonlySet<BoneOffsetFn>;
  boneOffsets: BoneOffsets;
  getVrm: () => VRM | undefined;
  /** Draws the scene and refreshes whatever reads the fresh frame. */
  render: () => void;
  log: Logger;
}

export interface FrameLoop {
  /** Draws the first frame now and listens for document visibility changes. */
  start(): void;
  dispose(): void;
  /** Idle 30fps cap toggle (runtime). Disabled ⇒ idle frames render at full refresh. */
  setIdleThrottleEnabled(enabled: boolean): void;
  /** Stops stepping and drawing at once, whatever the document's visibility; resumes only on `resume()`. */
  suspend(): void;
  /** Restarts the loop, or waits for the document to be visible when it is hidden. */
  resume(): void;
  /** Draws the cut frame now: no tick hooks, no clock delta, springs reset, whatever the suspend state. */
  drawCut(): void;
  /** Time accumulated by frames stepped with a VRM loaded, in ms. */
  elapsedMs(): number;
}

export function createFrameLoop(deps: FrameLoopDeps): FrameLoop {
  const {
    participants,
    faceBlink,
    motion,
    rig,
    rootYaw,
    tickHooks,
    offsetHooks,
    boneOffsets,
    getVrm,
    render,
    log,
  } = deps;

  const clock = new THREE.Clock();
  let elapsed = 0;
  let rafId = 0;
  // Frame-throttle bookkeeping: last rendered timestamp (perf-clock ms) for the
  // idle fps cap; null = no frame drawn yet (or just resumed) ⇒ draw immediately.
  let lastRenderMs: number | null = null;
  // True while the rAF loop is paused because the document is hidden/minimized.
  let paused = false;
  // True while the owner suspended the loop (away or locked), independent of visibility.
  let suspended = false;
  let suspendedAt = 0;
  // Frames drawn since start, logged at suspend and resume so a run can read 0 fps while suspended.
  let drawn = 0;
  let disposed = false;
  let idleThrottleEnabled = true;

  /** Steps and draws one frame; `cut` skips tick hooks and resets the springs after the pose lands. */
  function drawFrame(dt: number, cut: boolean): void {
    // Ease the orbit polar toward its target (free, or perched-clamped) and re-fit.
    // Independent of the VRM — rig.fit no-ops without a model — so the camera settles
    // even between loads. Cheap when already settled (no re-fit).
    rig.step(dt);
    const currentVrm = getVrm();
    try {
      if (currentVrm) {
        elapsed += dt;
        const ctx: TickContext = { vrm: currentVrm, dt, elapsed };
        // Tick hooks run before the mixer — expression changes and anything the mixer must see go here.
        if (!cut && tickHooks.size > 0) {
          for (const fn of tickHooks) {
            try {
              fn(ctx);
            } catch (err) {
              log.error("tick_hook_error", { error: String(err) });
            }
          }
        }
        // Mixer first — it overwrites bone rotations, so a turn on top of its rotation waits for it.
        motion.step(ctx);
        // After the mixer, so a clip's lid track is one of the inputs the lids take the most closed of.
        try {
          faceBlink.step();
        } catch (err) {
          log.error("face_blink_error", { error: String(err) });
        }
        rootYaw.step(ctx);
        for (const fn of offsetHooks) {
          try {
            fn(ctx, boneOffsets.add);
          } catch (err) {
            log.error("offset_hook_error", { error: String(err) });
          }
        }
        // pins/gaze (bones) then emotion/mouth (expression weights) — all before
        // vrm.update so expressionManager.update()/spring bones see this frame's writes.
        stepParticipants(participants, ctx);
        currentVrm.update(dt);
        // Reset after the pose reaches the raw bones and their world matrices, before the draw.
        if (cut) currentVrm.springBoneManager?.reset();
      }
      render();
      drawn += 1;
    } finally {
      // The mixer skips a bone whose clip value is unchanged, so the rotation must be back before the next frame.
      boneOffsets.restore();
      // The same holds for a lid, and a clip that starts between frames returns to the weight it finds.
      faceBlink.restore();
    }
  }

  function animate(): void {
    if (suspended) return;
    rafId = requestAnimationFrame(animate);
    // Idle/active frame gate: while only ambient is running, cap to IDLE_FPS so the
    // frame budget is spared; full refresh is reserved for active animation. Skipped
    // frames do NOT consume the clock delta — it accumulates into the next rendered
    // frame so animation speed is unchanged.
    const active =
      isActive({
        participantsConverging: anyConverging(participants),
        motionActive: motion.isConverging(),
      }) ||
      rig.isConverging() ||
      rootYaw.isConverging();
    const now = performance.now();
    if (!shouldRenderFrame(now, lastRenderMs, active, IDLE_FPS, idleThrottleEnabled)) return;
    lastRenderMs = now;

    drawFrame(clock.getDelta(), false);
  }

  // Pause the rAF loop entirely while the document is hidden/minimized; resume the
  // moment it is visible again. On resume, discard the paused gap (getDelta returns
  // the whole hidden duration otherwise — that would teleport animations) and clear
  // lastRenderMs so the first frame draws immediately.
  function onVisibilityChange(): void {
    if (suspended) return;
    if (document.visibilityState === "hidden") {
      if (paused) return;
      paused = true;
      cancelAnimationFrame(rafId);
      rafId = 0;
    } else {
      if (!paused) return;
      paused = false;
      clock.getDelta(); // drop the accumulated hidden gap so dt doesn't jump.
      lastRenderMs = null;
      animate();
    }
  }

  return {
    start() {
      animate();
      document.addEventListener("visibilitychange", onVisibilityChange);
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    },
    setIdleThrottleEnabled(enabled) {
      idleThrottleEnabled = enabled;
    },
    suspend() {
      if (suspended) return;
      suspended = true;
      suspendedAt = performance.now();
      cancelAnimationFrame(rafId);
      rafId = 0;
      log.info("frame_loop_suspend", { drawn });
    },
    resume() {
      if (disposed || !suspended) return;
      suspended = false;
      log.info("frame_loop_resume", {
        drawn,
        suspended_ms: Math.round(performance.now() - suspendedAt),
      });
      if (document.visibilityState === "hidden") {
        paused = true;
        return;
      }
      paused = false;
      clock.getDelta();
      lastRenderMs = null;
      animate();
    },
    drawCut() {
      drawFrame(0, true);
    },
    elapsedMs: () => elapsed * 1000,
  };
}
