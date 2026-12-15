/** Where the WebSocket client stands, in words, for the status line. */
import type { WebSocketClientState } from "../../../../../io/chat/websocket/websocket-client";
import { t } from "../../../../../ui/i18n";

/** Where the WebSocket client stands, in words: the status line's text. */
export function webSocketStateText(state: WebSocketClientState): string {
  switch (state.kind) {
    case "ready":
      return t("svc.chat_status_connected", { id: state.chat_id });
    case "connecting":
      return t("svc.chat_status_connecting");
    case "reconnecting":
      return t("svc.chat_status_reconnecting", { seconds: Math.ceil(state.delay_ms / 1000) });
    case "failed":
      return t("svc.chat_status_refused");
    case "disconnected":
      return t("svc.chat_status_offline");
  }
}
