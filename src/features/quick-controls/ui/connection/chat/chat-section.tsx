/**
 * Chat section of "Set it by hand": the chat protocol and provider preset selects, the URL, the
 * model field with the server's ids, the context window, the key, and the status line that the
 * WebSocket client's state or the model-list read fills.
 */

import { type Ref, useEffect, useImperativeHandle, useState, useSyncExternalStore } from "react";
import { type EndpointsConfig, isWebSocketApi } from "../../../../../contract";
import type { WebSocketClientState } from "../../../../../io/chat/websocket/websocket-client";
import type { Logger } from "../../../../../logger";
import type { ChatKeySettingsStore } from "../../../../../settings/backend/api-key-settings";
import {
  AGENT_PRESETS,
  agentUrl,
  CHAT_PRESET_CUSTOM,
  chatPresetOf,
} from "../../../../../settings/backend/chat-provider-presets";
import {
  type createEndpointsSettings,
  type EndpointOverrides,
  effectiveChatApi,
  isValidEndpointUrl,
  mergeEndpoints,
} from "../../../../../settings/backend/endpoints-settings";
import { Select } from "../../../../../ui/controls/select";
import { t } from "../../../../../ui/i18n";
import type { EndpointForm } from "../../sections/endpoint-fields/endpoint-form";
import { EndpointRow } from "../../sections/endpoint-fields/endpoint-row";
import { ResetRow } from "../../sections/endpoint-fields/reset-row";
import { SelectRow } from "../../sections/endpoint-fields/select-row";
import { KeyRow, type KeyRowCommit } from "../../sections/key-row/key-row";
import { SectionHead } from "../../sections/section-head/section-head";
import { hostOf } from "../../sections/server-line/host";
import { StatusLine, webSocketStatusView } from "../../sections/status-line/status-line";
import { WebSocketReason } from "../../sections/websocket-reason/websocket-reason";
import { ChatTypeRow, chatTypeName } from "./chat-type";
import { ContextWindowRow } from "./context-window-row";
import { ModelField } from "./model-field";
import { createModelRead, modelReadAction } from "./model-read";
import { type ModelStatusPhase, modelStatusView } from "./model-status";

type EndpointsSettingsStore = ReturnType<typeof createEndpointsSettings>;

/** The slice of the WebSocket port the status line needs — a state to show and a way to open now. */
export interface ChatWebSocketPort {
  getState(): WebSocketClientState;
  onState(cb: (state: WebSocketClientState) => void): () => void;
  reconnectNow(): void;
}

/** What "Set it by hand" calls on the chat section; set while it is mounted. */
export interface ChatSectionHandle {
  /** After a trigger (entry, a URL, key or protocol commit, Reconnect): read, clear, or hand over to WebSocket. */
  evaluate(): void;
  /** The panel closed: drop the in-flight read. */
  close(): void;
}

const NO_SOCKET = () => () => {};
const MODEL_LABEL_ID = "yui-chat-model-list-label";

