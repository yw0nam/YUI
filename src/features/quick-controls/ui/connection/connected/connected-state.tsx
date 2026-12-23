/**
 * The connected state: the done line right after a connect, the row naming the connection with
 * Change, and its live status line.
 */

import { isWebSocketApi } from "../../../../../contract";
import { releaseGap } from "../../../../../io/chat/websocket/release-gap";
import type { WebSocketClientState } from "../../../../../io/chat/websocket/websocket-client";
import { Button } from "../../../../../ui/controls/button/button";
import { Row } from "../../../../../ui/controls/row/row";
import { t } from "../../../../../ui/i18n";
import { DONE_GLYPH } from "../../glyphs";
import { hostOf } from "../../sections/server-line/host";
import { StatusLine, webSocketStatusView } from "../../sections/status-line/status-line";
import type { ChatReading } from "../setup/chat-reading";
import { ReleaseRow } from "./release-row";
import "../../../../../ui/controls/check-line/check-line.css";
import "./connected.css";

export function ConnectedState({
  chat,
  done,
  webSocketState,
  reconnectWebSocket,
  onChange,
}: {
  chat: ChatReading;
  /** The done line's text key, right after a connect; null hides it. */
  done: string | null;
  webSocketState: WebSocketClientState | undefined;
  reconnectWebSocket: () => void;
  /** Change asks for the choice row above the connection. */
  onChange: () => void;
}) {
  const webSocket = isWebSocketApi(chat.api);
  const host = hostOf(chat.url);
  const sub =
    webSocket || chat.model === "" ? host : t("start.agent_filled", { model: chat.model, host });
  // On WebSocket the socket's state; elsewhere no line here.
  const status =
    webSocket && webSocketState !== undefined ? webSocketStatusView(webSocketState) : null;
  // The release row shows while the socket is ready on this address with a backend release that differs.
  const backend =
    webSocket && webSocketState?.kind === "ready" && webSocketState.base_url === chat.url
      ? webSocketState.backend_version
      : undefined;
  const gap = backend === undefined ? null : releaseGap(__APP_VERSION__, backend);
  return (
    <div className="yui-connected__stack">
      {done ? (
        <p className="yui-connected__done yui-check__fade" role="status">
          {DONE_GLYPH}
          <span>
            {done === "release.done"
              ? t(done, { name: chat.preset?.name ?? host, mine: __APP_VERSION__ })
              : t(done)}
          </span>
        </p>
      ) : null}
      <div className="yui-group yui-connected__group">
        <Row label={chat.preset?.name ?? host} sub={sub}>
          <Button variant="soft" size="sm" onClick={onChange}>
            {t("start.agent_change")}
          </Button>
        </Row>
        {/* Right after a connect the done line says it; the release done line sits beside the status. */}
        {status && (!done || done === "release.done") ? (
          <StatusLine view={status} onAction={reconnectWebSocket} />
        ) : null}
        {gap !== null && backend !== undefined ? (
          <ReleaseRow key={`${chat.url}|${backend}`} chat={chat} theirs={backend} gap={gap} />
        ) : null}
      </div>
    </div>
  );
}
