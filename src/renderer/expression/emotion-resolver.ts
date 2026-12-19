/**
 * EmotionResolver — picks the face candidate and weights for an emotion.
 * NO three.js import. No rendering side-effects.
 *
 * Responsibility: registry lookup + choose the first candidate whose keys all exist on the
 * model + choose a variant (requested or uniform random across the base and available
 * variants) + scale non-lid weights by intensity + clamp/default the render knobs. Always
 * returns a non-null ResolvedEmotion; unresolved faces fall back to neutral.
 */

import {
  type BlinkMode,
  type EmotionCandidate,
  type EmotionId,
  type EmotionRegistry,
  type EmotionRegistryEntry,
  type EmotionSignal,
  EXPRESS_STRENGTH_INTENSITY,
  isExpressStrength,
  isLidExpressionKey,
} from "../../contract";
import { createLogger } from "../../logger";

const log = createLogger("emotion-resolver");

// ─────────────────────────────────────────────────────────────────────────────
// Public types
// ─────────────────────────────────────────────────────────────────────────────

/** Which candidate of an entry was shown: the base candidate or an index into `variants`. */
export type FaceVariant = "base" | number;

/**
 * Renderer-local emotion signal. The wire carries the id and its strength; the resolver maps
 * strength to intensity, and the playback knobs below are local callers (the rest ease, devtools preview).
 */
export interface RenderEmotionSignal extends EmotionSignal {
  /** 0.0~1.0, default 1.0. Clamped with a warning if out of range. */
  intensity?: number;
  /** Transition time in milliseconds, default 250. */
  transition_ms?: number;
  /** Request a fixed candidate: `"base"` or an index into `variants`. Absent picks at random. */
  variant?: FaceVariant;
}

export interface ResolvedEmotion {
  id: EmotionId;
  /** Chosen candidate's weights: lid keys keep their weight, the rest scale by intensity. */
  keys: Record<string, number>;
  /** How the face treats ambient blink. */
  blink: BlinkMode;
  /** The candidate chosen: `"base"` or an index into `variants`. */
  variant: FaceVariant;
  /** clamped to [0, 1] */
  intensity: number;
  /** >= 0, default 250 */
  transition_ms: number;
}

interface EmotionResolverOptions {
  /** Checks if the given expression key exists in the VRM model. Default: () => true */
  hasExpression?: (key: string) => boolean;
  /** Warns on unregistered id / intensity clamp / strength outside the scale. Default: logger.warn */
  warn?: (m: string) => void;
  /** Random source for variant selection. Default: Math.random */
  rng?: () => number;
}

