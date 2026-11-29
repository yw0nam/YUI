/** The STT section: the type the protocol names, the URL, model and language fields, its server line, and its reset. */

import { useLayoutEffect, useState } from "react";
import type { EndpointsConfig } from "../../../../contract";
import type { ServerCheck } from "../../../../io/chat/models/server-check";
import type { Logger } from "../../../../logger";
import type { ApiKeySettingsStore } from "../../../../settings/backend/api-key-settings";
import { createEndpointsSettings } from "../../../../settings/backend/endpoints-settings";
import type {
  createSttServerSettings,
  SttServerOverrides,
} from "../../../../settings/backend/stt-server-settings";
import { Select } from "../../../controls/select";
import { t } from "../../../i18n";
import { STT_LANGUAGE_SUGGESTIONS } from "../../constants";
import { useEndpointForm } from "../../sections/endpoint-fields/endpoint-form";
import { EndpointRow } from "../../sections/endpoint-fields/endpoint-row";
import { ResetRow } from "../../sections/endpoint-fields/reset-row";
import { SelectRow } from "../../sections/endpoint-fields/select-row";
import { hostOf } from "../../sections/server-line/host";
import { ServerLine, type ServerLineRun } from "../../sections/server-line/server-line";

export interface SttServerDeps {
  sttServerSettings: ReturnType<typeof createSttServerSettings>;
  /** The STT key store: the server line checks again when it commits. */
  sttKeySettings: Pick<ApiKeySettingsStore, "subscribe">;
  /** Default bundled-config endpoints to show as placeholder (undefined if not loaded). */
  getSttServerDefaults?: () => SttServerOverrides | undefined;
  /** The window's effective endpoints: the host and watch the line shows are the ones the check reads. */
  getEndpoints?: () => EndpointsConfig | null;
  /** Asks the STT server whether it answers; absent keeps the line hidden. */
  checkSttServer?: () => Promise<ServerCheck | null>;
  isOpen: () => boolean;
  log: Logger;
}

/** What the page calls on the section; set while it is mounted. */
export interface SttServerHandle {
  current: {
    /** Lands the dirty STT fields. */
    commit(): void;
    /** The page was entered: the server line runs. */
    entered(): void;
  } | null;
}

export function SttSection({ handle, ...deps }: SttServerDeps & { handle: SttServerHandle }) {
  const { getEndpoints, log } = deps;
  // Stub for the test commit: the fields write to a store of their own, not to sttServerSettings.
  const [store] = useState(() => createEndpointsSettings());
  const [line] = useState<ServerLineRun>(() => ({ current: null }));
  // The shared STT key is not the form's: Reset STT leaves it.
  const form = useEndpointForm({ endpointsSettings: store, keyStores: {}, log });

  useLayoutEffect(() => {
    handle.current = { commit: form.commitDirty, entered: () => line.current?.() };
    return () => {
      handle.current = null;
    };
  }, [handle, form, line]);

  const defaults = undefined as SttServerOverrides | undefined;
  return (
    <section className="yui-sec yui-endpoints yui-svc" data-svc="stt">
      <div className="yui-sec__head">
        <h2 className="yui-sec__title">{t("svc.stt")}</h2>
        <span className="yui-endpoints__hint">{t("svc.stt_hint")}</span>
      </div>
      <div className="yui-group">
        <SelectRow id="yui-svc-stt-type" labelKey="svc.type_label">
          {/* Disabled: the row only names the protocol. */}
          <Select
            id="yui-svc-stt-type"
            className="yui-select--single"
            aria-label={t("svc.type_label")}
            value="stt"
            items={[{ value: "stt", label: t("svc.stt_type") }]}
            onValueChange={() => {}}
            disabled
          />
        </SelectRow>
        <EndpointRow field="stt_base_url" form={form} placeholder={defaults?.stt_base_url} />
        <EndpointRow field="stt_model" form={form} placeholder={defaults?.stt_model} />
        <EndpointRow
          field="stt_language"
          form={form}
          placeholder={defaults?.stt_language}
          suggestions={STT_LANGUAGE_SUGGESTIONS}
          subKey="endpoints.stt_language.sub"
        />
        {deps.checkSttServer && getEndpoints ? (
          <ServerLine
            check={deps.checkSttServer}
            host={() => hostOf(getEndpoints()?.stt_base_url ?? "")}
            watch={() => getEndpoints()?.stt_base_url ?? ""}
            subscribe={store.subscribe}
            subscribeKey={deps.sttKeySettings.subscribe}
            isOpen={deps.isOpen}
            run={line}
          />
        ) : null}
        <ResetRow svc="stt" form={form} />
      </div>
    </section>
  );
}
