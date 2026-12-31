/** A reply the voice server did not answer offers Reconnect under its bubble and on the status label, once per outage. */

import type { UtteranceIdentity } from "../../../contract";
import type { TurnNotice, TurnNoticeStore } from "../../../ui/chips/turn-notice";
import type { Surfaces } from "../../../ui/surfaces/surfaces";
import { keepsOwnButtons } from "./keeps-own-buttons";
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

  const offer = (reply: UtteranceIdentity): void =>
    deps.surfaces.showSpeechActions(
      [{ label: deps.t("voice.unreachable_action"), onClick: () => void reconnectClick(reply) }],
      { for: reply },
    );

  const postStatusNotice = (onBubble: boolean): void => {
    if (!deps.turnNotice) return;
    // Never replace another source's active failure notice (the bubble's own Reconnect still shows).
    const active = deps.turnNotice.get();
    if (active !== null && active !== postedNotice) return;
    const notice: TurnNotice = {
      message: deps.t("voice.unreachable_message"),
      action: {
        label: deps.t("voice.unreachable_reconnect"),
        onClick: () => void reconnectClick(),
      },
      wrap: true,
      closed: onBubble,
    };
    postedNotice = notice;
    deps.turnNotice.show(notice);
  };

  /** `reply` is the line whose button was pressed; absent, the status label's. */
  async function reconnectClick(reply?: UtteranceIdentity): Promise<void> {
    started = false;
    if (reply) {
      deps.surfaces.showSpeechActions(
        [{ label: deps.t("svc.chat_status_connecting"), busy: true, onClick: () => {} }],
        { for: reply },
      );
    }
    const reached = await deps.reconnect();
    if (disposed) return;
    if (reached) {
      clearOwnNotice();
      if (!started && reply) deps.surfaces.showSpeechActions([], { for: reply });
      return;
    }
    if (!started && reply) offer(reply);
    postStatusNotice(!started && reply !== undefined);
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
    const show = voiceless && !offered && !keepsOwnButtons(identity) && !deps.isUnifiedShown();
    voiceless = false;
    if (!show) return;
    offered = true;
    offer(identity);
    postStatusNotice(true);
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
