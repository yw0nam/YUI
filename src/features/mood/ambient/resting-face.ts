/** The face she keeps while no cue owns it: the Mood's emotion at the resting weight, and neutral once it fades. */

import type { Renderer } from "../../../renderer";
import type { ActiveMood } from "../../../settings/mood/mood-store";

export interface RestingFaceDeps {
  mood: { read(nowMs: number): ActiveMood | null; subscribe(cb: () => void): () => void };
  renderer: Pick<Renderer, "setRestingEmotion" | "isEmotionAtRest" | "easeEmotionToRest">;
  hasOutstandingSpeech(): boolean;
  now?: () => number;
}

export function createRestingFace(deps: RestingFaceDeps): { dispose(): void } {
  return {
    dispose() {
      void deps;
    },
  };
}
