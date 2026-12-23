/**
 * The main voice row: the active voice's name and the speaker list when opened, or the Fish key
 * step and its caution row while no voice server is set.
 */

import { type ReactNode, useSyncExternalStore } from "react";
import { isChatConfigured } from "../../../../dispatcher/backend/backend-caller";
import { TTS_ADAPTERS } from "../../../../io/voice/tts-providers/tts-adapters";
import { Button } from "../../../../ui/controls/button/button";
import { CautionRow } from "../../../../ui/controls/caution-row/caution-row";
import { DisclosureRow } from "../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../ui/i18n";
import type { VoiceServerDeps } from "./server/voice-server-row";
import { VoiceStep } from "./server/voice-step";
import { SpeakerSection, type SpeakerSectionProps } from "./speaker/speaker-section";

export interface VoiceRowProps {
  server: VoiceServerDeps;
  speaker: Omit<SpeakerSectionProps, "revision">;
  /** The default voice named after turning voice on in this window. */
  turnedOn: string | null;
  onTurnedOn(name: string): void;
  revision: number;
}

interface VoiceRowFrameProps {
  speakerSelection: SpeakerSectionProps["speakerSelection"];
  set: boolean;
  children: ReactNode;
}

/** The row's shell follows the active voice's name without redrawing the open speaker list. */
function VoiceRowFrame({ speakerSelection, set, children }: VoiceRowFrameProps) {
  const activeName = useSyncExternalStore(speakerSelection.subscribe, () => {
    const active = speakerSelection.getActive();
    return active.label ?? active.id;
  });
  const value = set ? activeName || t("voice.no_voice") : t("voice.no_server");
  return (
    <DisclosureRow className="yui-voice-main" label={t("voice.voices_label")} value={value}>
      {children}
    </DisclosureRow>
  );
}

export function VoiceRow({ server, speaker, turnedOn, onTurnedOn, revision }: VoiceRowProps) {
  const { endpointsSettings, getEndpointDefaults, getEndpoints } = server;
  const storedUrl = useSyncExternalStore(
    endpointsSettings.subscribe,
    () => endpointsSettings.current().tts_base_url,
  );
  const url = storedUrl || getEndpointDefaults?.()?.tts_base_url || "";
  const set = url !== "";
  const activeTurnedOn =
    turnedOn !== null && url === TTS_ADAPTERS.fish.defaultUrl ? turnedOn : null;
  const endpoints = getEndpoints?.();
  const noBrain = endpoints != null && !isChatConfigured(endpoints);
  const hasStep = Boolean(server.ttsSettings && server.getDefaultVoices?.());

  return (
    <VoiceRowFrame speakerSelection={speaker.speakerSelection} set={set}>
      {!set && hasStep ? (
        <>
          <CautionRow label={t("start.voice_make_caution")}>
            <p>{t("start.voice_make_cost")}</p>
          </CautionRow>
          <VoiceStep
            endpointsSettings={endpointsSettings}
            ttsKeySettings={server.ttsKeySettings}
            ttsSettings={server.ttsSettings!}
            speakerSelection={server.speakerSelection}
            getDefaultVoices={server.getDefaultVoices ?? (() => undefined)}
            getFetch={async () => server.getFetch?.()}
            onTurnedOn={onTurnedOn}
            hidden={false}
          />
        </>
      ) : null}
      {activeTurnedOn !== null ? (
        <p className="yui-voice-server__is-on" role="status">
          {t("start.voice_is_on", { name: activeTurnedOn })}
        </p>
      ) : null}
      {activeTurnedOn !== null && noBrain ? (
        <p className="yui-sec__note yui-voice-server__brain">
          {t("start.voice_wait_brain")}{" "}
          <Button variant="link" onClick={server.openConnection}>
            {t("tabs.connection")}
          </Button>
        </p>
      ) : null}
      <SpeakerSection {...speaker} revision={revision} />
    </VoiceRowFrame>
  );
}
