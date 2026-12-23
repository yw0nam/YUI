/** The Listening page: the voice switch, the STT server, the STT key, the silence threshold, barge-in, the bubble row and the pronunciation list. */

import type { ReactNode, Ref } from "react";
import type { Logger } from "../../../../logger";
import type { BubbleDisplaySettingsStore } from "../../../../settings/appearance/bubble-display-settings";
import type { ApiKeySettingsStore } from "../../../../settings/backend/api-key-settings";
import type { createReadingsSettings } from "../../../../settings/voice/readings-settings";
import type { createVadSettings } from "../../../../settings/voice/vad-settings";
import { Icon } from "../../../../ui/glyph/icon/icon";
import { KeyRow, type KeyRowCommit } from "../sections/key-row/key-row";
import { StoreSwitchRow, type SwitchRowStore } from "../switches/store-switch-row";
import { BubbleDisplayRadio } from "./bubble-display/bubble-display-radio";
import { ReadingsSection } from "./readings/readings-section";
import { SilenceSlider } from "./silence/silence-slider";
import { SttSection, type SttServerDeps, type SttServerHandle } from "./stt-server/stt-section";

type VadSettingsStore = ReturnType<typeof createVadSettings>;
type ReadingsSettingsStore = ReturnType<typeof createReadingsSettings>;

export interface ListeningPageViewProps extends Omit<SttServerDeps, "sttKeySettings" | "log"> {
  showVoiceInput: boolean;
  /** Optional Push to talk row injected by the settings window. */
  pushToTalkRow?: (goToSttUrl: () => void) => ReactNode;
  /** The voice input status as an on/off row: on is any state but idle. */
  voiceInput: SwitchRowStore;
  /** The VAD's barge-in as an on/off row. */
  bargeIn: SwitchRowStore;
  vad: VadSettingsStore;
  sttKeySettings: ApiKeySettingsStore;
  readingsSettings: ReadingsSettingsStore;
  bubbleDisplaySettings?: BubbleDisplaySettingsStore;
  log: Logger;
  sttKeyCommit: Ref<KeyRowCommit>;
  stt: Ref<SttServerHandle>;
}

function focusSttUrl(): void {
  const input = document.getElementById("yui-ep-stt_base_url");
  input?.scrollIntoView?.({ block: "center" });
  input?.focus({ preventScroll: true });
}

export function ListeningPageView({
  showVoiceInput,
  pushToTalkRow,
  voiceInput,
  bargeIn,
  vad,
  sttKeySettings,
  readingsSettings,
  bubbleDisplaySettings,
  log,
  sttKeyCommit,
  stt,
  ...server
}: ListeningPageViewProps) {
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
              labelIcon={<Icon name="mic" />}
              store={voiceInput}
              logKey="voice_input_toggle"
              log={log}
            />
            {pushToTalkRow?.(focusSttUrl)}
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
          {bubbleDisplaySettings ? (
            <BubbleDisplayRadio store={bubbleDisplaySettings} log={log} />
          ) : null}
        </div>
      </div>
      <ReadingsSection store={readingsSettings} />
    </>
  );
}
