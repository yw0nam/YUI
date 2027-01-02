/** The chat connection field by field, in Advanced: type, provider, address, model, thinking depth, context length, key and reset. */

import {
  type Ref,
  useImperativeHandle,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { isWebSocketApi } from "../../../../../contract";
import type { Logger } from "../../../../../logger";
import type { ChatKeySettingsStore } from "../../../../../settings/backend/api-key-settings";
import {
  AGENT_PRESETS,
  agentUrl,
  CHAT_PRESET_CUSTOM,
} from "../../../../../settings/backend/chat-provider-presets";
import {
  type createEndpointsSettings,
  ENDPOINT_FIELD_SPECS,
  type EndpointOverrides,
} from "../../../../../settings/backend/endpoints-settings";
import { Row } from "../../../../../ui/controls/row/row";
import { Select } from "../../../../../ui/controls/select";
import { t } from "../../../../../ui/i18n";
import { EndpointRow } from "../../sections/endpoint-fields/endpoint-row";
import { ResetRow } from "../../sections/endpoint-fields/reset-row";
import { SelectRow } from "../../sections/endpoint-fields/select-row";
import { useFieldForm } from "../../sections/endpoint-fields/use-field-form";
import { KeyRow, type KeyRowCommit } from "../../sections/key-row/key-row";
import { TabGroup } from "../../tabs/tab-group";
import type { ChatConnection } from "../chat-connection";
import { ChatTypeRow } from "./chat-type";
import { ContextWindowRow } from "./context-window-row";
import { EffortRow, type EffortRowProps } from "./effort-row";
import { ModelField } from "./model-field";
import { modelNote } from "./model-status";
import type { ServerRead } from "./server-read";
import "./chat-fields.css";

export interface ChatFieldsDeps {
  endpointsSettings: ReturnType<typeof createEndpointsSettings>;
  /** chat API key overrides store. Value is secret — no logging. */
  chatKeySettings: ChatKeySettingsStore;
  agentSettings: EffortRowProps["agentSettings"];
  /** Default bundled-config endpoints to show as placeholder (undefined if not loaded). */
  getEndpointDefaults?: () => EndpointOverrides | undefined;
  log: Logger;
}

interface ChatFieldsProps extends ChatFieldsDeps {
  connection: ChatConnection;
  serverRead: ServerRead;
  /** Lands the typed key, then the typed fields. */
  commit: Ref<() => void>;
}

const MODEL_LABEL_ID = "yui-chat-model-list-label";

export function ChatFields({
  connection,
  serverRead,
  endpointsSettings,
  chatKeySettings,
  agentSettings,
  getEndpointDefaults,
  log,
  commit,
}: ChatFieldsProps) {
  const keyCommit = useRef<KeyRowCommit>(null);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [onCommitted] = useState(() => () => {
    serverRead.evaluate();
    rerender();
  });
  const form = useFieldForm({
    store: endpointsSettings,
    fields: ENDPOINT_FIELD_SPECS,
    keyStores: { chat: chatKeySettings },
    onFieldCommit: (key) => {
      if (key === "chat_base_url") onCommitted();
    },
    onReset: onCommitted,
    log,
  });
  const read = useSyncExternalStore(serverRead.subscribe, serverRead.state);

  useImperativeHandle(
    commit,
    () => () => {
      keyCommit.current?.();
      form.commitDirty();
    },
    [form],
  );

  const chat = connection.read();
  const webSocket = isWebSocketApi(chat.api);
  const defaults = getEndpointDefaults?.();
  const typedModel = form.value("chat_model");
  const note = modelNote(read, typedModel || (defaults?.chat_model ?? ""));

  function pickPreset(id: string): void {
    const picked = AGENT_PRESETS.find((p) => p.id === id);
    // Custom autofills nothing — it is where the select lands when the URL matches no preset.
    if (!picked) return;
    connection.write({ api: picked.chatApi, url: agentUrl(picked) });
    form.drop(["chat_base_url"]);
    onCommitted();
    log.info("chat_preset_select", { preset: picked.id });
  }

  return (
    <TabGroup scope="character" title={t("start.by_hand")} help={t("svc.chat_help")}>
      <div className="yui-group yui-svc" data-svc="chat">
        <ChatTypeRow
          api={chat.api}
          onPick={(next) => {
            connection.write({ api: next });
            log.info("chat_api_change", { api: next });
            onCommitted();
          }}
        />
        <SelectRow id="yui-svc-chat-preset" labelKey="svc.chat_preset_label">
          <Select
            id="yui-svc-chat-preset"
            className="yui-chat-preset"
            aria-label={t("svc.chat_preset_aria")}
            value={chat.preset?.id ?? CHAT_PRESET_CUSTOM}
            items={[
              ...AGENT_PRESETS.map((p) => ({ value: p.id, label: p.name })),
              { value: CHAT_PRESET_CUSTOM, label: t("svc.chat_preset_custom") },
            ]}
            onValueChange={pickPreset}
          />
        </SelectRow>
        <EndpointRow
          field="chat_base_url"
          form={form}
          subKey=""
          placeholder={defaults?.chat_base_url}
        />
        {webSocket ? (
          <Row label={t("websocket.agent_model")}>
            <span className="yui-chat-fields__value">{t("websocket.agent_decides")}</span>
          </Row>
        ) : (
          <>
            <EndpointRow
              field="chat_model"
              form={form}
              subKey=""
              labelId={MODEL_LABEL_ID}
              reason={
                <span className="yui-row__sub yui-chat-fields__note" role="status" hidden={!note}>
                  {note}
                </span>
              }
              control={
                <ModelField
                  value={typedModel}
                  ids={read?.phase === "done" && read.result.kind === "ok" ? read.result.ids : []}
                  placeholder={defaults?.chat_model}
                  labelId={MODEL_LABEL_ID}
                  onType={(next) => form.type("chat_model", next)}
                  onCommit={(next) => form.commitField("chat_model", next)}
                  onBlur={() => form.commitDirty()}
                />
              }
            />
            <EffortRow agentSettings={agentSettings} log={log} />
          </>
        )}
        <ContextWindowRow
          endpointsSettings={endpointsSettings}
          placeholder={defaults?.chat_model_context_window}
        />
        <KeyRow
          idPrefix="chatkey"
          store={chatKeySettings}
          log={log}
          commit={keyCommit}
          onCommitted={onCommitted}
          // A WebSocket backend refuses to serve without a key, so the row says one is missing there.
          emptySubKey={webSocket ? "chatkey.sub_websocket" : undefined}
        />
        <ResetRow svc="chat" form={form} />
      </div>
    </TabGroup>
  );
}
