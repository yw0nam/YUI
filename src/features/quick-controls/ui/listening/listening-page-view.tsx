/** The Listening page: the voice switch, the STT server, the STT key, the silence threshold, barge-in, the bubble row and the pronunciation list. */

import type { RefObject } from "react";
import type { Logger } from "../../../../logger";
import type { ApiKeySettingsStore } from "../../../../settings/backend/api-key-settings";
import type { createReadingsSettings } from "../../../../settings/voice/readings-settings";
import type { createVadSettings } from "../../../../settings/voice/vad-settings";
import { KeyRow, type KeyRowCommit } from "../sections/key-row/key-row";
import { StoreSwitchRow, type SwitchRowStore } from "../switches/store-switch-row";
import { ReadingsSection } from "./readings/readings-section";
import { SilenceSlider } from "./silence/silence-slider";
import { SttSection, type SttServerDeps, type SttServerHandle } from "./stt-server/stt-section";

type VadSettingsStore = ReturnType<typeof createVadSettings>;
type ReadingsSettingsStore = ReturnType<typeof createReadingsSettings>;

const MIC_ICON = (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 4.5v7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <path
      d="M8 9.5v1.8a4 4 0 0 0 8 0V9.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
    <path d="M12 15.5v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M9.5 18.5h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export function ListeningPageView({
  showVoiceInput,
  voiceInput,
  bargeIn,
  vad,
  sttKeySettings,
  readingsSettings,
  bubblePersistSettings,
  log,
  sttKeyCommit,
  stt,
  ...server
}: Omit<SttServerDeps, "sttKeySettings" | "log"> & {
  showVoiceInput: boolean;
  /** The voice input status as an on/off row: on is any state but idle. */
  voiceInput: SwitchRowStore;
  /** The VAD's barge-in as an on/off row. */
  bargeIn: SwitchRowStore;
  vad: VadSettingsStore;
  sttKeySettings: ApiKeySettingsStore;
  readingsSettings: ReadingsSettingsStore;
  bubblePersistSettings?: SwitchRowStore;
  log: Logger;
  sttKeyCommit: RefObject<KeyRowCommit | null>;
  stt: RefObject<SttServerHandle | null>;
}) {
  return (
    <>
      {showVoiceInput ? (
        <div className="yui-sec">
          <div className="yui-group">
            <StoreSwitchRow
              className="yui-voice-switch"
              labelKey="voice_input.label"
              subKey="voice_input.sub"
              ariaKey="voice_input.label"
              labelIcon={MIC_ICON}
              store={voiceInput}
              logKey="voice_input_toggle"
              log={log}
            />
          </div>
        </div>
      ) : null}
      <SttSection {...server} sttKeySettings={sttKeySettings} log={log} handle={stt} />
      <div className="yui-sec">
        <div className="yui-group">
          <KeyRow idPrefix="sttkey" store={sttKeySettings} log={log} commit={sttKeyCommit} />
          <SilenceSlider vad={vad} log={log} />
          <StoreSwitchRow
            className="yui-bargein-switch"
            labelKey="voice_input.bargein_label"
            ariaKey="voice_input.bargein_aria"
            store={bargeIn}
            logKey="bargein_toggle"
            log={log}
          />
          {bubblePersistSettings ? (
            <StoreSwitchRow
              className="yui-bubble-persist-switch"
              labelKey="bubble_persist.label"
              subKey="bubble_persist.sub"
              ariaKey="bubble_persist.aria"
              store={bubblePersistSettings}
              logKey="bubble_persist_toggle"
              log={log}
            />
          ) : null}
        </div>
      </div>
      <ReadingsSection store={readingsSettings} />
    </>
  );
}
