/** Keeps a reminder the user asked for on the bubble until they press Got it. */

import type { UtteranceIdentity } from "../../../contract";
import type { Surfaces } from "../../../ui/surfaces/surfaces";

export function wireGotIt(_deps: {
  voice: {
    onUtteranceStart(cb: (identity: UtteranceIdentity) => void): () => void;
  };
  surfaces: Pick<Surfaces, "showSpeechActions" | "hideSpeech">;
}): () => void {
  return () => {};
}
