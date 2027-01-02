/**
 * The speech recognition server row in Advanced: its host or none at rest, and its URL, model,
 * language, server line, reset and key when opened. The tab reaches it through `handle`.
 */

import { type Ref, useImperativeHandle, useRef, useSyncExternalStore } from "react";
import type { EndpointsConfig } from "../../../../../contract";
import type { ServerCheck } from "../../../../../io/http/server-check";
import type { Logger } from "../../../../../logger";
import type { ApiKeySettingsStore } from "../../../../../settings/backend/api-key-settings";
import {
  type createSttServerSettings,
  STT_SERVER_FIELD_SPECS,
  type SttServerOverrides,
} from "../../../../../settings/backend/stt-server-settings";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { t } from "../../../../../ui/i18n";
import { STT_LANGUAGE_SUGGESTIONS } from "../../constants";
import { EndpointRow } from "../../sections/endpoint-fields/endpoint-row";
import { ResetRow } from "../../sections/endpoint-fields/reset-row";
import { useFieldForm } from "../../sections/endpoint-fields/use-field-form";
import { KeyRow, type KeyRowCommit } from "../../sections/key-row/key-row";
import { hostOf } from "../../sections/server-line/host";
import {
  type ServerAnswer,
  ServerLine,
  type ServerLineRun,
} from "../../sections/server-line/server-line";
import { openAndFocus } from "../../tabs/open-and-focus";

export interface SttRowDeps {
  sttServerSettings: ReturnType<typeof createSttServerSettings>;
  sttKeySettings: ApiKeySettingsStore;
  /** Default bundled-config endpoints to show as placeholders (undefined if not loaded). */
  getSttServerDefaults?: () => SttServerOverrides | undefined;
  /** The window's effective endpoints: the host and watch the line shows are the ones the check reads. */
  getEndpoints?: () => EndpointsConfig | null;
  /** Asks the STT server whether it answers; absent keeps the line hidden. */
  checkSttServer?: () => Promise<ServerCheck | null>;
  log: Logger;
}

/** What the tab calls on the row; set while it is mounted. */
export interface SttRowHandle {
  /** Lands the STT key draft and the dirty STT fields. */
  commit(): void;
  /** The tab was entered: the server line runs. */
  entered(): void;
}

interface SttRowProps {
  deps: SttRowDeps;
  handle: Ref<SttRowHandle>;
  onAnswer: (answer: ServerAnswer) => void;
}

export function SttRow({ deps, handle, onAnswer }: SttRowProps) {
  const { sttServerSettings, sttKeySettings, getEndpoints, log } = deps;
  const line = useRef<ServerLineRun>(null);
  const keyCommit = useRef<KeyRowCommit>(null);
  const hand = useRef<HTMLDetailsElement>(null);
  // The shared STT key is not the form's: Reset STT leaves it.
  const form = useFieldForm({
    store: sttServerSettings,
    fields: STT_SERVER_FIELD_SPECS,
    keyStores: {},
    log,
  });
  const host = useSyncExternalStore(sttServerSettings.subscribe, () => {
    const url = getEndpoints?.()?.stt_base_url || deps.getSttServerDefaults?.()?.stt_base_url || "";
    return hostOf(url) || url;
  });

  useImperativeHandle(
    handle,
    () => ({
      commit() {
        keyCommit.current?.();
        form.commitDirty();
      },
      entered: () => line.current?.(),
    }),
    [form],
  );

  return (
    <DisclosureRow
      className="yui-stt-row"
      ref={hand}
      label={t("stt_server.label")}
      value={host || t("stt_server.none")}
    >
      <div className="yui-svc yui-endpoints" data-svc="stt">
        <EndpointRow
          field="stt_base_url"
          form={form}
          subKey=""
          placeholder={t("endpoints.placeholder_default")}
        />
        <EndpointRow
          field="stt_model"
          form={form}
          subKey=""
          placeholder={t("endpoints.placeholder_default")}
        />
        <EndpointRow
          field="stt_language"
          form={form}
          subKey=""
          placeholder={t("endpoints.stt_language.auto")}
          suggestions={STT_LANGUAGE_SUGGESTIONS}
        />
        {deps.checkSttServer && getEndpoints ? (
          <ServerLine
            check={deps.checkSttServer}
            host={() => hostOf(getEndpoints()?.stt_base_url ?? "")}
            watch={() => getEndpoints()?.stt_base_url ?? ""}
            subscribe={sttServerSettings.subscribe}
            subscribeKey={sttKeySettings.subscribe}
            run={line}
            refusedAction={{
              label: t("input.action_change_key"),
              run: () => openAndFocus(hand.current?.querySelector("#yui-sttkey-input")),
            }}
            onAnswer={onAnswer}
          />
        ) : null}
        <ResetRow svc="stt" form={form} />
      </div>
      <KeyRow
        idPrefix="sttkey"
        store={sttKeySettings}
        log={log}
        commit={keyCommit}
        sub={false}
        placeholder={{ saved: "key.placeholder_saved", empty: "key.placeholder_default" }}
      />
    </DisclosureRow>
  );
}
