/** The rule for which emotion ids a vocabulary may offer from the loaded body. */
import type { EmotionId, EmotionRegistry } from "../../contract";

/**
 * Whether `id` is neutral or has a candidate whose keys all exist on the body.
 * `hasKey` is undefined while no body is loaded, when every registry id is offered.
 */
export function isEmotionResolvable(
  id: string,
  registry: EmotionRegistry | undefined,
  hasKey: ((key: string) => boolean) | undefined,
): boolean {
  if (id === "neutral") return true;
  const entry = registry?.[id as EmotionId];
  if (!entry) return false;
  if (hasKey === undefined) return true;
  return entry.candidates.some((candidate) =>
    Object.keys(candidate.keys).every((key) => hasKey(key)),
  );
}
