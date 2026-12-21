/** The Mouth tape's rule: on while one of her lines shows, her voice cannot speak and the Playful etiquette allows, read again while the line stays. */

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

/** How often her voice and the etiquette are read again while her line is on show: about one fade of the tape. */
const MOUTH_TAPE_RECHECK_MS = 250;

export function createMouthTapeReaction(deps: MouthTapeReactionDeps): MouthTapeReaction {
  let on = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  const set = (next: boolean): void => {
    if (next === on) return;
    on = next;
    deps.setMouthTape(next);
  };
  // Her voice's failure is learned only once a sentence is synthesized, after her line shows.
  const read = (): void => set(!deps.voiceOn() && deps.playfulGate.etiquetteAllows());
  const stop = (): void => {
    clearInterval(timer);
    timer = undefined;
    set(false);
  };
  return {
    lineShown(shown) {
      if (!shown) {
        stop();
        return;
      }
      read();
      timer ??= setInterval(read, MOUTH_TAPE_RECHECK_MS);
    },
    dispose: stop,
  };
}
