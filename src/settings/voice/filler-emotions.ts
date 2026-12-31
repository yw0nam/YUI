/** Filler emotion vocabulary and resolution: valid choices, stored overrides, and the effective emotion of a kind. */

import { EMOTION_IDS } from "../../config/validators/emotion-registry";
import { type FillerConfig, type FillerTier, LIST_TIERS } from "../../config/validators/filler";
import type { EmotionId } from "../../contract";

export type FillerEmotionChoice = EmotionId | "none";

export type CustomEmotions = Partial<Record<FillerTier, FillerEmotionChoice>>;

/** Every kind of filler line, in the order the settings list them. */
export const FILLER_TIERS: readonly FillerTier[] = [...LIST_TIERS, "tool"];

/** The kinds the Focus armchair keeps her face for from the doze to the wake; they show no line face. */
export const ARMCHAIR_FILLER_TIERS: ReadonlySet<FillerTier> = new Set([
  "sleep_talk",
  "wake_light",
  "wake_deep",
]);

/** Every emotion a stored override or a card may name, in declaration order. */
export const FILLER_EMOTION_CHOICES: readonly FillerEmotionChoice[] = [...EMOTION_IDS, "none"];

export function isFillerEmotionChoice(value: unknown): value is FillerEmotionChoice {
  return value === "none" || (typeof value === "string" && EMOTION_IDS.has(value as EmotionId));
}

export function readCustomEmotions(raw: unknown): CustomEmotions {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: CustomEmotions = {};
  for (const [kind, value] of Object.entries(raw)) {
    if ((FILLER_TIERS as readonly string[]).includes(kind) && isFillerEmotionChoice(value)) {
      out[kind as FillerTier] = value;
    }
  }
  return out;
}

export function effectiveFillerEmotion(
  custom: CustomEmotions,
  config: Pick<FillerConfig, "emotions">,
  tier: FillerTier,
): EmotionId | undefined {
  const choice = custom[tier];
  if (choice !== undefined) return choice === "none" ? undefined : choice;
  return config.emotions?.[tier];
}