export function ChatSection({
  endpointsSettings,
  chatKeySettings,
  form,
  getEndpointDefaults,
  getDefaultChatApi,
  webSocketClient,
  getChatApiKey,
  getFetch,
  keyCommit,
  onChatCommit,
  handle,
  log,
}: {
  endpointsSettings: EndpointsSettingsStore;
  chatKeySettings: ChatKeySettingsStore;
  form: EndpointForm;
  /** Default bundled-config endpoints — the effective URL/model when the override is empty. */
  getEndpointDefaults?: () => EndpointOverrides | undefined;
  /** Default bundled-config value for the chat protocol when no override (undefined if not loaded). */
  getDefaultChatApi?: () => string | undefined;
  webSocketClient?: ChatWebSocketPort;
  /** Resolves the chat key the chat turn would send, per request (SecretProvider path). */
  getChatApiKey?: () => Promise<string | undefined>;
  /** Environment fetch for the read (selectFetch()), undefined → globalThis.fetch. */
  getFetch?: () => Promise<typeof globalThis.fetch | undefined>;
  keyCommit: Ref<KeyRowCommit>;
  /** A chat URL, key or protocol commit landed. */
  onChatCommit: () => void;
  handle: Ref<ChatSectionHandle>;
  log: Logger;
}) {
  const [modelPhase, setModelPhase] = useState<ModelStatusPhase | null>(null);
  const [ids, setIds] = useState<readonly string[]>([]);
  const webSocketState = useSyncExternalStore(webSocketClient?.onState ?? NO_SOCKET, () =>
    webSocketClient?.getState(),
  );

  const [chat] = useState(() => {
    const chatApi = () =>
      effectiveChatApi(endpointsSettings.current().chat_api, getDefaultChatApi?.());
    // The same effective URL a chat turn reads — bundled defaults under the trimmed overrides.
    const effectiveUrl = (): string => {
      const base: EndpointsConfig = {
        chat_base_url: getEndpointDefaults?.()?.chat_base_url ?? "",
        stt_base_url: "",
        tts_base_url: "",
      };
      return mergeEndpoints(base, endpointsSettings.current()).chat_base_url;
    };
    const read = createModelRead({
      getApiKey: getChatApiKey ?? (async () => undefined),
      getFetch: getFetch ?? (async () => undefined),
      onPhase(phase) {
        setModelPhase(phase.phase === "cleared" ? null : phase);
        if (phase.phase === "done" && phase.result.kind === "ok") setIds(phase.result.ids);
        else if (phase.phase !== "reading") setIds([]);
      },
    });
    return {
      chatApi,
      effectiveUrl,
      read,
      evaluate(): void {
        const action = modelReadAction({
          webSocket: isWebSocketApi(chatApi()),
          readable: getChatApiKey !== undefined && getFetch !== undefined,
          urlValid: isValidEndpointUrl(form.value("chat_base_url")),
          hasEffectiveUrl: effectiveUrl() !== "",
        });
        if (action === "websocket") {
          // Switching to WebSocket: the model list has no owner here — the line shows the socket state.
          read.abort();
          setIds([]);
          setModelPhase(null);
        } else if (action === "clear") read.clear();
        else read.start(effectiveUrl());
      },
      close: () => read.abort(),
    };
  });

  useImperativeHandle(handle, () => chat, [chat]);

  useEffect(() => () => chat.read.abort(), [chat]);

  const api = chat.chatApi();
  const webSocket = isWebSocketApi(api);
  const url = endpointsSettings.current().chat_base_url.trim();
  const preset = chatPresetOf(api, url)?.id ?? CHAT_PRESET_CUSTOM;
  const defaults = getEndpointDefaults?.();
  const view = webSocket
    ? webSocketState === undefined
      ? null
      : webSocketStatusView(webSocketState)
    : modelPhase === null
      ? null
      : modelStatusView({
          phase: modelPhase,
          typedModel: form.value("chat_model"),
          defaultModel: defaults?.chat_model,
          host: hostOf(chat.effectiveUrl()),
        });

  function pickPreset(id: string): void {
    const picked = AGENT_PRESETS.find((p) => p.id === id);
    // Custom autofills nothing — it is where the select lands when the URL matches no preset.
    if (!picked) return;
    form.commitField("chat_base_url", agentUrl(picked));
    if (picked.chatApi !== undefined) {
      endpointsSettings.set({ chat_api: picked.chatApi });
      onChatCommit();
    }
    log.info("chat_preset_select", { preset: picked.id });
  }

  return (
    <section className="yui-sec yui-endpoints yui-svc" data-svc="chat">
      <SectionHead title={t("svc.chat")}>
        <span className="yui-endpoints__hint yui-chat-summary-hint">{chatTypeName(api)}</span>
      </SectionHead>
      <div className="yui-group">
        <ChatTypeRow
          api={api}
          onPick={(next) => {
            endpointsSettings.set({ chat_api: next });
            log.info("chat_api_change", { api: next });
            onChatCommit();
          }}
        />
        <SelectRow id="yui-svc-chat-preset" labelKey="svc.chat_preset_label">
          <Select
            id="yui-svc-chat-preset"
            className="yui-chat-preset"
            aria-label={t("svc.chat_preset_aria")}
            value={preset}
            items={[
              ...AGENT_PRESETS.map((p) => ({ value: p.id, label: p.name })),
              { value: CHAT_PRESET_CUSTOM, label: t("svc.chat_preset_custom") },
            ]}
            onValueChange={pickPreset}
          />
        </SelectRow>
        <EndpointRow field="chat_base_url" form={form} placeholder={defaults?.chat_base_url} />
        <EndpointRow
          field="chat_model"
          form={form}
          labelId={MODEL_LABEL_ID}
          // WebSocket carries no model of its own, so the field is disabled there with its reason.
          reason={<WebSocketReason reasonKey="websocket.reason_model" hidden={!webSocket} />}
          control={
            <ModelField
              value={form.value("chat_model")}
              ids={ids}
              disabled={webSocket}
              placeholder={defaults?.chat_model}
              labelId={MODEL_LABEL_ID}
              onType={(next) => form.type("chat_model", next)}
              onCommit={(next) => form.commitField("chat_model", next)}
              onBlur={() => form.commitDirty()}
            />
          }
        />
        <ContextWindowRow
          endpointsSettings={endpointsSettings}
          placeholder={defaults?.chat_model_context_window}
        />
        <KeyRow
          idPrefix="chatkey"
          store={chatKeySettings}
          log={log}
          commit={keyCommit}
          onCommitted={onChatCommit}
          // A WebSocket backend refuses to serve without a key, so the row does not call it optional there.
          emptySubKey={webSocket ? "chatkey.sub_websocket" : undefined}
        />
        <StatusLine
          view={view}
          onAction={() => (webSocket ? webSocketClient?.reconnectNow() : chat.evaluate())}
        />
        <ResetRow svc="chat" form={form} />
      </div>
    </section>
  );
}
