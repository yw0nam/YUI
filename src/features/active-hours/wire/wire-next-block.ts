/** Main only: offers another Focus, and a way to decline, under her question at a break's end. */

import type { UtteranceIdentity } from "../../../contract";
import type { Logger } from "../../../logger";
import { isRunning } from "../../../settings/rest/rest-choices";
import { FOCUS_MIN } from "../../../settings/rest/rest-end";
import type { RestSettingsStore } from "../../../settings/rest/rest-settings";
import { t } from "../../../ui/i18n";
import type { DraftSurfaces } from "../../../ui/surfaces/surfaces";
import type { BreakEnded, WindowActiveHours } from "../dispatcher/window-active-hours";

const OFFER_MS = 60_000;

export function wireNextBlock(deps: {
  voice: {
    onUtteranceStart(cb: () => void): () => void;
    onUtteranceEnd(
      cb: (identity: UtteranceIdentity, ended: "complete" | "interrupted") => void,
    ): () => void;
  };
  surfaces: Pick<DraftSurfaces, "showSpeechActions" | "hideSpeech" | "onShown" | "onLineChange">;
  activeHours: Pick<WindowActiveHours, "rest" | "subscribeRest" | "subscribeBreakEnded">;
  restSettings: Pick<RestSettingsStore, "start">;
  /** Her chat shows on her own bubble, not in the message window or the unified window. */
  isChatOnBubble(): boolean;
  log: Pick<Logger, "info">;
}): () => void {
  const { voice, surfaces, activeHours } = deps;
  let block: BreakEnded | null = null;
  // Her lines begun and not yet ended; one left at the question's end has replaced it on the bubble.
  let unended = 0;
  // The line begun last left the bubble: closed by the user, or replaced by an app notice.
  let left = false;
  let offered = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Forgets the buttons, which the bubble has dropped itself. */
  const forget = (): void => {
    offered = false;
    clearTimeout(timer);
  };
  const withdraw = (): void => {
    if (!offered) return;
    forget();
    surfaces.showSpeechActions([]);
  };
  const isBusy = (): boolean => isRunning(activeHours.rest());

  const offer = ({ choice, goal }: BreakEnded): void => {
    surfaces.showSpeechActions([
      {
        label: t("focus.another", { n: FOCUS_MIN[choice] }),
        // The start itself takes the buttons away, as one from the Character menu does.
        onClick: () => {
          deps.restSettings.start(choice, { goal });
          deps.log.info("rest_set", { choice, via: "next_block" });
        },
      },
      { label: t("focus.not_now"), onClick: () => surfaces.hideSpeech() },
    ]);
    // Set after the call, which in Voice only reports the bubble as shown.
    offered = true;
    timer = setTimeout(withdraw, OFFER_MS);
  };

  const offs = [
    activeHours.subscribeBreakEnded((event) => {
      block = event;
    }),
    activeHours.subscribeRest(() => {
      if (isBusy()) withdraw();
    }),
    // Her thinking opens the bubble without a line, so the buttons would stay for good.
    surfaces.onShown((shown) => (shown ? withdraw() : forget())),
    surfaces.onLineChange((line) => {
      if (line === null) left = true;
    }),
    voice.onUtteranceStart(() => {
      unended += 1;
      left = false;
      forget();
    }),
    voice.onUtteranceEnd((identity, ended) => {
      // A cut drops every line still queued and reports one end.
      unended = ended === "complete" ? Math.max(0, unended - 1) : 0;
      if (ended !== "complete" || identity.event_name !== "focus.break_ended") return;
      if (!block || unended > 0 || left || isBusy() || !deps.isChatOnBubble()) return;
      offer(block);
    }),
  ];
  return () => {
    forget();
    for (const off of offs) off();
  };
}
