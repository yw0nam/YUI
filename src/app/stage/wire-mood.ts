/** The pet window's resting face, following the Mood in force. */

import { createRestingFace } from "../../features/mood";
import type { Renderer } from "../../renderer";
import type { ActiveMood } from "../../settings/mood/mood-store";

export function wireMood(deps: {
  mood: { read(nowMs: number): ActiveMood | null; subscribe(cb: () => void): () => void };
  renderer: Pick<Renderer, "setRestingEmotion" | "isEmotionAtRest" | "easeEmotionToRest">;
  hasOutstandingSpeech: () => boolean;
  register: (teardown: () => void) => void;
}): void {
  const face = createRestingFace({
    mood: deps.mood,
    renderer: deps.renderer,
    hasOutstandingSpeech: deps.hasOutstandingSpeech,
  });
  deps.register(face.dispose);
}
