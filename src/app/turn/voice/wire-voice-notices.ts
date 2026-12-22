/** Wires the pet window's speech notices: the synth-failure action and the TTS-unreachable action and status notice. */

import type { SettingsPage } from "../../../settings/panels/settings-pages";
import type { TurnNoticeStore } from "../../../ui/chips/turn-notice";
import type { Surfaces } from "../../../ui/surfaces/surfaces";
import { wireSynthFailureNotice } from "./wire-synth-failure-notice";
import { wireTtsUnreachableNotice } from "./wire-tts-unreachable-notice";
import type { TurnVoice } from "./wire-voice";

export function wireVoiceNotices(deps: {
  voice: Pick<
    TurnVoice,
    "onSynthFailure" | "onUtteranceEnd" | "onTtsReach" | "onUtteranceStart" | "reconnectTts"
  >;
  surfaces: Pick<Surfaces, "showSpeechActions" | "hideSpeech">;
  openSettings: (page: SettingsPage) => void;
  turnNotice: Pick<TurnNoticeStore, "get" | "show" | "clear">;
  isUnifiedShown: () => boolean;
  t: (key: string) => string;
  register: (dispose: () => void) => void;
}): void {
  deps.register(
    wireSynthFailureNotice({
      onSynthFailure: deps.voice.onSynthFailure,
      onUtteranceEnd: deps.voice.onUtteranceEnd,
      surfaces: deps.surfaces,
      openSettings: deps.openSettings,
      isUnifiedShown: deps.isUnifiedShown,
      t: deps.t,
    }).dispose,
  );
  deps.register(
    wireTtsUnreachableNotice({
      onTtsReach: deps.voice.onTtsReach,
      onUtteranceStart: deps.voice.onUtteranceStart,
      onUtteranceEnd: deps.voice.onUtteranceEnd,
      reconnect: deps.voice.reconnectTts,
      surfaces: deps.surfaces,
      turnNotice: deps.turnNotice,
      isUnifiedShown: deps.isUnifiedShown,
      t: deps.t,
    }).dispose,
  );
}
