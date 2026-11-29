/** The chat connection the stores hold, as the guided part reads it: which server it is and what names it. */

import type { PushSocketState } from "../../../../io/chat/push/push-socket";
import type { ChatKeySettingsStore } from "../../../../settings/backend/api-key-settings";
import {
  type ChatTransport,
  type createEndpointsSettings,
  type EndpointOverrides,
  effectiveChatApi,
} from "../../../../settings/backend/endpoints-settings";
import { type ChatProviderPreset, chatPresetOf, GEMINI_PRESET } from "../../constants";

export interface ChatReading {
  api: ChatTransport;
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

/** Whether the page shows the connected state: an address, with the free key's stored key, or a socket ready on it. */
export function isConnected(
  chat: ChatReading,
  o: { freeKeyStored: boolean; pushState: PushSocketState | undefined },
): boolean {
  if (chat.server === "none") return false;
  if (chat.server === "free") return o.freeKeyStored;
  if (chat.api !== "push") return true;
  return o.pushState?.kind === "ready" && o.pushState.base_url === chat.url;
}

/** The one check entering the page runs from the guided part: the free key's stored key, a token agent's probe, or none. */
export function entryCheck(chat: ChatReading): "free" | "token" | null {
  if (chat.server === "free") return "free";
  return chat.preset?.agent?.setup === "token" ? "token" : null;
}
