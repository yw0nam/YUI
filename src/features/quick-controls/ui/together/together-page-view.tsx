/** The Together page: the switch rows and the chain cap, then the characters on the desktop. */

import type { PersonaConfig } from "../../../../config/validators/persona/types";
import type { Logger } from "../../../../logger";
import type {
  GuardrailsSettingsStore,
  RateLimitDefaults,
} from "../../../../settings/backend/guardrails-settings";
import type { PresetRegistry } from "../../../../settings/preset/preset-registry";
import { StoreSwitchRow, type SwitchRowStore } from "../switches/store-switch-row";
import { ChainCapRow } from "./chain-cap/chain-cap-row";
import { CharactersSection, type WindowsPort } from "./characters/characters-section";

interface TogetherPageViewProps {
  unifiedChatSwitch?: SwitchRowStore;
  oneVoiceSettings?: SwitchRowStore;
  relationsSwitch?: SwitchRowStore;
  moodSwitch?: SwitchRowStore;
  rateLimitSettings?: GuardrailsSettingsStore;
  /** The bundled defaults, read by a refresh. */
  rateLimitDefaults: RateLimitDefaults | undefined;
  registry?: Pick<PresetRegistry, "get" | "subscribe">;
  petWindows?: WindowsPort;
  boundId?: string | null;
  getPersona?: () => PersonaConfig | undefined;
  log: Logger;
}

export function TogetherPageView({
  unifiedChatSwitch,
  oneVoiceSettings,
  relationsSwitch,
  moodSwitch,
  rateLimitSettings,
  rateLimitDefaults,
  registry,
  petWindows,
  boundId,
  getPersona,
  log,
}: TogetherPageViewProps) {
  return (
    <>
      {unifiedChatSwitch ||
      oneVoiceSettings ||
      relationsSwitch ||
      moodSwitch ||
      rateLimitSettings ? (
        <div className="yui-sec">
          <div className="yui-group">
            {unifiedChatSwitch ? (
              <StoreSwitchRow
                className="yui-unified-switch"
                labelKey="unified.enable_label"
                subKey="unified.enable_sub"
                ariaKey="unified.enable_label"
                store={unifiedChatSwitch}
                logKey="unified_chat_toggle"
                log={log}
              />
            ) : null}
            {oneVoiceSettings ? (
              <StoreSwitchRow
                className="yui-one-voice-switch"
                labelKey="one_voice.label"
                subKey="one_voice.sub"
                ariaKey="one_voice.aria"
                store={oneVoiceSettings}
                logKey="one_voice_toggle"
                log={log}
              />
            ) : null}
            {relationsSwitch ? (
              <StoreSwitchRow
                className="yui-relations-switch"
                labelKey="relations.section"
                ariaKey="relations.aria"
                store={relationsSwitch}
                logKey="relations_toggle"
                log={log}
              />
            ) : null}
            {moodSwitch ? (
              <StoreSwitchRow
                className="yui-mood-switch"
                labelKey="mood.switch_label"
                subKey="mood.switch_sub"
                ariaKey="mood.switch_aria"
                store={moodSwitch}
                logKey="mood_toggle"
                log={log}
              />
            ) : null}
            {rateLimitSettings ? (
              <ChainCapRow store={rateLimitSettings} defaults={rateLimitDefaults} />
            ) : null}
          </div>
        </div>
      ) : null}
      {registry && petWindows ? (
        <CharactersSection
          registry={registry}
          petWindows={petWindows}
          boundId={boundId ?? null}
          getPersona={getPersona}
          log={log}
        />
      ) : null}
    </>
  );
}
