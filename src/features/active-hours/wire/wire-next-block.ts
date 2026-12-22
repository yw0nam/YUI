/** Main-window offer of another Focus under her question at a break's end; a bound window wires none. */

import type { UtteranceIdentity } from "../../../contract";
import type { Logger } from "../../../logger";
import { isRunning } from "../../../settings/rest/rest-choices";
import type { RestSettingsStore } from "../../../settings/rest/rest-settings";
import { t } from "../../../ui/i18n";
import type { Surfaces } from "../../../ui/surfaces/surfaces";
import type { BreakEnded, WindowActiveHours } from "../dispatcher/window-active-hours";

const OFFER_MS = 60_000;

export function wireNextBlock(deps: {
  bound: boolean;
  voice: {
    onUtteranceEnd(
      cb: (identity: UtteranceIdentity, ended: "complete" | "interrupted") => void,
    ): () => void;
  };
  surfaces: Pick<Surfaces, "showSpeechActions" | "hideSpeech">;
  activeHours: Pick<WindowActiveHours, "rest" | "subscribeRest" | "subscribeBreakEnded">;
  restSettings: Pick<RestSettingsStore, "start">;
  log: Pick<Logger, "info">;
}): () => void {
  if (deps.bound) return () => {};
  const { surfaces, activeHours } = deps;
  let block: BreakEnded | null = null;
  let question: UtteranceIdentity | null = null;
  const isBusy = (): boolean => isRunning(activeHours.rest());

  const offs = [
    activeHours.subscribeBreakEnded((event) => {
      block = event;
    }),
    activeHours.subscribeRest(() => {
      if (question && isBusy()) surfaces.showSpeechActions([], { for: question });
    }),
    deps.voice.onUtteranceEnd((identity, ended) => {
      if (ended !== "complete" || identity.event_name !== "focus.break_ended") return;
      if (!block || isBusy()) return;
      const { choice, goal, plannedMinutes } = block;
      question = identity;
      surfaces.showSpeechActions(
        [
          {
            label: t("focus.another", { n: plannedMinutes }),
            // The start itself takes the buttons away, as one from the Character menu does.
            onClick: () => {
              deps.restSettings.start(choice, { goal });
              deps.log.info("rest_set", { choice, via: "next_block" });
            },
          },
          { label: t("focus.not_now"), onClick: () => surfaces.hideSpeech() },
        ],
        { for: identity, expiresMs: OFFER_MS },
      );
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
