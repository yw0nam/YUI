/** Shows an app notice as one line in her speech bubble, without voice. */

import type { UtteranceIdentity } from "../../contract";

/** The bubble calls a notice needs. */
export interface NoticeSurfaces {
  beginSpeech(identity?: UtteranceIdentity, opts?: { written?: boolean }): void;
  pushSpeech(text: string): void;
  endSpeech(): void;
}

/** `identity` names the line, so a row of buttons can be tied to it. */
export function sayNotice(
  surfaces: NoticeSurfaces,
  text: string,
  identity?: UtteranceIdentity,
): void {
  if (identity) surfaces.beginSpeech(identity, { written: true });
  else surfaces.beginSpeech();
  surfaces.pushSpeech(text);
  surfaces.endSpeech();
}
