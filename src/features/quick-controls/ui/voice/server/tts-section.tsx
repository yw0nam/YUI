/** The TTS section: the provider select, the URL and model fields, the key, and its reset. */

import type { Ref } from "react";
import { TTS_PROVIDERS } from "../../../../../config/tts-provider";
import { TTS_ADAPTERS } from "../../../../../io/voice/tts-providers/tts-adapters";
import type { Logger } from "../../../../../logger";
import type { ApiKeySettingsStore } from "../../../../../settings/backend/api-key-settings";
import type {
  createEndpointsSettings,
  EndpointOverrides,
} from "../../../../../settings/backend/endpoints-settings";
import { Select } from "../../../../../ui/controls/select";
import { t } from "../../../../../ui/i18n";
import type { EndpointForm } from "../../sections/endpoint-fields/endpoint-form";
import { EndpointRow } from "../../sections/endpoint-fields/endpoint-row";
import { ResetRow } from "../../sections/endpoint-fields/reset-row";
import { SelectRow } from "../../sections/endpoint-fields/select-row";
import { KeyRow, type KeyRowCommit } from "../../sections/key-row/key-row";
import { SectionHead } from "../../sections/section-head/section-head";

export function TtsSection({
  endpointsSettings,
  ttsKeySettings,
  form,
  defaults,
  keyCommit,
  log,
}: {
  endpointsSettings: ReturnType<typeof createEndpointsSettings>;
  ttsKeySettings: ApiKeySettingsStore;
  form: EndpointForm;
  defaults?: EndpointOverrides;
  keyCommit: Ref<KeyRowCommit>;
  log: Logger;
}) {
  // The override, else the bundled default.
  const provider =
    endpointsSettings.current().tts_provider || defaults?.tts_provider || TTS_PROVIDERS[0];

  function pickProvider(id: string): void {
    const known = TTS_PROVIDERS.find((p) => p === id);
    if (!known) return;
    const adapter = TTS_ADAPTERS[known];
    // One store write, so the voice list and vocabulary reload once for the switch.
    endpointsSettings.set({
      tts_provider: known,
      tts_base_url: adapter.defaultUrl,
      tts_model: adapter.defaultModel,
    });
    form.drop(["tts_base_url", "tts_model"]);
    log.info("tts_provider_select", { provider: known });
  }

  return (
    <section className="yui-sec yui-endpoints yui-svc" data-svc="tts">
      <SectionHead title={t("svc.tts")}>
        <span className="yui-endpoints__hint">{t("svc.tts_hint")}</span>
      </SectionHead>
      <div className="yui-group">
        <SelectRow id="yui-svc-tts-provider" labelKey="svc.tts_type">
          <Select
            id="yui-svc-tts-provider"
            className="yui-tts-provider"
            aria-label={t("svc.tts_preset_aria")}
            value={provider}
            items={TTS_PROVIDERS.map((id) => ({ value: id, label: TTS_ADAPTERS[id].displayName }))}
            onValueChange={pickProvider}
          />
        </SelectRow>
        <EndpointRow field="tts_base_url" form={form} placeholder={defaults?.tts_base_url} />
        <EndpointRow field="tts_model" form={form} placeholder={defaults?.tts_model} />
        <KeyRow idPrefix="ttskey" store={ttsKeySettings} log={log} commit={keyCommit} />
        <ResetRow svc="tts" form={form} />
      </div>
    </section>
  );
}
