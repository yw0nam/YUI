/** The Voice tab's Advanced content: the speaking server and tuning, then the listening server rows. */

import type { Ref } from "react";
import type { createReadingsSettings } from "../../../../../settings/voice/readings-settings";
import type { TtsParamsSettingsStore } from "../../../../../settings/voice/tts-params/tts-params-settings";
import type { createVadSettings } from "../../../../../settings/voice/vad-settings";
import { t } from "../../../../../ui/i18n";
import { ReadingsRow } from "../../listening/readings/readings-row";
import { SilenceRow } from "../../listening/silence/silence-row";
import { SttRow, type SttRowDeps, type SttRowHandle } from "../../listening/stt-server/stt-row";
import type { ServerAnswer } from "../../sections/server-line/server-line";
import { StoreSwitchRow, type SwitchRowStore } from "../../switches/store-switch-row";
import type { VoiceServerDeps, VoiceServerHandle } from "../../voice/server/voice-server-row";
import { VoiceServerRow } from "../../voice/server/voice-server-row";
import { TuningRows } from "../../voice/tuning/tuning-section";
import { type Tuning, useTuning } from "../../voice/tuning/use-tuning";
import { TabGroup } from "../tab-group";

type VadSettings = ReturnType<typeof createVadSettings>;
type ReadingsSettings = ReturnType<typeof createReadingsSettings>;

const MOVED_SUBS = ["speed", "style_weight", "temperature", "top_p"] as const;

function TuningHelp({ tuning }: { tuning: Tuning }) {
  return (
    <>
      <p>{t("voice_tuning.note", { provider: tuning.adapter.displayName })}</p>
      {MOVED_SUBS.filter((name) => name in tuning.properties).map((name) => (
        <p key={name}>{t(`voice_tuning.${name}.sub`)}</p>
      ))}
    </>
  );
}

function ListeningHelp() {
  return (
    <>
      <p>{t("reading.note")}</p>
      <p>{t("reading.sub")}</p>
      <p>{t("reading.foot")}</p>
    </>
  );
}

export interface VoiceAdvancedContentProps {
  server: VoiceServerDeps;
  serverHandle: Ref<VoiceServerHandle>;
  ttsParamsSettings: TtsParamsSettingsStore;
  stt: SttRowDeps;
  sttHandle: Ref<SttRowHandle>;
  vad: VadSettings;
  readingsSettings: ReadingsSettings;
  bargeIn: SwitchRowStore;
  turnedOn: string | null;
  ttsAnswer: ServerAnswer;
  onTtsAnswer: (answer: ServerAnswer) => void;
  onSttAnswer: (answer: ServerAnswer) => void;
}

export function VoiceAdvancedContent({
  server,
  serverHandle,
  ttsParamsSettings,
  stt,
  sttHandle,
  vad,
  readingsSettings,
  bargeIn,
  turnedOn,
  ttsAnswer,
  onTtsAnswer,
  onSttAnswer,
}: VoiceAdvancedContentProps) {
  const tuning = useTuning(ttsParamsSettings, server.endpointsSettings, server.getEndpoints);
  return (
    <>
      <TabGroup scope="character" title={t("voice.group_tts_server")}>
        <div className="yui-group">
          <VoiceServerRow
            deps={server}
            handle={serverHandle}
            turnedOn={turnedOn}
            answer={ttsAnswer}
            onAnswer={onTtsAnswer}
          />
        </div>
      </TabGroup>
      {tuning ? (
        <TabGroup
          scope="character"
          title={t("voice.tuning_group", { provider: tuning.adapter.displayName })}
          help={<TuningHelp tuning={tuning} />}
        >
          <div className="yui-group yui-tuning">
            <TuningRows tuning={tuning} store={ttsParamsSettings} log={server.log} />
          </div>
        </TabGroup>
      ) : null}
      <TabGroup scope="all" title={t("voice.group_stt_server")} help={<ListeningHelp />}>
        <div className="yui-group">
          <SttRow deps={stt} handle={sttHandle} onAnswer={onSttAnswer} />
          <SilenceRow vad={vad} log={stt.log} />
          <StoreSwitchRow
            className="yui-bargein-switch"
            labelKey="voice_input.bargein_label"
            ariaKey="voice_input.bargein_label"
            store={bargeIn}
            logKey="bargein_toggle"
            log={stt.log}
          />
          <ReadingsRow store={readingsSettings} />
        </div>
      </TabGroup>
    </>
  );
}
