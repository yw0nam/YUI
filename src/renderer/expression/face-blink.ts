/**
 * Face blink owner — the sole procedural writer of the lid expressions (alongside VRMA clip
 * expression tracks in motion-playback).
 *
 * Each lid takes the most closed of the face's lid weight from the emotion crossfade, Tier 1's
 * ambient blink pulse and what the mixer left on it,
 * compensates for three-vrm's overrideBlink multiplier, and assigns expression.weight directly
 * because setValue clamps to [0, 1] while the compensated weight can exceed 1.
 */

import type { VRM } from "@pixiv/three-vrm";
import { isLidExpressionKey, LID_EXPRESSION_KEYS } from "../../contract";
import type { FaceSample } from "./emotion-crossfade";

/** Minimal expression view used by the blink override sum. */
export interface BlinkExpression {
  expressionName: string;
  overrideBlink: string;
  /** Weight after isBinary; the value three-vrm uses for override amounts. */
  outputWeight: number;
  /** Binary expressions treat any weight over 0.5 as 1. */
  isBinary?: boolean;
}

export interface LidWeightInput {
  /** Lid weight the held face asks for, 0..1. */
  faceLid: number;
  /** Weight a clip's lid track holds, as the mixer left it. */
  clipLid?: number;
  /** Ambient blink pulse from Tier 1, 0..1. */
  ambientPulse: number;
  /** 1 when ambient blink may show, 0 when the face suppresses it. */
  gate: number;
  /** 0 when an override may soften the lid, 1 when the lid composes over it. */
  comp: number;
  /** Sum of non-lid expressions' overrideBlink amounts. */
  overrideSum: number;
}

/** Sum of non-lid expressions' overrideBlink amounts, as three-vrm computes its blink multiplier. */
export function overrideBlinkSum(
  expressions: readonly BlinkExpression[],
  weights?: Readonly<Record<string, number>>,
): number {
  let sum = 0;
  for (const expression of expressions) {
    if (isLidExpressionKey(expression.expressionName)) continue;
    const name = expression.expressionName;
    let weight: number;
    if (weights && Object.hasOwn(weights, name)) {
      const sampled = weights[name]!;
      weight = expression.isBinary ? (sampled > 0.5 ? 1 : 0) : sampled;
    } else {
      weight = expression.outputWeight;
    }
    if (expression.overrideBlink === "blend") sum += weight;
    else if (expression.overrideBlink === "block" && weight > 0) sum += 1;
  }
  return sum;
}

/** Expression weight for one lid key so its visible weight is `v` after three-vrm's blink multiplier. */
export function lidWeight({
  faceLid,
  clipLid = 0,
  ambientPulse,
  gate,
  comp,
  overrideSum,
}: LidWeightInput): number {
  const v = Math.max(faceLid, clipLid, gate * ambientPulse);
  const m = Math.max(0, 1 - overrideSum);
  // A zero multiplier hides every lid, so dividing to compose would only spike the weight.
  if (m <= 0) return v;
  const d = 1 - comp * (1 - m);
  return d > 0 ? v / d : v;
}

interface FaceBlinkDeps {
  /** The live VRM (or undefined) — read fresh each frame. */
  getVrm: () => VRM | undefined;
  /** Frame clock in ms for sampling the crossfade. */
  getElapsedMs: () => number;
  /** Blended face lids and blink gate/comp at the frame clock time. */
  sampleFace: (nowMs: number) => FaceSample;
}

export interface FaceBlink {
  /** Write every lid expression the VRM has for this frame. */
  step(): void;
  /** Puts the lids back to what the mixer left on them, once the frame is drawn. */
  restore(): void;
  /** Set the ambient blink pulse from Tier 1, 0..1. */
  setAmbient(pulse: number): void;
  /** Clear the pulse when the VRM is dropped. */
  reset(): void;
}

export function createFaceBlink(deps: FaceBlinkDeps): FaceBlink {
  let ambientPulse = 0;
  /** What the mixer left on each lid written this frame. */
  const mixed = new Map<{ weight: number }, number>();
  return {
    step() {
      const em = deps.getVrm()?.expressionManager;
      if (!em) return;
      const sample = deps.sampleFace(deps.getElapsedMs());
      const overrideSum = overrideBlinkSum(em.expressions, sample.nonLid);
      for (const name of LID_EXPRESSION_KEYS) {
        const expression = em.getExpression(name);
        if (expression && !mixed.has(expression)) mixed.set(expression, expression.weight);
      }
      // Side lids are morphs of their own that add up, so a clip that shuts both leaves the pulse no room.
      const bothLids = em.getExpression("blink");
      const pulse = ambientPulse * (1 - ((bothLids && mixed.get(bothLids)) ?? 0));
      for (const name of LID_EXPRESSION_KEYS) {
        const expression = em.getExpression(name);
        if (!expression) continue;
        expression.weight = lidWeight({
          faceLid: sample.lids[name] ?? 0,
          clipLid: mixed.get(expression),
          ambientPulse: pulse,
          gate: sample.gate,
          comp: sample.comp,
          overrideSum,
        });
      }
    },
    restore() {
      for (const [expression, weight] of mixed) expression.weight = weight;
      mixed.clear();
    },
    setAmbient(pulse) {
      ambientPulse = Number.isFinite(pulse) ? Math.min(1, Math.max(0, pulse)) : 0;
    },
    reset() {
      ambientPulse = 0;
      mixed.clear();
    },
  };
}
