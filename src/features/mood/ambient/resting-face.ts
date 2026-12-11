/** The face she keeps while no cue owns it: the Mood's emotion at the resting weight, and neutral once it fades. */

import type { Renderer } from "../../../renderer";
import type { ActiveMoodReader } from "../../../settings/mood/active-mood";
import { watchMoodFloor } from "../../../settings/mood/mood-floor";

/** The Mood's share of the expression at rest; measured on AvatarSample_A.vrm (#2093). */
const REST_WEIGHT = 0.35;

export interface RestingFaceDeps {
  mood: ActiveMoodReader;
  renderer: Pick<Renderer, "setRestingEmotion" | "isEmotionAtRest" | "easeEmotionToRest">;
  hasOutstandingSpeech(): boolean;
  now?: () => number;
}

export function createRestingFace(deps: RestingFaceDeps): { dispose(): void } {
  // Sets the rest on each Mood change and at the floor crossing; one timer stays armed for the latter.
  const watch = watchMoodFloor({
    mood: deps.mood,
    now: deps.now,
    onReading: (mood) => {
      deps.renderer.setRestingEmotion(mood ? { id: mood.emotion_id, weight: REST_WEIGHT } : null);
      if (!deps.hasOutstandingSpeech() && deps.renderer.isEmotionAtRest()) {
        deps.renderer.easeEmotionToRest();
      }
    },
  });
  return { dispose: watch.dispose };
}
