/** The face she keeps while no cue owns it: the Mood's emotion at the resting weight, and neutral once it fades. */

import type { Renderer } from "../../../renderer";
import type { ActiveMood } from "../../../settings/mood/mood-store";

/** The Mood's share of the expression at rest; measured on AvatarSample_A.vrm (#2093). */
const REST_WEIGHT = 0.35;

/** The longest delay setTimeout holds; a longer one fires at once. */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

export interface RestingFaceDeps {
  mood: { read(nowMs: number): ActiveMood | null; subscribe(cb: () => void): () => void };
  renderer: Pick<Renderer, "setRestingEmotion" | "isEmotionAtRest" | "easeEmotionToRest">;
  hasOutstandingSpeech(): boolean;
  now?: () => number;
}

export function createRestingFace(deps: RestingFaceDeps): { dispose(): void } {
  const now = deps.now ?? Date.now;
  let timer: ReturnType<typeof setTimeout> | null = null;

  /** Reads the Mood now, keeps one timer for its floor crossing, and eases only when no cue owns the face. */
  function apply(): void {
    if (timer !== null) clearTimeout(timer);
    const at = now();
    const mood = deps.mood.read(at);
    deps.renderer.setRestingEmotion(mood ? { id: mood.emotion_id, weight: REST_WEIGHT } : null);
    timer = mood
      ? setTimeout(apply, Math.min(Math.max(0, mood.floor_at - at), MAX_TIMEOUT_MS))
      : null;
    if (!deps.hasOutstandingSpeech() && deps.renderer.isEmotionAtRest()) {
      deps.renderer.easeEmotionToRest();
    }
  }

  apply();
  const unsubscribe = deps.mood.subscribe(apply);
  return {
    dispose() {
      unsubscribe();
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
