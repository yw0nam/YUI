/** The Voice server row's opened fields: provider, URL, model, key and reset. */

import type { Ref } from "react";
import { TTS_PROVIDERS } from "../../../../../config/tts-provider";
import { TTS_ADAPTERS } from "../../../../../io/voice/tts-providers/tts-adapters";
import type { Logger } from "../../../../../logger";
import type { ApiKeySettingsStore } from "../../../../../settings/backend/api-key-settings";
import type {
  createEndpointsSettings,
  EndpointOverrides,
} from "../../../../../settings/backend/endpoints-settings";
import { Row } from "../../../../../ui/controls/row/row";
import { Select } from "../../../../../ui/controls/select";
import { t } from "../../../../../ui/i18n";
import type { EndpointForm } from "../../sections/endpoint-fields/endpoint-form";
import { ResetRow } from "../../sections/endpoint-fields/reset-row";
import { EndpointFieldRow } from "../fields/endpoint-field-row";
import { KeyField, type KeyFieldCommit } from "../fields/key-field";

export interface TtsFieldsProps {
  endpointsSettings: ReturnType<typeof createEndpointsSettings>;
  ttsKeySettings: ApiKeySettingsStore;
  form: EndpointForm;
  defaults?: EndpointOverrides;
  keyCommit: Ref<KeyFieldCommit>;
  log: Logger;
}

export function TtsFields({
  endpointsSettings,
  ttsKeySettings,
  form,
  defaults,
  keyCommit,
  log,
}: TtsFieldsProps) {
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
    <div className="yui-svc yui-endpoints" data-svc="tts">
      <Row htmlFor="yui-svc-tts-provider" label={t("svc.tts_type")}>
        <Select
          id="yui-svc-tts-provider"
          className="yui-tts-provider"
          aria-label={t("svc.tts_preset_aria")}
          value={provider}
          items={TTS_PROVIDERS.map((id) => ({ value: id, label: TTS_ADAPTERS[id].displayName }))}
          onValueChange={pickProvider}
        />
      </Row>
      <EndpointFieldRow
        field="tts_base_url"
        id="yui-ep-tts_base_url"
        label={t("endpoints.tts_base_url.label")}
        value={form.value("tts_base_url")}
        placeholder={t("endpoints.placeholder_default")}
        url
        onChange={(value) => form.type("tts_base_url", value)}
        onCommit={() => form.commitDraft("tts_base_url")}
        onBlur={() => form.commitDirty()}
      />
      <EndpointFieldRow
        field="tts_model"
        id="yui-ep-tts_model"
        label={t("endpoints.tts_model.label")}
        value={form.value("tts_model")}
        placeholder={t("endpoints.placeholder_default")}
        onChange={(value) => form.type("tts_model", value)}
        onCommit={() => form.commitDraft("tts_model")}
        onBlur={() => form.commitDirty()}
      />
      <KeyField idPrefix="ttskey" store={ttsKeySettings} log={log} commit={keyCommit} />
      <ResetRow svc="tts" form={form} />
    </div>
  );
}
