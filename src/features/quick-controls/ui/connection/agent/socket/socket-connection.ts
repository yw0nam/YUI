/** What Connect does to the chat stores for a socket agent: the change it will make, and the write. */

import { isChatApi, isWebSocketApi } from "../../../../../../contract";
import type { AgentDeps } from "../agent-deps";

/** What a write changes: nothing, the key on the address in use, or the address. */
export type SocketChange = "none" | "key" | "address";

/** What writing WebSocket on `url` with `key` would change. */
export function socketChange(
  deps: Pick<AgentDeps, "endpointsSettings" | "chatKeySettings">,
  url: string,
  urlInUse: string,
  key: string,
): SocketChange {
  const stored = deps.endpointsSettings.get();
  const storedApi = isChatApi(stored.chat_api) ? stored.chat_api : undefined;
  if (
    isWebSocketApi(storedApi) &&
    stored.chat_base_url === url &&
    deps.chatKeySettings.get().apiKey === key
  ) {
    return "none";
  }
  return urlInUse === url ? "key" : "address";
}

export function writeSocketConnection(
  deps: Pick<AgentDeps, "endpointsSettings" | "chatKeySettings">,
  url: string,
  key: string,
): void {
  deps.endpointsSettings.set({ chat_api: "websocket", chat_base_url: url });
  deps.chatKeySettings.setApiKey(key);
}
