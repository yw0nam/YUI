/**
 * Emotion crossfade — the stateful VRM-expression apply layer over the pure
 * ./emotion-resolver math.
 *
 * Owns the in-flight crossfade state, the rest the face falls back to, the resolver,
 * and the per-model has-expression predicate. step() manually lerps target/prev
 * expression weights each frame (no three-vrm built-in interpolation); outside it, the
 * frame gate reads isFading() and the resting face reads isAtRest(). Never touches
 * blink/lookAt/mouth keys (ambient/lipsync own those).
 */

import type { VRM } from "@pixiv/three-vrm";
import type { EmotionId, EmotionRegistry } from "../../contract";
import {
  createEmotionResolver,
  type EmotionResolver,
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
  log: EmotionLog;
}

export interface EmotionCrossfade {
  /**
   * Advance one frame — call after mixer.update, before vrm.update, so the
   * weights land in this frame's expressionManager.update() (inside vrm.update).
   */
  step(dt: number): void;
  /** Resolve → retarget from the current blend → start the crossfade. null is a NO-OP. */
  setEmotion(emotion: RenderEmotionSignal | null): void;
  /** The expression her face rests on while no cue owns it; null rests on neutral. */
  setRest(rest: { id: EmotionId; weight: number } | null): void;
  /** Ease to the rest, or to neutral when nothing rests. */
  easeToRest(durationMs?: number): void;
  /** True while the last target was the rest, or nothing was ever set. */
  isAtRest(): boolean;
  /** Inject/replace the registry, then recompute the has-expression predicate + resolver. */
  setRegistry(registry: EmotionRegistry): void;
  /** VRM load hook — recomputes the per-model predicate + resolver and applies the rest to the new model. */
  onVrmLoaded(): void;
  /** Drop the in-flight crossfade (hotswap/dispose) so it can't write to a disposed VRM. */
  reset(): void;
  /** True while a crossfade is in flight — gates the idle frame cap. */
  isFading(): boolean;
}

/** Slow default ease to the rest (ms) — gentle drift, not the snappy 250ms cue crossfade. */
const DEFAULT_REST_EASE_MS = 1000;

