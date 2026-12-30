/** VrmParticipant that performs the armchair scene: the chair, its clips, marks and armrest IK. */

import type { VRM } from "@pixiv/three-vrm";
import type * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { Logger } from "../../logger";
import type { FaceLeases } from "../expression/face-leases";
import type { BoneOffsets } from "../motion/bone-offsets/bone-offsets";
import type { ClipLibrary } from "../motion/clip/clip-library";
import type { MotionPlayback } from "../motion/playback/motion-playback";
import type { HeldPosture } from "../motion/playback/perch-hold";
import type { ReactionMarks } from "../reaction-marks/reaction-marks";
import { surfaceEase } from "../tool-panels/easing";
import { SEATED_TOOL_CLIP_IDS } from "../tool-panels/presentation";
import { XFADE_CLIP_JOIN_MS } from "../tool-panels/sequence";
import type { VrmParticipant } from "../vrm-participant";
import { ARMCHAIR_ROOT_AT, armchairScale, createArmchairModel } from "./armchair-model";
import { createArmrestIk } from "./armrest-ik";
import {
  type ArmchairEvent,
  type ArmchairPresentation,
  type ArmchairRest,
  CHAIR_CLIP,
  CHAIR_CLIP_IDS,
} from "./presentation";
import { type ArmchairPose, type ArmchairStep, armchairStep, REST_LOOP } from "./sequence";
import { createWakeFace } from "./wake-face";

export interface ArmchairDeps {
  scene: THREE.Scene;
  loader: Pick<GLTFLoader, "loadAsync">;
  motion: Pick<
    MotionPlayback,
    | "playMotion"
    | "current"
    | "currentTime"
    | "onMotionChange"
    | "endStateMotion"
    | "groundedWeight"
  >;
  clips: Pick<ClipLibrary, "preload" | "duration">;
  marks: Pick<ReactionMarks, "showCue">;
  addRotation: BoneOffsets["add"];
  expression: Pick<FaceLeases, "showIfResting">;
  log: Pick<Logger, "warn">;
}

export interface ArmchairParticipant extends VrmParticipant {
  set(presentation: ArmchairPresentation | null): void;
  /** Takes her out of the chair at once; `atOnce` skips the chair's fade and the return's crossfade. */
  cut(atOnce?: boolean): void;
  on(listener: (event: ArmchairEvent) => void): () => void;
  heldPosture(): HeldPosture | null;
  dispose(): void;
}

/** Seconds between two `zzz` marks of a doze. */
const ZZZ_EVERY_S = 30;
const FADE_S = 0.2;
/** Where chair_wake_01 starts to nod her back toward sleep. */
const LIGHT_WAKE_NOD_S = 2;
/** Where `chair_wake_01`'s startled face starts, in seconds of the clip. */
const WAKE_LIGHT_STARTLED_S = 0.2;
/** Where `chair_wake_01`'s blink track opens her eyes, in seconds of the clip. */
const WAKE_LIGHT_AWAKE_S = 0.5;
/** Where `chair_wake_02`'s blink track opens her eyes, in seconds of the clip. */
const WAKE_DEEP_AWAKE_S = 1.1;
const CHAIR_AND_TOOL_CLIP_IDS: ReadonlySet<string> = new Set([
  ...CHAIR_CLIP_IDS,
  ...SEATED_TOOL_CLIP_IDS,
]);

