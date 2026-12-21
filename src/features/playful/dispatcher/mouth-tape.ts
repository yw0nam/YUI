/** The Mouth tape's rule: on while one of her lines shows, her voice cannot speak and the Playful etiquette allows. */

import type { PlayfulGate } from "./playful-gate";

export interface MouthTapeReactionDeps {
  playfulGate: Pick<PlayfulGate, "etiquetteAllows">;
  /** Whether her voice can speak now. */
  voiceOn: () => boolean;
  setMouthTape: (on: boolean) => void;
}

export interface MouthTapeReaction {
  /** The bubble's signal: one of her lines came on show, or left. */
  lineShown(shown: boolean): void;
  dispose(): void;
}

export function createMouthTapeReaction(deps: MouthTapeReactionDeps): MouthTapeReaction {
  let on = false;
  const set = (next: boolean): void => {
    if (next === on) return;
    on = next;
    deps.setMouthTape(next);
  };
  return {
    lineShown(shown) {
      set(shown && !deps.voiceOn() && deps.playfulGate.etiquetteAllows());
    },
    dispose() {
      set(false);
    },
  };
}
