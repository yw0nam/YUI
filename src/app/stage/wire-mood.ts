/** The pet window's Mood in force, paired with its switch, and the resting face that follows it. */

import { createRestingFace } from "../../features/mood";
import type { Renderer } from "../../renderer";
import { createActiveMood } from "../../settings/mood/active-mood";
import type { MoodStore } from "../../settings/mood/mood-store";

export function wireMood(deps: {
  store: MoodStore;
  enabled: () => boolean;
  subscribeEnabled: (cb: () => void) => () => void;
  renderer: Pick<Renderer, "setRestingEmotion" | "isEmotionAtRest" | "easeEmotionToRest">;
  hasOutstandingSpeech: () => boolean;
  register: (teardown: () => void) => void;
}) {
  const mood = createActiveMood({
    store: deps.store,
    enabled: deps.enabled,
    subscribeEnabled: deps.subscribeEnabled,
  });
  const face = createRestingFace({
    mood,
    renderer: deps.renderer,
    hasOutstandingSpeech: deps.hasOutstandingSpeech,
  });
  deps.register(face.dispose);
  return mood;
}
