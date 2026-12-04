/** Drives the XR stage from the stroll planner and the desktop's viewer feed. */
import {
  afterStrollStep,
  type CueEvent,
  feedCue,
  IDLE_CUES,
  isHeld,
} from "../../ambient/xr-stroll/cue";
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
/** The clip loads asynchronously and crossfades in. */
const SIT_CONTACT_MS = 1000;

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
  let cues = IDLE_CUES;
  let sitElapsedMs = 0;
  let sitContactLogged = false;

  function applyFeed(event: CueEvent): void {
    const result = feedCue(cues, event, state?.phase.kind ?? null);
    cues = result.state;
    if ("play" in result) stage.playMotion(result.play ?? null);
    if (result.releaseKept) stage.releaseKeptMotion();
  }

  function enterPhase(phase: StrollPhase, play?: RenderMotionSignal): void {
    switch (phase.kind) {
      case "walk":
        stage.playMotion({ id: "walk", loop: true });
        return;
      case "sit":
        stage.playMotion({ id: "xr_sit", loop: true });
        stage.sitOn(phase.seat.y);
        sitElapsedMs = 0;
        sitContactLogged = false;
        return;
      case "dwell":
        stage.playMotion(null);
        return;
      case "attend":
        if (play) stage.playMotion(play);
        return;
    }
  }

  const sink: FeedSink = {
    directive(envelope) {
      if ("emotion" in envelope) stage.setEmotion(envelope.emotion ?? null);
      applyFeed(envelope.motion ? { kind: "cue", signal: envelope.motion } : { kind: "reset" });
    },
    emotion(signal) {
      stage.setEmotion(signal);
    },
    easeNeutral(durationMs) {
      stage.easeEmotionToNeutral(durationMs ?? undefined);
    },
    motion(signal) {
      applyFeed(signal ? { kind: "cue", signal } : { kind: "reset" });
    },
    releaseKept() {
      applyFeed({ kind: "release" });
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
    const dt = Math.min(dtMs, MAX_STEP_MS);
    const sitPhase = state?.phase;
    if (sitPhase?.kind === "sit") {
      sitElapsedMs += dt;
      if (
        !sitContactLogged &&
        sitElapsedMs >= SIT_CONTACT_MS &&
        stage.currentMotionId() === "xr_sit"
      ) {
        log.info("xr_sit_contact", {
          seat_y: sitPhase.seat.y,
          hips_y: stage.hipsWorldY(),
        });
        sitContactLogged = true;
      }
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
    const held = isHeld(cues, stage.currentMotionId());
    const previousKind = state.phase.kind;
    const next = stepXrStroll(state, dt, { space, user, approach: cues.approach, held }, rng);
    const stepped = afterStrollStep(cues, {
      from: previousKind,
      to: next.phase.kind,
      consumed: cues.approach && space !== null && user !== null,
    });
    cues = stepped.state;
    state = next;

    const phase = state.phase;
    if (stepped.entered) {
      log.info("xr_stroll_phase", {
        from: previousKind,
        to: phase.kind,
        ...(phase.kind === "sit" ? { seat_y: phase.seat.y } : {}),
      });
      if (previousKind === "sit" && phase.kind !== "sit") {
        stage.sitOn(null);
        sitElapsedMs = 0;
        sitContactLogged = false;
      }
      enterPhase(phase, stepped.play);
    }
    stage.setPose(state.pose, floorY);
  });

  return () => {
    stopFrames();
    connection.close();
  };
}
