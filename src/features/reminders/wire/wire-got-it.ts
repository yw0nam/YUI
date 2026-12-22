/** Keeps a reminder the user asked for on the bubble until they press Got it. */

import { isTimeSensitive, type UtteranceIdentity } from "../../../contract";
import { t } from "../../../ui/i18n";
import type { Surfaces } from "../../../ui/surfaces/surfaces";

export function wireGotIt({
  voice,
  surfaces,
}: {
  voice: {
    onUtteranceStart(cb: (identity: UtteranceIdentity) => void): () => void;
    onUtteranceEnd(cb: (identity: UtteranceIdentity) => void): () => void;
  };
  surfaces: Pick<Surfaces, "showSpeechActions" | "hideSpeech">;
}): () => void {
  const show = (identity: UtteranceIdentity): void => {
    if (!isTimeSensitive(identity)) return;
    surfaces.showSpeechActions(
      [{ label: t("reminder.got_it"), onClick: () => surfaces.hideSpeech() }],
      { for: identity },
    );
  };
  // Again at its end: a line that began while an Ask card held her speech was not on the bubble yet.
  const offs = [voice.onUtteranceStart(show), voice.onUtteranceEnd(show)];
  return () => {
    for (const off of offs) off();
  };
}
