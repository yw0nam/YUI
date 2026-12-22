/** Once per pet-window run, a reply whose speech failed to synthesize offers the Voice settings page when it ends. */

import type { UtteranceIdentity } from "../../../contract";
import type { SettingsPage } from "../../../settings/panels/settings-pages";
import type { Surfaces } from "../../../ui/surfaces/surfaces";
import { keepsOwnButtons } from "./keeps-own-buttons";

export function wireSynthFailureNotice(deps: {
  /** A backend utterance's sentence failed to synthesize. */
  onSynthFailure: (cb: () => void) => () => void;
  onUtteranceEnd: (cb: (identity: UtteranceIdentity) => void) => () => void;
  surfaces: Pick<Surfaces, "showSpeechActions" | "hideSpeech">;
  openSettings: (page: SettingsPage) => void;
  /** The unified chat window is shown: the reply sits in its stream and the pet bubble is hidden. */
  isUnifiedShown: () => boolean;
  t: (key: string) => string;
}): { dispose: () => void } {
  let offered = false;
  // A sentence of the playing utterance failed; its synth settles before its end is reported.
  let failed = false;
  const unsubscribeFailure = deps.onSynthFailure(() => {
    failed = true;
  });
  const unsubscribeEnd = deps.onUtteranceEnd((identity) => {
    // Not shown, the notice stays armed for a later reply.
    const show = failed && !offered && !keepsOwnButtons(identity) && !deps.isUnifiedShown();
    failed = false;
    if (!show) return;
    offered = true;
    deps.surfaces.showSpeechActions(
      [
        {
          label: deps.t("voice.synth_failed_action"),
          onClick: () => {
            deps.surfaces.hideSpeech();
            deps.openSettings("voice");
          },
        },
      ],
      { for: identity },
    );
  });
  return {
    dispose: () => {
      unsubscribeFailure();
      unsubscribeEnd();
    },
  };
}