export interface EmotionResolver {
  /** Always non-null — returns neutral even if unregistered / no candidate matches. */
  resolve(signal: RenderEmotionSignal): ResolvedEmotion;
  /** Whether `id` is neutral or has a candidate whose keys all exist on the body. */
  canResolve(id: string): boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

const INTENSITY_MIN = 0;
const INTENSITY_MAX = 1;
const DEFAULT_INTENSITY = 1;
const DEFAULT_TRANSITION_MS = 250;
/** Face shown when no emotion candidate resolves to keys the model has. */
const NEUTRAL_CANDIDATE: EmotionCandidate = { keys: { neutral: 1 }, blink: "allow" };

// ─────────────────────────────────────────────────────────────────────────────
// Factory
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Creates an EmotionResolver backed by the given registry.
 *
 * - hasExpression: checks VRM model expression existence (enables deterministic tests when injected),
 *   default () => true.
 * - warn: warns on unregistered id / intensity clamp / strength outside the scale; default logger.warn.
 * - rng: draws the variant when none is requested; default Math.random.
 */
export function createEmotionResolver(
  registry: EmotionRegistry,
  opts?: EmotionResolverOptions,
): EmotionResolver {
  const hasExpression = opts?.hasExpression ?? (() => true);
  const warn = opts?.warn ?? ((m: string) => log.warn(m));
  const rng = opts?.rng ?? Math.random;

  const keysExist = (keys: Record<string, number>): boolean =>
    Object.keys(keys).every((key) => hasExpression(key));

  /** Picks the base candidate or a requested/random available variant. */
  function chooseCandidate(
    entry: EmotionRegistryEntry,
    requested: FaceVariant | undefined,
  ): { candidate: EmotionCandidate; variant: FaceVariant } | null {
    const base = entry.candidates.find((candidate) => keysExist(candidate.keys));
    if (!base) return null;
    const availableVariants = (entry.variants ?? [])
      .map((candidate, index) => ({ candidate, variant: index }))
      .filter(({ candidate }) => keysExist(candidate.keys));
    const pool: Array<{ candidate: EmotionCandidate; variant: FaceVariant }> = [
      { candidate: base, variant: "base" },
      ...availableVariants,
    ];
    if (requested === "base") return pool[0]!;
    if (typeof requested === "number") {
      return availableVariants.find(({ variant }) => variant === requested) ?? pool[0]!;
    }
    if (pool.length === 1) return pool[0]!;
    const index = Math.min(pool.length - 1, Math.max(0, Math.floor(rng() * pool.length)));
    return pool[index]!;
  }

  /** Scales non-lid keys by intensity; lid keys keep their weight. */
  function scaleKeys(keys: Record<string, number>, intensity: number): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [key, weight] of Object.entries(keys)) {
      out[key] = isLidExpressionKey(key) ? weight : weight * intensity;
    }
    return out;
  }

  function fallback(id: EmotionId, intensity: number, transition_ms: number): ResolvedEmotion {
    return {
      id,
      keys: scaleKeys(NEUTRAL_CANDIDATE.keys, intensity),
      blink: NEUTRAL_CANDIDATE.blink ?? "allow",
      variant: "base",
      intensity,
      transition_ms,
    };
  }

  return {
    canResolve(id: string): boolean {
      if (id === "neutral") return true;
      const entry = registry[id as EmotionId];
      if (!entry) return false;
      return entry.candidates.some((candidate) => keysExist(candidate.keys));
    },
    resolve(signal: RenderEmotionSignal): ResolvedEmotion {
      // intensity: explicit wins, else strength's weight, else 1; clamp to [0,1] after warning once if out of range.
      let intensity: number;
      if (signal.intensity !== undefined) {
        intensity = signal.intensity;
      } else if (isExpressStrength(signal.strength)) {
        intensity = EXPRESS_STRENGTH_INTENSITY[signal.strength];
      } else {
        if (signal.strength !== undefined) {
          warn(
            `[EmotionResolver] strength "${String(signal.strength)}" is not low, medium or high — shown in full`,
          );
        }
        intensity = DEFAULT_INTENSITY;
      }
      if (intensity < INTENSITY_MIN || intensity > INTENSITY_MAX) {
        warn(
          `[EmotionResolver] intensity ${intensity} out of range [${INTENSITY_MIN}, ${INTENSITY_MAX}] — clamped`,
        );
        intensity = Math.min(INTENSITY_MAX, Math.max(INTENSITY_MIN, intensity));
      }

      // transition_ms: default 250, 0 is valid, negative values clamp to 0.
      let transition_ms = signal.transition_ms ?? DEFAULT_TRANSITION_MS;
      if (transition_ms < 0) transition_ms = 0;

      // Unregistered id → warn once, then use neutral.
      const entry = registry[signal.id];
      if (!entry) {
        warn(`[EmotionResolver] unregistered emotion id: "${signal.id}"`);
        return fallback(signal.id, intensity, transition_ms);
      }

      const chosen = chooseCandidate(entry, signal.variant);
      if (!chosen) return fallback(signal.id, intensity, transition_ms);

      return {
        id: signal.id,
        keys: scaleKeys(chosen.candidate.keys, intensity),
        blink: chosen.candidate.blink ?? "allow",
        variant: chosen.variant,
        intensity,
        transition_ms,
      };
    },
  };
}
