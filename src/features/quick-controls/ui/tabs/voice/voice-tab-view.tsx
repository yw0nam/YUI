/** The Voice tab's view: her voice rows, the listening rows, and the Advanced fold. */

import { type ReactNode, type Ref, useState } from "react";
import type { FillerConfig } from "../../../../../config/validators/filler";
import type { createFillerSettings } from "../../../../../settings/voice/filler-settings";
import type { createReadingsSettings } from "../../../../../settings/voice/readings-settings";
import type { TtsParamsSettingsStore } from "../../../../../settings/voice/tts-params/tts-params-settings";
import type { createVadSettings } from "../../../../../settings/voice/vad-settings";
import { t } from "../../../../../ui/i18n";
import type { SttRowDeps, SttRowHandle } from "../../listening/stt-server/stt-row";
import { NO_ANSWER } from "../../sections/server-line/server-line";
import { ServerTrouble } from "../../sections/server-line/server-trouble";
import { StoreSwitchRow, type SwitchRowStore } from "../../switches/store-switch-row";
import type { FillerPreviewController } from "../../voice/filler/filler-preview";
import { FillerRow } from "../../voice/filler/filler-row";
import { VoiceOutputRow } from "../../voice/output/voice-output-row";
import type { VoiceServerDeps, VoiceServerHandle } from "../../voice/server/voice-server-row";
import type { SpeakerSectionProps } from "../../voice/speaker/speaker-section";
import { VoiceRow } from "../../voice/voice-row";
import { openAndFocus } from "../open-and-focus";
import { TabAdvanced } from "../tab-advanced";
import { TabGroup } from "../tab-group";
import { useTabScope } from "../tab-scope";
import { VoiceAdvancedContent } from "./voice-advanced-content";

type VadSettings = ReturnType<typeof createVadSettings>;

export interface VoiceTabViewProps {
  server: VoiceServerDeps;
  serverHandle: Ref<VoiceServerHandle>;
  speaker: Omit<SpeakerSectionProps, "revision">;
  fillerSettings: ReturnType<typeof createFillerSettings>;
  getFillerConfig?: () => FillerConfig | undefined;
  fillerPreview: FillerPreviewController;
  ttsParamsSettings: TtsParamsSettingsStore;
  stt: SttRowDeps;
  sttHandle: Ref<SttRowHandle>;
  vad: VadSettings;
  readingsSettings: ReturnType<typeof createReadingsSettings>;
  voiceInput: SwitchRowStore;
  bargeIn: SwitchRowStore;
  showVoiceInput: boolean;
  pushToTalkRow?: (goToSttUrl: () => void) => ReactNode;
  revision: number;
}

export function VoiceTabView({
  server,
  serverHandle,
  speaker,
  fillerSettings,
  getFillerConfig,
  fillerPreview,
  ttsParamsSettings,
  stt,
  sttHandle,
  vad,
  readingsSettings,
  voiceInput,
  bargeIn,
  showVoiceInput,
  pushToTalkRow,
  revision,
}: VoiceTabViewProps) {
  const { name } = useTabScope();
  const [turnedOn, setTurnedOn] = useState<string | null>(null);
  const [ttsAnswer, setTtsAnswer] = useState(NO_ANSWER);
  const [sttAnswer, setSttAnswer] = useState(NO_ANSWER);
  const title = name ? t("voice.group_voice", { name }) : t("voice.group_voice_generic");
  const focusSttUrl = (): void => {
    openAndFocus(document.getElementById("yui-ep-stt_base_url"));
  };

  return (
    <>
      <TabGroup scope="character" title={title}>
        <div className="yui-group">
          {server.voiceOutput ? (
            <>
              <VoiceOutputRow voiceOutput={server.voiceOutput} log={server.log} />
              <ServerTrouble answer={ttsAnswer} store={server.voiceOutput} />
            </>
          ) : null}
          <VoiceRow
            server={server}
            speaker={speaker}
            turnedOn={turnedOn}
            onTurnedOn={setTurnedOn}
            revision={revision}
          />
          <FillerRow
            settings={fillerSettings}
            getFillerConfig={getFillerConfig}
            preview={fillerPreview}
            revision={revision}
          />
        </div>
      </TabGroup>
      <TabGroup scope="all" title={t("voice.group_listen")}>
        <div className="yui-group">
          {showVoiceInput ? (
            <>
              <StoreSwitchRow
                className="yui-voice-switch"
                labelKey="voice_input.label"
                ariaKey="voice_input.label"
                store={voiceInput}
                logKey="voice_input_toggle"
                log={server.log}
              />
              <ServerTrouble answer={sttAnswer} store={voiceInput} />
              {pushToTalkRow?.(focusSttUrl)}
            </>
          ) : null}
        </div>
      </TabGroup>
      <TabAdvanced>
        <VoiceAdvancedContent
          server={server}
          serverHandle={serverHandle}
          ttsParamsSettings={ttsParamsSettings}
          stt={stt}
          sttHandle={sttHandle}
          vad={vad}
          readingsSettings={readingsSettings}
          bargeIn={bargeIn}
          turnedOn={turnedOn}
          ttsAnswer={ttsAnswer}
          onTtsAnswer={setTtsAnswer}
          onSttAnswer={setSttAnswer}
        />
      </TabAdvanced>
    </>
  );
}
