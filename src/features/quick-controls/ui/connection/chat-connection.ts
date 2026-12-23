/** The character's chat connection: how the stores read, and the one write of its type, address, model and key that the connect card and the fields in Advanced share. */

import { type ChatApi, isWebSocketApi } from "../../../../contract";
import type { WebSocketClientState } from "../../../../io/chat/websocket/websocket-client";
import type { ChatKeySettingsStore } from "../../../../settings/backend/api-key-settings";
import {
  type ChatProviderPreset,
  chatPresetOf,
} from "../../../../settings/backend/chat-provider-presets";
import {
  type createEndpointsSettings,
  type EndpointOverrides,
  effectiveChatApi,
} from "../../../../settings/backend/endpoints-settings";

export interface ChatReading {
  api: ChatApi;
  /** The effective chat address, "" when none is set. */
  url: string;
  model: string;
  key: string;
  preset: ChatProviderPreset | undefined;
  /** none: no address; agent: an agent preset's; other: any other server. */
  server: "none" | "agent" | "other";
}

/** What a write sets; a field left out keeps its stored value. */
interface ChatWrite {
  api?: ChatApi;
  url?: string;
  model?: string;
  key?: string;
}

export interface ChatConnectionDeps {
  endpointsSettings: Pick<ReturnType<typeof createEndpointsSettings>, "get" | "set" | "subscribe">;
  chatKeySettings: Pick<ChatKeySettingsStore, "get" | "setApiKey" | "subscribe">;
  getEndpointDefaults?: () => EndpointOverrides | undefined;
  getDefaultChatApi?: () => string | undefined;
}

export interface ChatConnection {
  read(): ChatReading;
  /** An address is set, the stored one or the bundled default. */
  isSet(): boolean;
  write(next: ChatWrite): void;
  subscribe(cb: () => void): () => void;
}

export function createChatConnection(deps: ChatConnectionDeps): ChatConnection {
  const { endpointsSettings, chatKeySettings } = deps;

  function read(): ChatReading {
    const stored = endpointsSettings.get();
    const defaults = deps.getEndpointDefaults?.();
    const api = effectiveChatApi(stored.chat_api, deps.getDefaultChatApi?.());
    const url = (stored.chat_base_url || defaults?.chat_base_url || "").trim();
    const preset = chatPresetOf(api, url);
    return {
      api,
      url,
      model: stored.chat_model || defaults?.chat_model || "",
      key: chatKeySettings.get().apiKey,
      preset,
      server: url === "" ? "none" : preset?.agent ? "agent" : "other",
    };
  }

  return {
    read,
    isSet: () => read().server !== "none",
    write({ api, url, model, key }) {
      endpointsSettings.set({
        ...(api === undefined ? {} : { chat_api: api }),
        ...(url === undefined ? {} : { chat_base_url: url }),
        ...(model === undefined ? {} : { chat_model: model }),
      });
      if (key !== undefined) chatKeySettings.setApiKey(key);
    },
    subscribe(cb) {
      const offEndpoints = endpointsSettings.subscribe(cb);
      const offKey = chatKeySettings.subscribe(cb);
      return () => {
        offEndpoints();
        offKey();
      };
    },
  };
}

/** The socket is ready on this connection's address. */
export const isSocketReady = (
  chat: ChatReading,
  state: WebSocketClientState | undefined,
): state is Extract<WebSocketClientState, { kind: "ready" }> =>
  isWebSocketApi(chat.api) && state?.kind === "ready" && state.base_url === chat.url;
