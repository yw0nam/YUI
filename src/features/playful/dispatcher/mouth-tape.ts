/** The Mouth tape's rule: on while her voice cannot speak and the Playful etiquette allows, read every moment. */

import type { PlayfulGate } from "./playful-gate";

export interface MouthTapeReactionDeps {
  playfulGate: Pick<PlayfulGate, "etiquetteAllows">;
  /** Whether her voice can speak now. */
  voiceOn: () => boolean;
  /** Whether the Mouth tape switch is on. */
  enabled: () => boolean;
  setMouthTape: (on: boolean) => void;
}

export interface MouthTapeReaction {
  dispose(): void;
}

/** How often her voice and the etiquette are read again: about one fade of the tape. */
const MOUTH_TAPE_RECHECK_MS = 250;

export function createMouthTapeReaction(deps: MouthTapeReactionDeps): MouthTapeReaction {
  let on = false;
  const set = (next: boolean): void => {
    if (next === on) return;
    on = next;
    deps.setMouthTape(next);
  };
  // A voice server that stopped answering is known only once a sentence is synthesized.
  const read = (): void =>
    set(deps.enabled() && !deps.voiceOn() && deps.playfulGate.etiquetteAllows());
  read();
  const timer = setInterval(read, MOUTH_TAPE_RECHECK_MS);
  return {
    dispose() {
      clearInterval(timer);
      set(false);
    },
  };
}
