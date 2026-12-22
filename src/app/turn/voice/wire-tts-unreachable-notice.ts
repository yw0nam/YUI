/** A reply the voice server did not answer offers Reconnect under its bubble and on the status label, once per outage. */

import { isTimeSensitive, type UtteranceIdentity } from "../../../contract";
import type { TurnNotice, TurnNoticeStore } from "../../../ui/chips/turn-notice";
import type { Surfaces } from "../../../ui/surfaces/surfaces";
import type { TtsReach } from "./tts-reach";

export function wireTtsUnreachableNotice(deps: {
  onTtsReach: (cb: (reach: TtsReach) => void) => () => void;
  onUtteranceStart: (cb: () => void) => () => void;
  onUtteranceEnd: (cb: (identity: UtteranceIdentity) => void) => () => void;
  reconnect: () => Promise<boolean>;
  surfaces: Pick<Surfaces, "showSpeechActions">;
  /** Status-label failure notice slot; receives the outage's Danger icon and Reconnect action. */
  turnNotice?: Pick<TurnNoticeStore, "get" | "show" | "clear">;
  isUnifiedShown: () => boolean;
  t: (key: string) => string;
}): { dispose: () => void } {
  // An unreachable reach arrived during the playing utterance.
  let voiceless = false;
  // The action was shown during this outage.
  let offered = false;
  // New speech started while a Reconnect check ran; it already cleared the actions.
  let started = false;
  let disposed = false;
  // Tracks the notice this wiring posted so an ok reach or dispose never clears another source's notice.
  let postedNotice: TurnNotice | null = null;

  const clearOwnNotice = (): void => {
    if (postedNotice && deps.turnNotice?.get() === postedNotice) deps.turnNotice.clear();
    postedNotice = null;
  };

  const offer = (): void =>
    deps.surfaces.showSpeechActions([
      { label: deps.t("voice.unreachable_action"), onClick: () => void reconnectClick("bubble") },
    ]);

  const postStatusNotice = (): void => {
    if (!deps.turnNotice) return;
    // Never replace another source's active failure notice (the bubble's own Reconnect still shows).
    const active = deps.turnNotice.get();
    if (active !== null && active !== postedNotice) return;
    const notice: TurnNotice = {
      message: deps.t("voice.unreachable_message"),
      action: {
        label: deps.t("voice.unreachable_reconnect"),
        onClick: () => void reconnectClick("status"),
      },
      wrap: true,
    };
    postedNotice = notice;
    deps.turnNotice.show(notice);
  };

  async function reconnectClick(from: "bubble" | "status"): Promise<void> {
    started = false;
    if (from === "bubble") {
      deps.surfaces.showSpeechActions([
        { label: deps.t("svc.chat_status_connecting"), busy: true, onClick: () => {} },
      ]);
    }
    const reached = await deps.reconnect();
    if (disposed) return;
    if (reached) {
      clearOwnNotice();
      if (!started && from === "bubble") deps.surfaces.showSpeechActions([]);
      return;
    }
    if (!started && from === "bubble") offer();
    postStatusNotice();
  }

  const unsubscribeReach = deps.onTtsReach((reach) => {
    if (reach === "unreachable") {
      voiceless = true;
      return;
    }
    voiceless = false;
    offered = false;
    clearOwnNotice();
  });
  const unsubscribeStart = deps.onUtteranceStart(() => {
    started = true;
  });
  const unsubscribeEnd = deps.onUtteranceEnd((identity) => {
    const show =
      voiceless &&
      !offered &&
      identity.event_name !== "greeting" &&
      !isTimeSensitive(identity) &&
      !deps.isUnifiedShown();
    voiceless = false;
    if (!show) return;
    offered = true;
    offer();
    postStatusNotice();
  });
  return {
    dispose: () => {
      disposed = true;
      clearOwnNotice();
      unsubscribeReach();
      unsubscribeStart();
      unsubscribeEnd();
    },
  };
}
