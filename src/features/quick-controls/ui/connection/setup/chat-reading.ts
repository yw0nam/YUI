/** The chat connection the stores hold, as the guided part reads it: which server it is and what names it. */

import { type ChatApi, isWebSocketApi } from "../../../../../contract";
import type { WebSocketClientState } from "../../../../../io/chat/websocket/websocket-client";
import type { ChatKeySettingsStore } from "../../../../../settings/backend/api-key-settings";
import {
  type ChatProviderPreset,
  chatPresetOf,
} from "../../../../../settings/backend/chat-provider-presets";
import {
  type createEndpointsSettings,
  type EndpointOverrides,
  effectiveChatApi,
} from "../../../../../settings/backend/endpoints-settings";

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

export function readChat(deps: {
  endpointsSettings: Pick<ReturnType<typeof createEndpointsSettings>, "get">;
  chatKeySettings: Pick<ChatKeySettingsStore, "get">;
  getEndpointDefaults?: () => EndpointOverrides | undefined;
  getDefaultChatApi?: () => string | undefined;
}): ChatReading {
  const stored = deps.endpointsSettings.get();
  const defaults = deps.getEndpointDefaults?.();
  const api = effectiveChatApi(stored.chat_api, deps.getDefaultChatApi?.());
  const url = (stored.chat_base_url || defaults?.chat_base_url || "").trim();
  const preset = chatPresetOf(api, url);
  return {
    api,
    url,
    model: stored.chat_model || defaults?.chat_model || "",
    key: deps.chatKeySettings.get().apiKey,
    preset,
    server: url === "" ? "none" : preset?.agent ? "agent" : "other",
  };
}

/** Whether the page shows the connected state: an address, or a socket ready on it. */
export function isConnected(
  chat: ChatReading,
  o: { webSocketState: WebSocketClientState | undefined; waitPending: boolean },
): boolean {
  if (chat.server === "none") return false;
  if (!isWebSocketApi(chat.api)) return true;
  return (
    !o.waitPending && o.webSocketState?.kind === "ready" && o.webSocketState.base_url === chat.url
  );
}

/** What entering the page runs from the guided part: a socket agent's wait (no request), or nothing. */
export function entryCheck(chat: ChatReading): "socket" | null {
  return chat.preset?.agent ? "socket" : null;
}

/** The option row 1 shows: the user's pick, else a socket agent's connection that is not open yet. */
export const shownPick = (pick: string, chat: ChatReading, connected: boolean): string =>
  pick || (!connected && chat.server === "agent" ? (chat.preset?.id ?? "") : "");
