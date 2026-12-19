/** The rule for which emotion ids a vocabulary may offer from the loaded body. */
import type { EmotionId, EmotionRegistry } from "../../contract";

/** The loaded body an emotion is checked against. Before one loads, every registry id is offered. */
export interface EmotionBody {
  loaded: boolean;
  hasKey(key: string): boolean;
}

/** Whether `id` is neutral or has a candidate whose keys all exist on the body. */
export function isEmotionResolvable(
  id: string,
  registry: EmotionRegistry | undefined,
  body: EmotionBody,
): boolean {
  if (id === "neutral") return true;
  const entry = registry?.[id as EmotionId];
  if (!entry) return false;
  if (!body.loaded) return true;
  return entry.candidates.some((candidate) =>
    Object.keys(candidate.keys).every((key) => body.hasKey(key)),
  );
}
