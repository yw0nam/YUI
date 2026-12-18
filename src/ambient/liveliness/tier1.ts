/**
 * Tier 1 ambient engine — local liveliness such as blink / idle sway / breath / look-around.
 *
 * Always on, **backend-independent** (no network). It uses renderer hooks: `onTick`, before the mixer,
 * sets the blink expression (a clip's expression track then wins over it); `onBoneOffsets`, after the mixer,
 * adds bone (head/spine/chest) rotations on top of what the motion wrote; `onGazeShift` starts a blink;
 * `onAttentionNod` queues a listening nod. The frame hooks run just before vrm.update.
 *
 * Cue table:
 *  - blink         : skewed 1.2~7s (median 2.7s), 80/40/130ms, double blink, gaze-shift blink
 *  - idle_sway     : always, head/spine multi-frequency sine incl. spine roll
 *  - breath        : 4s period, chest/spine sine
 *  - look_around   : 15~40s wait, 2~4s target hold, then back to centre; yields while attention is active
 *  - sentence_start: one-shot nod or tilt on each sentence start (600ms cooldown)
 *  - listening_nod : one-shot pitch nod signal from attention, outside the sentence cooldown
 *  - idle_returned : one slight upward gaze ~900ms
 *  - clip          : sway, look-around, accent and idle_return fade out under a oneshot/reactive clip
 *
 * Pure cue math lives in ./cues.ts. Here we only handle timers, state, and VRM writes.
 */

import type { VRM } from "@pixiv/three-vrm";
import { Euler, type Object3D, Quaternion } from "three";
import type { LivelinessKnobs } from "../../config/validators/avatar/types";
import { type BoneOffsetFn, downPitchSign, type Renderer, type TickFn } from "../../renderer";
import * as cues from "./cues";

type AmbientCue =
  | "blink"
  | "idle_sway"
  | "breath"
  | "look_around"
  | "idle_returned"
  | "sentence_start";

export interface Tier1Engine {
  /** Apply the avatar config's liveliness knobs. */
  setConfig(knobs: LivelinessKnobs): void;
  /** Register the renderer hooks (blink on onTick, bones on onBoneOffsets) + start periodic cues. */
  start(): void;
  /** Trigger a one-shot cue (idle_returned, sentence_start). */
  trigger(cue: AmbientCue): void;
  /** Unregister both hooks + stop. */
  stop(): void;
}

const DEG = Math.PI / 180;
const IDLE_RETURN_AMP = -0.09; // slight upward on idle return

/** Moves a value toward target by at most step. */
const moveToward = (current: number, target: number, step: number): number =>
  current < target ? Math.min(target, current + step) : Math.max(target, current - step);

/** Capabilities resolved once per VRM (which bones/expressions exist). Re-resolved on hot-swap. */
interface Caps {
  head: Object3D | null;
  /** Multiplies a downward-positive head pitch into this VRM's rotation.x. */
  pitchSign: 1 | -1;
  spine: Object3D | null;
  chest: Object3D | null;
  /** Blink expression names to use (single 'blink', or blinkLeft/Right). */
  blinkNames: string[];
}

interface OneShot {
  /** Fixed within a tick. -1 = not yet started (fixed to the next tick's tMs). */
  startMs: number;
}

