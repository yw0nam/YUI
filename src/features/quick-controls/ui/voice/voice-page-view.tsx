/** The Voice page: the Voice server, the TTS switch and the speaker list, the tuning rows, the thinking filler, then the message-window row. */

import type { Ref } from "react";
import type { Logger } from "../../../../logger";
import type { createFillerSettings } from "../../../../settings/voice/filler-settings";
import type { TtsParamsSettingsStore } from "../../../../settings/voice/tts-params/tts-params-settings";
import {
  StoreSwitchRow,
  type SwitchRowLock,
  type SwitchRowStore,
} from "../switches/store-switch-row";
import { FillerSection } from "./filler/filler-section";
import {
  type VoiceServerDeps,
  type VoiceServerHandle,
  VoiceServerSection,
} from "./server/voice-server-section";
import { SpeakerSection, type SpeakerSectionProps } from "./speaker/speaker-section";
import { TuningSection } from "./tuning/tuning-section";

const TTS_ICON = (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="4" y="6" width="16" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" />
    <path
      d="M9 10l2.5 2.5L15 9"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M4 9h2M18 9h2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export interface VoicePageViewProps {
  fillerSettings: ReturnType<typeof createFillerSettings>;
  /** Each character's TTS parameter values, edited in the Voice tuning section. */
  ttsParamsSettings: TtsParamsSettingsStore;
  /** The message-window row; absent where there is no second window to pop into. */
  messageWindow?: { store: SwitchRowStore; lock?: SwitchRowLock };
  speaker: Omit<SpeakerSectionProps, "revision">;
  server: VoiceServerDeps & { handle: Ref<VoiceServerHandle> };
  log: Logger;
  /** Moves on each open; every source is read again. */
  revision: number;
}

export function VoicePageView({
  fillerSettings,
  ttsParamsSettings,
  messageWindow,
  speaker,
  server,
  log,
  revision,
}: VoicePageViewProps) {
  return (
    <>
      <VoiceServerSection {...server} />
      <div className="yui-sec">
        {server.ttsSettings ? (
          <div className="yui-group">
            <StoreSwitchRow
              className="yui-tts-switch"
              labelKey="tts_output.label"
              subKey="tts_output.sub"
              ariaKey="tts_output.aria"
              labelIcon={TTS_ICON}
              store={server.ttsSettings}
              logKey="tts_output_toggle"
              log={log}
            />
          </div>
        ) : null}
        <SpeakerSection {...speaker} revision={revision} />
      </div>
      <TuningSection
        store={ttsParamsSettings}
        endpointsSettings={server.endpointsSettings}
        getEndpoints={server.getEndpoints}
        log={log}
      />
      <FillerSection settings={fillerSettings} revision={revision} />
      {messageWindow ? (
        <div className="yui-sec">
          <div className="yui-group">
            <StoreSwitchRow
              className="yui-message-window-switch"
              labelKey="message_window.label"
              subKey="message_window.sub"
              ariaKey="message_window.aria"
              store={messageWindow.store}
              lock={messageWindow.lock}
              logKey="message_window_toggle"
              log={log}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
