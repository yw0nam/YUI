/** Drives the XR stage from the stroll planner and the desktop's viewer feed. */
import { classifySpace, isWalkable, type Space } from "../../ambient/xr-stroll/space";
import {
  initialStroll,
  type StrollPhase,
  type StrollPose,
  type StrollState,
  stepXrStroll,
} from "../../ambient/xr-stroll/stroll";
import type { FeedSink } from "../../io/xr-feed/feed-client";
import type { Logger } from "../../logger";
import type { RenderMotionSignal } from "../../renderer/motion/playback/motion-controller";
import { readPlanes } from "../../renderer/xr/read-planes";
import type { XrStage } from "../../renderer/xr/xr-stage";

/** Quest planes come from the stored Space Setup and change rarely. */
const PLANE_SCAN_EVERY = 30;
/** A stalled tab or session start yields one huge step that teleports her across the floor. */
const MAX_STEP_MS = 100;

function spawnPose(space: Space, user: { x: number; z: number } | null): StrollPose {
  const count = space.floor.length;
  const average = space.floor.reduce(
    (sum, point) => ({ x: sum.x + point.x / count, z: sum.z + point.z / count }),
    { x: 0, z: 0 },
  );
  let x = average.x;
  let z = average.z;
  if (!isWalkable(space, x, z)) {
    if (user) {
      x = user.x;
      z = user.z;
    } else if (space.floor[0]) {
      x = space.floor[0].x;
      z = space.floor[0].z;
    }
  }
  const yaw = user ? Math.atan2(user.x - x, user.z - z) : 0;
  return { x, z, yaw };
}

export function wireXrViewer(deps: {
  stage: XrStage;
  connect: (sink: FeedSink) => { close(): void };
  rng: () => number;
  log: Logger;
}): () => void {
  const { stage, rng, log } = deps;

  let state: StrollState | null = null;
  let space: Space | null = null;
  let floorY = 0;
  let frameCount = 0;
  let approach = false;
  let pending: RenderMotionSignal | null = null;
  let activeCue: RenderMotionSignal | null = null;
  let sitContactSeatY: number | null = null;

  function resetPlayback(): void {
    activeCue = null;
    if (state?.phase.kind === "walk" || state?.phase.kind === "sit") return;
    stage.playMotion(null);
  }

  function enterPhase(phase: StrollPhase): void {
    switch (phase.kind) {
      case "walk":
        stage.playMotion({ id: "walk", loop: true });
        return;
      case "sit":
        stage.playMotion({ id: "xr_sit", loop: true });
        stage.sitOn(phase.seat.y);
        sitContactSeatY = phase.seat.y;
        return;
      case "dwell":
        stage.playMotion(null);
        return;
      case "attend": {
        const cue = pending;
        pending = null;
        if (cue) {
          activeCue = cue;
          stage.playMotion(cue);
        }
        return;
      }
    }
  }

  const sink: FeedSink = {
    directive(envelope) {
      stage.setEmotion(envelope.emotion ?? null);
      if (envelope.motion) {
        pending = envelope.motion;
        approach = true;
      } else {
        resetPlayback();
      }
    },
    emotion(signal) {
      stage.setEmotion(signal);
    },
    easeNeutral(durationMs) {
      stage.easeEmotionToNeutral(durationMs ?? undefined);
    },
    motion(signal) {
      if (signal) {
        pending = signal;
        approach = true;
      } else {
        resetPlayback();
      }
    },
    releaseKept() {
      if (pending) pending.keep = false;
      else stage.releaseKeptMotion();
    },
    mouth(value) {
      stage.setMouthOpen(value);
    },
    mouthStop() {
      stage.stopMouth();
    },
  };

  const connection = deps.connect(sink);
  stage.setVisible(false);

  const stopFrames = stage.onFrame((frame, refSpace, dtMs) => {
    if (sitContactSeatY !== null) {
      if (state?.phase.kind === "sit") {
        log.info("xr_sit_contact", {
          seat_y: sitContactSeatY,
          hips_y: stage.hipsWorldY(),
        });
      }
      sitContactSeatY = null;
    }

    if (frame && refSpace) {
      if (frameCount % PLANE_SCAN_EVERY === 0) {
        space = classifySpace(readPlanes(frame, refSpace));
        if (space) floorY = space.floorY;
      }
      frameCount++;
    }

    if (!state) {
      if (!space) return;
      const pose = spawnPose(space, stage.headFloorPosition());
      state = initialStroll(pose);
      floorY = space.floorY;
      stage.setPose(pose, floorY);
      stage.playMotion(null);
      stage.setVisible(true);
      log.info("xr_spawn", { x: pose.x, z: pose.z });
      return;
    }

    const user = stage.headFloorPosition();
    const held = activeCue !== null && stage.currentMotionId() === activeCue.id;
    const previousKind = state.phase.kind;
    const next = stepXrStroll(
      state,
      Math.min(dtMs, MAX_STEP_MS),
      { space, user, approach, held },
      rng,
    );
    if (approach && space && user) approach = false;
    state = next;

    const phase = state.phase;
    if (phase.kind !== previousKind) {
      log.info("xr_stroll_phase", {
        from: previousKind,
        to: phase.kind,
        ...(phase.kind === "sit" ? { seat_y: phase.seat.y } : {}),
      });
      if (previousKind === "sit" && phase.kind !== "sit") stage.sitOn(null);
      enterPhase(phase);
    }
    stage.setPose(state.pose, floorY);
  });

  return () => {
    stopFrames();
    connection.close();
  };
}