/** Live OS reduced-motion preference. False where matchMedia is unavailable. */
export function prefersReducedMotion(): boolean {
  try {
    return (
      typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  } catch {
    return false;
  }
}

export function createTier1Engine(renderer: Renderer, rng: cues.Rng = Math.random): Tier1Engine {
  let unsubTick: (() => void) | null = null;
  let unsubBones: (() => void) | null = null;
  let unsubGazeShift: (() => void) | null = null;
  let unsubAttentionNod: (() => void) | null = null;
  let started = false;
  // Absent until setConfig: no blink and no bone offsets before the avatar config arrives.
  let knobs: LivelinessKnobs | null = null;

  // Per-VRM cache
  let capsVrm: VRM | null = null;
  let caps: Caps | null = null;

  // blink state (in ms, ctx.elapsed*1000). A null next time is scheduled on the next tick.
  let nextBlinkAtMs: number | null = null;
  let blinkStartMs: number | null = null;
  // True while the next blink is the second of a double blink (it never rolls again).
  let blinkIsEcho = false;
  // A gaze shift asked for a blink on the next tick.
  let gazeBlinkPending = false;
  let lastGazeBlinkAtMs: number | null = null;

  // look_around state
  let lookPhase: "wait" | "hold" = "wait";
  let nextLookAtMs: number | null = null;
  let lookTargetYaw = 0;
  let lookTargetPitch = 0;
  let lookYaw = 0;
  let lookPitch = 0;

  // sentence-start accent and the attention listening nod
  let accentPending = false;
  let nodPending = false;
  let lastAccentAtMs: number | null = null;
  let accent: {
    startMs: number;
    durationMs: number;
    pitch: number;
    roll: number;
  } | null = null;

  // clip attenuation: 1 = full ambient liveliness, 0 = fully yielded to a clip
  let driftWeight = 1;
  let breathWeight = 1;

  // one-shot cues
  const oneShots: OneShot[] = [];

  /** Starts a nod accent with the accent knobs, stamping the sentence-accent cooldown. */
  const startNod = (tMs: number, durationMs?: number): void => {
    if (!knobs) return;
    const duration = durationMs ?? cues.randRange(knobs.accent_min_ms, knobs.accent_max_ms, rng);
    const amp = cues.randRange(knobs.accent_nod_min_deg, knobs.accent_nod_max_deg, rng) * DEG;
    accent = { startMs: tMs, durationMs: duration, pitch: amp, roll: 0 };
    lastAccentAtMs = tMs;
  };

  // scratch for the rotation turned into a delta each frame
  const euler = new Euler();
  const quat = new Quaternion();

  // reduced-motion (reflected live)
  let reduce = prefersReducedMotion();
  let mql: MediaQueryList | null = null;
  const onReduceChange = (e: MediaQueryListEvent): void => {
    reduce = e.matches;
    if (started) renderer.setGazeSaccades(!reduce);
  };
  const onGazeShift = (): void => {
    gazeBlinkPending = true;
  };
  const onAttentionNod = (): void => {
    // A nod queued while its bone tick is skipped would otherwise play when motion returns.
    if (!reduce && knobs) nodPending = true;
  };

  function resolveCaps(vrm: VRM): Caps {
    const h = vrm.humanoid;
    const head = h?.getNormalizedBoneNode("head") ?? null;
    // Some models lack chest, so fall back upperChest→chest.
    const chest =
      h?.getNormalizedBoneNode("upperChest") ?? h?.getNormalizedBoneNode("chest") ?? null;
    const spine = h?.getNormalizedBoneNode("spine") ?? null;

    const em = vrm.expressionManager;
    let blinkNames: string[] = [];
    if (em) {
      if (em.getExpression("blink")) {
        blinkNames = ["blink"];
      } else {
        const pair: string[] = [];
        if (em.getExpression("blinkLeft")) pair.push("blinkLeft");
        if (em.getExpression("blinkRight")) pair.push("blinkRight");
        blinkNames = pair;
      }
    }
    return { head, pitchSign: downPitchSign(vrm), spine, chest, blinkNames };
  }

  /** The live VRM's caps, re-resolved only when the model is hot-swapped. */
  function capsFor(vrm: VRM): Caps {
    if (vrm !== capsVrm) {
      capsVrm = vrm;
      caps = resolveCaps(vrm);
    }
    return caps!;
  }

  /** Pre-mixer: the blink expression, so a clip's own expression track still wins over it. */
  const blinkTick: TickFn = (ctx) => {
    if (!knobs) return;
    const k = knobs;
    const { vrm } = ctx;
    const tMs = ctx.elapsed * 1000;
    const c = capsFor(vrm);

    // Gaze-shift blink starts on the tick after the shift, past its cooldown.
    if (gazeBlinkPending) {
      const allowed =
        !reduce &&
        blinkStartMs === null &&
        !blinkIsEcho &&
        (lastGazeBlinkAtMs === null || tMs - lastGazeBlinkAtMs >= k.gaze_shift_blink_cooldown_ms);
      gazeBlinkPending = false;
      if (allowed) {
        blinkStartMs = tMs;
        lastGazeBlinkAtMs = tMs;
        blinkIsEcho = false;
      }
    }

    // kept even under reduced-motion — blinking is not vestibular stimulation
    nextBlinkAtMs ??= tMs + cues.nextBlinkDelay(k, rng);
    if (blinkStartMs === null && tMs >= nextBlinkAtMs) {
      blinkStartMs = tMs;
    }
    let blinkW = 0;
    if (blinkStartMs !== null) {
      const e = tMs - blinkStartMs;
      blinkW = cues.blinkEnvelope(e, k);
      if (e >= cues.blinkDurationMs(k)) {
        const wasEcho = blinkIsEcho;
        blinkStartMs = null;
        if (!wasEcho && k.double_blink_chance > 0 && rng() < k.double_blink_chance) {
          nextBlinkAtMs =
            tMs + cues.randRange(k.double_blink_gap_min_ms, k.double_blink_gap_max_ms, rng);
          blinkIsEcho = true;
        } else {
          nextBlinkAtMs = tMs + cues.nextBlinkDelay(k, rng);
          blinkIsEcho = false;
        }
      }
    }
    if (vrm.expressionManager) {
      for (const name of c.blinkNames) vrm.expressionManager.setValue(name, blinkW);
    }
  };

  /** Post-mixer: ambient bone turns on top of what the motion wrote. */
  const tick: BoneOffsetFn = (ctx, add) => {
    const { dt, elapsed } = ctx;

    // reduced-motion: keep only blink; the bones stay as the motion wrote them.
    if (reduce) return;
    if (!knobs) return;
    const k = knobs;
    const c = capsFor(ctx.vrm);
    const tMs = elapsed * 1000;

    // ── clip attenuation ──
    const kind = renderer.getCurrentMotion()?.kind;
    const clipActive = kind === "oneshot" || kind === "reactive";
    const step = (dt * 1000) / k.clip_ramp_ms;
    driftWeight = moveToward(driftWeight, clipActive ? 0 : 1, step);
    breathWeight = moveToward(breathWeight, clipActive ? k.clip_breath_weight : 1, step);

    // ── idle_sway ──
    const sway = cues.swayOffsets(elapsed, k);

    // ── breath ──
    const breath = cues.breathOffset(elapsed, k) * k.breath_deg * DEG * breathWeight;

    // ── look_around ── wait → hold the target → back to centre, damped every frame
    if (renderer.isAttentionActive()) {
      lookPhase = "wait";
      lookTargetYaw = 0;
      lookTargetPitch = 0;
      nextLookAtMs = null;
    } else {
      nextLookAtMs ??= tMs + cues.nextLookDelay(k, rng);
      if (tMs >= nextLookAtMs) {
        if (lookPhase === "wait") {
          const t = cues.nextLookTarget(k, rng);
          lookTargetYaw = t.yaw;
          lookTargetPitch = t.pitch;
          lookPhase = "hold";
          nextLookAtMs =
            tMs + cues.randRange(k.look_hold_min_s * 1000, k.look_hold_max_s * 1000, rng);
        } else {
          lookTargetYaw = 0;
          lookTargetPitch = 0;
          lookPhase = "wait";
          nextLookAtMs = tMs + cues.nextLookDelay(k, rng);
        }
      }
    }
    lookYaw = cues.damp(lookYaw, lookTargetYaw, k.look_smooth, dt);
    lookPitch = cues.damp(lookPitch, lookTargetPitch, k.look_smooth, dt);

    // ── sentence-start accent ──
    if (accentPending) {
      accentPending = false;
      if (lastAccentAtMs === null || tMs - lastAccentAtMs >= k.accent_cooldown_ms) {
        const durationMs = cues.randRange(k.accent_min_ms, k.accent_max_ms, rng);
        if (rng() < 0.5) {
          startNod(tMs, durationMs);
        } else {
          const amp = cues.randRange(k.accent_tilt_min_deg, k.accent_tilt_max_deg, rng) * DEG;
          const sign = rng() < 0.5 ? 1 : -1;
          accent = { startMs: tMs, durationMs, pitch: 0, roll: sign * amp };
          lastAccentAtMs = tMs;
        }
      }
    }

    // ── attention listening nod ── one shot on the sentence accent's nod branch
    if (nodPending) {
      nodPending = false;
      if (accent === null) startNod(tMs);
    }
    let accentPitch = 0;
    let accentRoll = 0;
    if (accent) {
      const e = tMs - accent.startMs;
      if (e >= accent.durationMs) {
        accent = null;
      } else {
        const w = cues.bobEnvelope(e, accent.durationMs);
        accentPitch = accent.pitch * w;
        accentRoll = accent.roll * w;
      }
    }

    // ── Compose one-shot cues + drop expired ones ──
    let bobPitch = 0;
    for (let i = oneShots.length - 1; i >= 0; i--) {
      const os = oneShots[i];
      if (os.startMs < 0) os.startMs = tMs; // fix the start time on the first tick
      const e = tMs - os.startMs;
      bobPitch += IDLE_RETURN_AMP * cues.bobEnvelope(e, cues.IDLE_RETURNED_MS);
      if (e >= cues.IDLE_RETURNED_MS) oneShots.splice(i, 1);
    }

    // ── After composing, add the turns on top of what the motion wrote ──
    if (c.head) {
      add(
        c.head,
        quat.setFromEuler(
          euler.set(
            c.pitchSign *
              ((sway.headPitch * k.sway_head_pitch_deg * DEG + lookPitch + bobPitch + accentPitch) *
                driftWeight), // x = pitch
            (sway.headYaw * k.sway_head_yaw_deg * DEG + lookYaw) * driftWeight, // y = yaw
            (sway.headRoll * k.sway_head_roll_deg * DEG + accentRoll) * driftWeight, // z = roll
          ),
        ),
      );
    }
    // Distribute breath/sway across spine and chest (chest breathes more).
    if (c.spine) {
      add(
        c.spine,
        quat.setFromEuler(
          euler.set(
            sway.spinePitch * k.sway_spine_pitch_deg * DEG * driftWeight +
              breath * k.breath_spine_share,
            0,
            sway.spineRoll * k.sway_spine_roll_deg * DEG * driftWeight,
          ),
        ),
      );
    }
    if (c.chest) {
      add(c.chest, quat.setFromEuler(euler.set(breath * (1 - k.breath_spine_share), 0, 0)));
    }
  };

  return {
    setConfig(next) {
      knobs = next;
      nextBlinkAtMs = null;
      nextLookAtMs = null;
      lookPhase = "wait";
      lookTargetYaw = 0;
      lookTargetPitch = 0;
    },
    start() {
      if (started) return;
      started = true;
      reduce = prefersReducedMotion();
      renderer.setGazeSaccades(!reduce);
      try {
        if (typeof matchMedia === "function") {
          mql = matchMedia("(prefers-reduced-motion: reduce)");
          mql.addEventListener("change", onReduceChange);
        }
      } catch {
        /* matchMedia unavailable (tests, etc.) — ignore */
      }
      unsubTick = renderer.onTick(blinkTick);
      unsubBones = renderer.onBoneOffsets(tick);
      unsubGazeShift = renderer.onGazeShift(onGazeShift);
      unsubAttentionNod = renderer.onAttentionNod(onAttentionNod);
    },
    trigger(cue) {
      // Queue one-shots only (periodic cues are automatic). startMs is fixed on the next tick (-1 sentinel).
      if (cue === "idle_returned") oneShots.push({ startMs: -1 });
      if (cue === "sentence_start" && !reduce && knobs) accentPending = true;
      // blink/idle_sway/breath/look_around are handled by the periodic engine — no-op.
    },
    stop() {
      started = false;
      renderer.setGazeSaccades(false);
      if (unsubTick) {
        unsubTick();
        unsubTick = null;
      }
      if (unsubBones) {
        unsubBones();
        unsubBones = null;
      }
      if (unsubGazeShift) {
        unsubGazeShift();
        unsubGazeShift = null;
      }
      if (unsubAttentionNod) {
        unsubAttentionNod();
        unsubAttentionNod = null;
      }
      if (mql) {
        mql.removeEventListener("change", onReduceChange);
        mql = null;
      }
      accentPending = false;
      nodPending = false;
      accent = null;
      lastAccentAtMs = null;
      blinkStartMs = null;
      blinkIsEcho = false;
      gazeBlinkPending = false;
      lastGazeBlinkAtMs = null;
      nextBlinkAtMs = null;
      lookPhase = "wait";
      nextLookAtMs = null;
      lookTargetYaw = 0;
      lookTargetPitch = 0;
      lookYaw = 0;
      lookPitch = 0;
      driftWeight = 1;
      breathWeight = 1;
      oneShots.length = 0;
    },
  };
}
