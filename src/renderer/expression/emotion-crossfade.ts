/**
 * Emotion crossfade — the stateful VRM-expression blend layer over the pure
 * ./emotion-resolver math.
 *
 * Owns the in-flight crossfade state, the resolver, and the per-model has-expression
 * predicate. Which face is held, the rest beneath it, and the face hold live in
 * ./face-leases; face-blink owns every write to the lid expressions. step() writes
 * only non-lid expression weights; sampleAt() hands the blended lids and blink
 * gate/comp to face-blink. Never touches lookAt/mouth keys.
 */

import type { VRM } from "@pixiv/three-vrm";
import { type BlinkMode, type EmotionRegistry, isLidExpressionKey } from "../../contract";
import { isEmotionResolvable } from "./emotion-resolvability";
import {
  createEmotionResolver,
  type EmotionResolver,
  type FaceVariant,
  type RenderEmotionSignal,
  type ResolvedEmotion,
} from "./emotion-resolver";

/** Logger surface the emotion path needs (matches the renderer logger). */
interface EmotionLog {
  warn(event: string, fields?: Record<string, unknown>): void;
  error(event: string, fields?: Record<string, unknown>): void;
}

interface EmotionCrossfadeDeps {
  /** The live VRM (or undefined) — read fresh each call; never cached across frames. */
  getVrm: () => VRM | undefined;
  /** Frame clock in ms (elapsed*1000) — read live so step/setEmotion share the same value. */
  getElapsedMs: () => number;
  /** Initial registry (configs/emotion_registry.json), if injected at construction. */
  registry?: EmotionRegistry;
  /** Random source for variant selection. Default: Math.random */
  rng?: () => number;
  log: EmotionLog;
}

/** Blended face state handed to face-blink at a frame clock time. */
export interface FaceSample {
  /** Blended non-lid expression weights. */
  nonLid: Record<string, number>;
  /** Blended lid expression weights (`blink`, `blinkLeft`, `blinkRight`). */
  lids: Record<string, number>;
  /** 1 lets ambient blink show, 0 suppresses it. */
  gate: number;
  /** 0 lets an override soften the lid, 1 composes the lid over it. */
  comp: number;
}

export interface EmotionCrossfade {
  /**
   * Advance one frame — call after mixer.update, before vrm.update, so the
   * weights land in this frame's expressionManager.update() (inside vrm.update).
   */
  step(dt: number): void;
  /** Resolve → retarget from the current blend → start the crossfade; returns the chosen candidate. */
  setEmotion(emotion: RenderEmotionSignal): FaceVariant | null;
  /** Blended face weights, lids and blink gate/comp at the given frame clock time (ms). */
  sampleAt(nowMs: number): FaceSample;
  /** Inject/replace the registry, then recompute the has-expression predicate + resolver. */
  setRegistry(registry: EmotionRegistry): void;
  /** Whether the loaded body (or, before one loads, the registry) can show this emotion id. */
  canResolveEmotion(id: string): boolean;
  /** VRM load hook — recomputes the per-model predicate + resolver. */
  onVrmLoaded(): void;
  /** Drop the in-flight crossfade (hotswap/dispose) so it can't write to a disposed VRM. */
  reset(): void;
  /** True while a crossfade is in flight — gates the idle frame cap. */
  isFading(): boolean;
}

/** Gate and composition for a blink mode: allow lets ambient show, suppress gates it, floor/suppress compose. */
function blinkGateComp(mode: BlinkMode): { gate: number; comp: number } {
  if (mode === "allow") return { gate: 1, comp: 0 };
  if (mode === "floor") return { gate: 1, comp: 1 };
  return { gate: 0, comp: 1 };
}

