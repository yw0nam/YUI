/** The chat connection the stores hold, as the guided part reads it: which server it is and what names it. */

import type { ChatApi } from "../../../../../contract";
import type { PushSocketState } from "../../../../../io/chat/push/push-socket";
import type { ChatKeySettingsStore } from "../../../../../settings/backend/api-key-settings";
import {
  type ChatProviderPreset,
  chatPresetOf,
  GEMINI_PRESET,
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
  /** none: no address; free: the free key's; agent: an agent preset's; other: any other server. */
  server: "none" | "free" | "agent" | "other";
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
    server:
      url === "" ? "none" : url === GEMINI_PRESET.url ? "free" : preset?.agent ? "agent" : "other",
  };
}

/** The key field the guided part holds is the server's in use: no server yet, or the free key's. */
export const holdsKey = (chat: ChatReading): boolean =>
  chat.server === "none" || chat.server === "free";

/** The free key is connected: its address, with a key stored. */
export const freeKeyConnected = (chat: ChatReading): boolean =>
  chat.server === "free" && chat.key !== "";

/** Whether the page shows the connected state: an address, with the free key's stored key, or a socket ready on it. */
export function isConnected(
  chat: ChatReading,
  o: { pushState: PushSocketState | undefined; waitPending: boolean },
): boolean {
  if (chat.server === "none") return false;
  if (chat.server === "free") return freeKeyConnected(chat);
  if (chat.api !== "push") return true;
  return !o.waitPending && o.pushState?.kind === "ready" && o.pushState.base_url === chat.url;
}

/** What entering the page runs from the guided part: the free key's stored-key check, a socket agent's wait (no request), or nothing. */
export function entryCheck(chat: ChatReading): "free" | "socket" | null {
  if (chat.server === "free") return "free";
  return chat.preset?.agent ? "socket" : null;
}

/** The option row 1 shows: the user's pick, else a socket agent's connection that is not open yet. */
export const shownPick = (pick: string, chat: ChatReading, connected: boolean): string =>
  pick || (!connected && chat.server === "agent" ? (chat.preset?.id ?? "") : "");
