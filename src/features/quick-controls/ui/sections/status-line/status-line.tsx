/**
 * One status line under a service's rows: the dot, the state text, and the action button. It shows
 * the WebSocket client's state, the model-list read's view, or a server line's view; null hides it.
 */

import { clsx } from "clsx";
import type { WebSocketClientState } from "../../../../../io/chat/websocket/websocket-client";
import { Button } from "../../../../../ui/controls/button/button";
import { t } from "../../../../../ui/i18n";
import type { StatusView } from "./status-view";
import { webSocketStateText } from "./websocket-state-text";
import "./chat-status.css";

const WEBSOCKET_DOT: Record<WebSocketClientState["kind"], readonly string[]> = {
  ready: ["is-ready"],
  connecting: ["is-waiting"],
  reconnecting: ["is-waiting"],
  failed: ["is-failed"],
  disconnected: [],
};

/** Where the WebSocket client stands, and the button that opens it without waiting. */
export function webSocketStatusView(state: WebSocketClientState): StatusView {
  const action =
    state.kind === "reconnecting"
      ? t("svc.chat_status_connect_now")
      : state.kind === "failed"
        ? t("svc.chat_status_reconnect")
        : undefined;
  return { text: webSocketStateText(state), dot: WEBSOCKET_DOT[state.kind], action };
}

export function StatusLine({ view, onAction }: { view: StatusView | null; onAction: () => void }) {
  return (
    <p className={clsx("yui-chat-status", view?.dot)} hidden={view === null}>
      <span className="yui-chat-status__dot" aria-hidden="true" />
      {/* The live region: React leaves identical text untouched, so screen readers keep quiet. */}
      <span className="yui-chat-status__text" role="status" aria-live="polite" aria-atomic="true">
        {view?.text ?? ""}
      </span>
      <Button
        variant="link"
        className="yui-chat-status__action"
        hidden={view?.action === undefined}
        onClick={onAction}
      >
        {view?.action}
      </Button>
    </p>
  );
}