export function createEmotionCrossfade(deps: EmotionCrossfadeDeps): EmotionCrossfade {
  const { getVrm, getElapsedMs, log } = deps;

  let emotionRegistry: EmotionRegistry | undefined = deps.registry;
  let emotionResolver: EmotionResolver | undefined;
  /** Expression existence predicate for the current VRM (recomputed on each hotswap). */
  let hasExpressionCache: ((k: string) => boolean) | undefined;

  /**
   * In-flight face state (null if none):
   *  - target: weights the chosen candidate asks for (non-lid scaled, lid raw).
   *  - targetGate/targetComp: the candidate's blink mode.
   *  - start: blended weights when the fade started; keys missing from target fade out.
   *  - startGate/startComp: blended gate/comp when the fade started.
   *  - startMs/durationMs: frame clock (elapsed*1000) basis — start and duration.
   */
  let face: {
    target: Record<string, number>;
    targetGate: number;
    targetComp: number;
    start: Record<string, number>;
    startGate: number;
    startComp: number;
    startMs: number;
    durationMs: number;
  } | null = null;

  const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

  /**
   * Recomputes the expression existence predicate for the current VRM and regenerates the resolver.
   * The existence set is per-model so it must be rebuilt on each VRM load.
   */
  function recompute(): void {
    const currentVrm = getVrm();
    hasExpressionCache = (k: string): boolean =>
      currentVrm?.expressionManager?.getExpression(k) != null;
    if (emotionRegistry) {
      emotionResolver = createEmotionResolver(emotionRegistry, {
        hasExpression: hasExpressionCache,
        rng: deps.rng,
      });
    }
  }

  /** Blends every active key, the blink gate and the composition at `now`. */
  function blendAt(now: number): {
    t: number;
    weights: Record<string, number>;
    gate: number;
    comp: number;
  } {
    const active = face!;
    const t = clamp01((now - active.startMs) / Math.max(1, active.durationMs));
    const weights: Record<string, number> = {};
    for (const key of new Set([...Object.keys(active.start), ...Object.keys(active.target)])) {
      weights[key] = lerp(active.start[key] ?? 0, active.target[key] ?? 0, t);
    }
    return {
      t,
      weights,
      gate: lerp(active.startGate, active.targetGate, t),
      comp: lerp(active.startComp, active.targetComp, t),
    };
  }

  function sampleAt(nowMs: number): FaceSample {
    if (!face) return { nonLid: {}, lids: {}, gate: 1, comp: 0 };
    const blended = blendAt(nowMs);
    const nonLid: Record<string, number> = {};
    const lids: Record<string, number> = {};
    for (const [key, weight] of Object.entries(blended.weights)) {
      if (isLidExpressionKey(key)) lids[key] = weight;
      else nonLid[key] = weight;
    }
    return { nonLid, lids, gate: blended.gate, comp: blended.comp };
  }

  /**
   * Advance emotion crossfade one frame — called after mixer.update, before vrm.update.
   * Writes only non-lid keys; lid keys stay for face-blink.
   */
  function step(_dt: number): void {
    const currentVrm = getVrm();
    if (!face || !currentVrm) return;
    const em = currentVrm.expressionManager;
    if (!em) return;
    try {
      const active = face;
      const blended = blendAt(getElapsedMs());
      const keys = new Set([...Object.keys(active.start), ...Object.keys(active.target)]);
      const departing: string[] = [];
      for (const key of keys) {
        if (isLidExpressionKey(key)) continue;
        if (Object.hasOwn(active.target, key)) em.setValue(key, blended.weights[key]!);
        else if (blended.t < 1) em.setValue(key, blended.weights[key]!);
        else departing.push(key);
      }
      if (blended.t >= 1) {
        // Zero each departing key once and drop it so later frames write only the target.
        for (const key of departing) em.setValue(key, 0);
        active.start = { ...active.target };
        active.startGate = active.targetGate;
        active.startComp = active.targetComp;
      }
    } catch (err) {
      log.error("step_emotion", { error: String(err) });
    }
  }

  /** Retarget from the current blend and start the crossfade. */
  function retarget(resolved: ResolvedEmotion): boolean {
    const em = getVrm()?.expressionManager;
    if (!em) return false;
    const now = getElapsedMs();
    const current = sampleAt(now);
    const { gate, comp } = blinkGateComp(resolved.blink);
    face = {
      target: { ...resolved.keys },
      targetGate: gate,
      targetComp: comp,
      start: { ...current.nonLid, ...current.lids },
      startGate: current.gate,
      startComp: current.comp,
      startMs: now,
      durationMs: resolved.transition_ms,
    };
    return true;
  }

  /** setEmotion implementation — resolve → retarget from current blend → start crossfade. */
  function setEmotion(emotion: RenderEmotionSignal): FaceVariant | null {
    if (!emotionResolver || !emotionRegistry) {
      log.warn("set_emotion_no_registry");
      return null;
    }

    try {
      const resolved = emotionResolver.resolve(emotion);
      return retarget(resolved) ? resolved.variant : null;
    } catch (err) {
      log.error("set_emotion", { error: String(err) });
      return null;
    }
  }

  function setRegistry(registry: EmotionRegistry): void {
    emotionRegistry = registry;
    // Recompute existence predicate for current VRM + regenerate resolver.
    recompute();
  }

  /** Neutral always; before a body loads every registry id; after, ids the body can resolve. */
  function canResolveEmotion(id: string): boolean {
    const loaded = getVrm() !== undefined;
    const body = loaded
      ? { loaded, hasKey: hasExpressionCache ?? (() => false) }
      : { loaded, hasKey: () => true };
    return isEmotionResolvable(id, emotionRegistry, body);
  }

  return {
    step,
    setEmotion,
    sampleAt,
    setRegistry,
    canResolveEmotion,
    onVrmLoaded() {
      // Recompute only when a registry is present.
      if (emotionRegistry) recompute();
    },
    reset() {
      face = null;
    },
    isFading() {
      if (!face) return false;
      return clamp01((getElapsedMs() - face.startMs) / Math.max(1, face.durationMs)) < 1;
    },
  };
}