export function createArmchair(deps: ArmchairDeps): ArmchairParticipant {
  const { motion, clips, marks } = deps;
  const model = createArmchairModel(deps);
  const ik = createArmrestIk(deps.addRotation);
  const wakeFace = createWakeFace(deps.expression);
  const listeners = new Set<(event: ArmchairEvent) => void>();

  /** What the slice last asked for; null once she is to leave. */
  let wanted: ArmchairPresentation | null = null;
  let reducedMotion = false;
  /** She is in the chair, and the pose is held. */
  let seated = false;
  /** The VRM she was seated on is gone. */
  let swapped = false;
  /** The chair and clips for the loaded VRM: not asked, loading, or ready. */
  let assets: "none" | "loading" | "ready" = "none";
  let loadEpoch = 0;
  let vrm: VRM | null = null;
  let scale = 1;
  /** How far the grounding lifts this model in the watching pose; null until she first comes to it. */
  let soleLift: number | null = null;
  let at: ArmchairPose = "up";
  /** The one-shot she is in, until it ends. */
  let running: ArmchairStep | null = null;
  let dozeS = 0;
  /** She is in a doze loop and has not yet been reported awake. */
  let sleeping = false;
  /** Set whenever the light wake clip is asked for, a wake during the first nod included, until its startled face shows. */
  let startling = false;
  /** The last clip and time that posed her in the chair, which the armrest correction follows. */
  let posed: { clip: string; timeS: number; durationS: number } | null = null;
  let opacity = 0;
  let fadeFrom = 0;
  let fadeTo = 0;
  let fadeS = FADE_S;

  function fade(to: 0 | 1, atOnce: boolean): void {
    fadeFrom = atOnce ? to : opacity;
    fadeTo = to;
    fadeS = atOnce ? FADE_S : 0;
    opacity = fadeFrom;
    model.setOpacity(opacity);
  }

  function emit(event: ArmchairEvent): void {
    for (const listener of listeners) listener(event);
  }

  /** Drops the hold, ends the chair's motion, lets the wake face go and reports why; at once under reduced motion or `atOnce`. */
  function leave(event: ArmchairEvent, atOnce = reducedMotion): void {
    wakeFace.release(atOnce ? 0 : undefined);
    const wasSeated = seated;
    sleeping = false;
    seated = false;
    swapped = false;
    wanted = null;
    running = null;
    assets = "none";
    loadEpoch += 1;
    if (wasSeated) {
      fade(0, atOnce);
      const current = motion.current()?.id;
      // Under a covering clip, ending the watch keeps any later clip from returning to it.
      const clip = current && CHAIR_AND_TOOL_CLIP_IDS.has(current) ? current : CHAIR_CLIP.watch;
      motion.endStateMotion(clip, atOnce ? 0 : undefined);
    }
    emit(event);
  }

  /** Leaves the chair; `atOnce` drops the chair and its clip with no fade. */
  function cut(atOnce = false): void {
    if (seated || wanted) leave("left", atOnce || reducedMotion);
    else if (atOnce) fade(0, true);
  }

  function wakeUp(): void {
    if (!sleeping) return;
    sleeping = false;
    emit("awake");
  }

  function enterLoop(rest: ArmchairRest, fadeMs: number): void {
    at = rest;
    dozeS = 0;
    if (rest === "watch") {
      wakeUp();
    } else if (!reducedMotion) {
      sleeping = true;
      marks.showCue("zzz");
      emit(rest);
    }
    motion.playMotion({ id: REST_LOOP[rest], fade_ms: fadeMs });
  }

  /** Moves her on toward what is asked, from a loop or from a one-shot that just ended. */
  function advance(joining: boolean): void {
    const rest = wanted?.rest ?? null;
    if (at === "up" && !rest) {
      leave("left");
      return;
    }
    // Under reduced motion a rest is taken at once, with no one-shot.
    if (rest && reducedMotion) {
      running = null;
      wakeFace.release(0);
      if (at !== rest || motion.current()?.id !== REST_LOOP[rest]) enterLoop(rest, 0);
      return;
    }
    const step = armchairStep(at, rest);
    if (!step) {
      if (joining) enterLoop(rest!, XFADE_CLIP_JOIN_MS);
      return;
    }
    running = step;
    startling = step.clip === CHAIR_CLIP.wakeLight;
    motion.playMotion({ id: step.clip, fade_ms: joining ? XFADE_CLIP_JOIN_MS : step.fadeMs });
    if (step.mark) marks.showCue(step.mark);
  }

  function load(): void {
    assets = "loading";
    const epoch = ++loadEpoch;
    const ids = [...CHAIR_CLIP_IDS];
    Promise.all([model.load(), ...ids.map((id) => clips.preload(id))])
      .then(() => {
        const missing = ids.filter((id) => clips.duration(id) === null);
        if (missing.length > 0) throw new Error(`clips not loaded: ${missing.join(", ")}`);
        if (epoch === loadEpoch) assets = "ready";
      })
      .catch((err) => {
        if (epoch !== loadEpoch) return;
        deps.log.warn("armchair_failed", { error: String(err) });
        leave("failed");
      });
  }

  /** Reads the grounding's lift once this model's watch poses her fully; a fade from a tool clip does not count. */
  function noteSoleLift(): void {
    if (!seated || !vrm || soleLift !== null) return;
    const current = motion.current()?.id;
    if (current !== CHAIR_CLIP.watchIn && current !== CHAIR_CLIP.watch) return;
    if (motion.currentTime() === null || motion.groundedWeight() < 1) return;
    soleLift = vrm.scene.position.y;
  }

  /** Holds her wrists on the armrests, letting go as the chair fades. */
  function correctArms(): void {
    if (!vrm || opacity <= 0) return;
    if (seated) {
      const clip = motion.current()?.id;
      const timeS = motion.currentTime();
      // A clip has no time until it starts, and the one before still poses her then.
      if (clip && timeS !== null) posed = { clip, timeS, durationS: clips.duration(clip) ?? 0 };
    }
    if (posed) ik.apply(vrm, posed.clip, posed.timeS, posed.durationS, opacity);
  }

  /** Puts her in the chair: a sit-down, or the watching pose at once. */
  function sit(): void {
    seated = true;
    posed = null;
    model.place(scale);
    fade(1, reducedMotion);
    at = "up";
    advance(false);
    emit("sat");
  }

  /** The body is off the chair's clip: a one-shot never ended, or the clip is not the rest loop, a tool clip or a preview. */
  function lost(): boolean {
    const playing = motion.current();
    if (running) return playing?.id !== running.clip;
    if (!playing) return true;
    if (CHAIR_CLIP_IDS.has(playing.id)) return playing.id !== REST_LOOP[at as ArmchairRest];
    return !playing.transient && !SEATED_TOOL_CLIP_IDS.has(playing.id);
  }

  /** Starts over from the watching pose at her model's size, for a swapped model or a lost clip. */
  function reseat(): void {
    wakeFace.release(0);
    swapped = false;
    running = null;
    model.place(scale);
    enterLoop("watch", 0);
    advance(false);
  }

  /** One frame of the scene: seats or re-seats her once its chair and clips are in, and marks a doze. */
  function play(dt: number): void {
    if (assets === "none") load();
    if (assets !== "ready") return;
    // She sits down only from an ambient clip; a clip that holds her body plays out first.
    if (!seated && motion.current()?.kind !== "ambient") return;
    if (!seated) sit();
    else if (swapped || lost()) reseat();

    if (
      running?.clip === CHAIR_CLIP.wakeLight &&
      wanted?.turnSinceDoze &&
      (motion.currentTime() ?? 0) >= LIGHT_WAKE_NOD_S
    ) {
      running = null;
      enterLoop("watch", 400);
    }

    if (
      startling &&
      motion.current()?.id === CHAIR_CLIP.wakeLight &&
      (motion.currentTime() ?? 0) >= WAKE_LIGHT_STARTLED_S
    ) {
      startling = false;
      const face = wanted?.wakeFaces.light ?? null;
      if (face) wakeFace.hold("light", face);
    }

    if (sleeping) {
      const clip = motion.current()?.id;
      const timeS = motion.currentTime();
      if (
        timeS !== null &&
        ((clip === CHAIR_CLIP.wakeLight && timeS >= WAKE_LIGHT_AWAKE_S) ||
          (clip === CHAIR_CLIP.wakeDeep && timeS >= WAKE_DEEP_AWAKE_S))
      ) {
        wakeUp();
      }
    }

    const current = motion.current()?.id;
    if (!running && (at === "light_doze" || at === "deep_doze") && current === REST_LOOP[at]) {
      dozeS += reducedMotion ? 0 : dt;
      if (dozeS >= ZZZ_EVERY_S) {
        dozeS -= ZZZ_EVERY_S;
        marks.showCue("zzz");
      }
    }
  }

  const stopMotionWatch = motion.onMotionChange((event) => {
    if (event.type === "started" && event.motion.id !== CHAIR_CLIP.watch) wakeFace.release();
    if (!running) return;
    if (event.type === "ended") {
      if (event.reason !== "finished" || event.id !== running.clip) return;
      at = running.arrives;
      running = null;
      // Asked to wake during the nod, she skips the loop and still wakes from this depth.
      if (at === "deep_doze" && wanted?.rest !== "deep_doze") {
        sleeping = true;
        emit("deep_doze");
      }
      advance(true);
      if (
        event.id === CHAIR_CLIP.wakeDeep &&
        at === "watch" &&
        !running &&
        !reducedMotion &&
        wanted?.rest === "watch" &&
        motion.current()?.id === CHAIR_CLIP.watch
      ) {
        const face = wanted?.wakeFaces.deep ?? null;
        if (face) wakeFace.hold("deep", face);
      }
    } else if (event.motion.id !== running.clip) {
      // Another clip took the body, so the one-shot never ends: she counts as arrived.
      at = running.arrives;
      running = null;
      if (!wanted) cut();
    }
  });

  return {
    onVrmLoaded(next) {
      vrm = next;
      scale = armchairScale(next);
      soleLift = null;
      ik.onVrmLoaded(next, scale);
    },

    onVrmDisposed() {
      wakeFace.release(0);
      vrm = null;
      ik.onVrmDisposed();
      posed = null;
      swapped = seated;
      // Clips belong to the VRM: the next one loads its own on its first step.
      running = null;
      assets = "none";
      loadEpoch += 1;
    },

    set(next) {
      if (next) {
        const same = wanted?.rest === next.rest && wanted.reducedMotion === next.reducedMotion;
        wanted = next;
        reducedMotion = next.reducedMotion;
        if (same) return;
      } else {
        if (!wanted) return;
        wanted = null;
        if (!seated || reducedMotion) {
          leave("left");
          return;
        }
      }
      // A one-shot plays out before the next ask is taken up, except under reduced motion.
      if (seated && assets === "ready" && !swapped && (!running || reducedMotion)) advance(false);
    },

    cut,

    step(ctx) {
      if (fadeS < FADE_S) {
        fadeS = Math.min(FADE_S, fadeS + ctx.dt);
        opacity = fadeFrom + (fadeTo - fadeFrom) * surfaceEase(fadeS / FADE_S);
        model.setOpacity(opacity);
      }
      if (vrm && (wanted || seated)) play(ctx.dt);
      if (!seated || swapped || reducedMotion) {
        wakeFace.release(reducedMotion ? 0 : undefined);
      } else {
        wakeFace.step(ctx.dt, motion.currentTime() !== null);
      }
      noteSoleLift();
      correctArms();
    },

    isConverging: () => fadeS < FADE_S,

    on(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    // Not held for a swapped model until it is re-seated, so idle poses it while the clips load.
    heldPosture() {
      if (!seated || swapped) return null;
      const admitsTools = at === "watch" && !running;
      return {
        posture: "sitting",
        admitted: admitsTools ? CHAIR_AND_TOOL_CLIP_IDS : CHAIR_CLIP_IDS,
        // The tool clips hang her feet, so the grounding does not lift her in them.
        rootAt: {
          y: ARMCHAIR_ROOT_AT.y * scale + (soleLift ?? 0),
          z: ARMCHAIR_ROOT_AT.z * scale,
        },
      };
    },

    dispose() {
      wakeFace.release(0);
      stopMotionWatch();
      listeners.clear();
      model.dispose();
    },
  };
}