export function createEmotionCrossfade(deps: EmotionCrossfadeDeps): EmotionCrossfade {
  const { getVrm, getElapsedMs, log } = deps;

  let emotionRegistry: EmotionRegistry | undefined = deps.registry;
  let emotionResolver: EmotionResolver | undefined;
  /** Expression existence predicate for the current VRM (recomputed on each hotswap). */
  let hasExpressionCache: ((k: string) => boolean) | undefined;
  /** The expression the face rests on while no cue owns it; null rests on neutral. */
  let rest: { id: EmotionId; weight: number } | null = null;
  /** True while the last target was the rest, or nothing was ever set. */
  let atRest = true;
  /** Every expression this layer left above zero, with its last written weight. */
  const applied = new Map<string, number>();
  /**
   * In-flight emotion crossfade state (null if none).
   *  - prevKey: prior expression key fading out (null if none).
   *  - prevWeightAtStart: prev weight at fade start (prevents mid-retarget pop).
   *  - targetKey/targetWeight: fade-in target key/weight.
   *  - startTargetW: target weight at fade start (starts from current blend on retarget).
   *  - startMs/durationMs: frame clock (elapsed*1000) basis — start and duration.
   *  - curPrevW/curTargetW: current frame applied weight (reused as retarget starting point).
   */
  let emotionXfade: {
    prevKey: string | null;
    prevWeightAtStart: number;
    targetKey: string;
    targetWeight: number;
    startTargetW: number;
    startMs: number;
    durationMs: number;
    curPrevW: number;
    curTargetW: number;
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
      });
    }
  }

  /**
   * Advance emotion crossfade one frame — called after mixer.update, before vrm.update.
   * Manually lerps target/prev weight each frame (no three-vrm built-in interpolation).
   * Never touches blink/blinkLeft/blinkRight/lookAt/mouth keys (owned by ambient/lipsync).
   */
  function step(_dt: number): void {
    const currentVrm = getVrm();
    if (!emotionXfade || !currentVrm) return;
    const em = currentVrm.expressionManager;
    if (!em) return;
    try {
      const x = emotionXfade;
      const now = getElapsedMs();
      const t = clamp01((now - x.startMs) / Math.max(1, x.durationMs));
      x.curTargetW = lerp(x.startTargetW, x.targetWeight, t);
      x.curPrevW = lerp(x.prevWeightAtStart, 0, t);

      em.setValue(x.targetKey, x.curTargetW);
      applied.set(x.targetKey, x.curTargetW);
      if (x.prevKey && x.prevKey !== x.targetKey) {
        em.setValue(x.prevKey, x.curPrevW);
        applied.set(x.prevKey, x.curPrevW);
      }

      if (t >= 1) {
        // Drop prev key to 0 once and detach; target continues to be held every frame.
        if (x.prevKey && x.prevKey !== x.targetKey) {
          em.setValue(x.prevKey, 0);
          applied.delete(x.prevKey);
        }
        x.prevKey = null;
        x.curPrevW = 0;
        // Pin target weight — continues to be reapplied in subsequent frames.
        x.startTargetW = x.targetWeight;
        x.curTargetW = x.targetWeight;
      }
    } catch (err) {
      log.error("step_emotion", { error: String(err) });
    }
  }

  /**
   * Retarget from the current blend and start the crossfade. Every expression that is
   * neither the new target nor the one fading out is zeroed, so a quick retarget chain
   * leaves no orphan at a partial weight.
   */
  function retarget(resolved: ResolvedEmotion): boolean {
    const em = getVrm()?.expressionManager;
    if (!em) return false;
    const now = getElapsedMs();
    const current = emotionXfade;
    const sameKey = current?.targetKey === resolved.vrm_expression;
    const prevKey = sameKey ? (current?.prevKey ?? null) : (current?.targetKey ?? null);
    const prevWeightAtStart = sameKey ? (current?.curPrevW ?? 0) : (current?.curTargetW ?? 0);
    const startTargetW = applied.get(resolved.vrm_expression) ?? 0;

    for (const key of applied.keys()) {
      if (key === resolved.vrm_expression || key === prevKey) continue;
      em.setValue(key, 0);
      applied.delete(key);
    }

    emotionXfade = {
      prevKey,
      prevWeightAtStart,
      targetKey: resolved.vrm_expression,
      targetWeight: resolved.intensity,
      startTargetW,
      startMs: now,
      durationMs: resolved.transition_ms,
      curPrevW: prevWeightAtStart,
      curTargetW: startTargetW,
    };
    return true;
  }

  /** setEmotion implementation — resolve → retarget from current blend → start crossfade. */
  function setEmotion(emotion: RenderEmotionSignal | null): void {
    // "If no emotion, retain prior expression" — null is a NO-OP.
    // Only explicit {id:"neutral"} transitions to neutral.
    if (emotion === null) return;

    if (!emotionResolver || !emotionRegistry) {
      log.warn("set_emotion_no_registry");
      return;
    }

    try {
      if (retarget(emotionResolver.resolve(emotion))) atRest = false;
    } catch (err) {
      log.error("set_emotion", { error: String(err) });
    }
  }

  /** The expression the face falls back to; the next update applies it. */
  function setRest(next: { id: EmotionId; weight: number } | null): void {
    rest = next ? { id: next.id, weight: clamp01(next.weight) } : null;
  }

  /** Ease to the rest's expression at its weight, or to neutral when nothing rests. */
  function easeToRest(durationMs?: number): void {
    if (!emotionResolver || !emotionRegistry) {
      log.warn("set_emotion_no_registry");
      return;
    }
    const transition_ms = Math.max(0, durationMs ?? DEFAULT_REST_EASE_MS);
    const target: RenderEmotionSignal = rest
      ? { id: rest.id, intensity: rest.weight, transition_ms }
      : { id: "neutral", transition_ms };
    try {
      if (retarget(emotionResolver.resolve(target))) atRest = true;
    } catch (err) {
      log.error("set_emotion", { error: String(err) });
    }
  }

  function setRegistry(registry: EmotionRegistry): void {
    emotionRegistry = registry;
    // Recompute existence predicate for current VRM + regenerate resolver.
    recompute();
    // A registry that arrives after the model must still reach the rest, or a Mood would sit at neutral.
    if (atRest && rest) easeToRest();
  }

  return {
    step,
    setEmotion,
    setRest,
    easeToRest,
    isAtRest() {
      return atRest;
    },
    setRegistry,
    onVrmLoaded() {
      // Recompute only when a registry is present.
      if (emotionRegistry) recompute();
      // A new model starts blank; a rest must reach it or a Mood would sit at neutral.
      if (rest && emotionResolver) easeToRest();
    },
    reset() {
      emotionXfade = null;
      applied.clear();
      atRest = true;
    },
    isFading() {
      if (!emotionXfade) return false;
      return (
        clamp01((getElapsedMs() - emotionXfade.startMs) / Math.max(1, emotionXfade.durationMs)) < 1
      );
    },
  };
}
