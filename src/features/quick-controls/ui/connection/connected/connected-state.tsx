/** The connection in use: one row naming it with its live state and Change, over the release row and, right after a connect, what is next. */

import { isWebSocketApi } from "../../../../../contract";
import { releaseGap } from "../../../../../io/chat/websocket/release-gap";
import type { WebSocketClientState } from "../../../../../io/chat/websocket/websocket-client";
import { Button } from "../../../../../ui/controls/button/button";
import { Row } from "../../../../../ui/controls/row/row";
import { Icon } from "../../../../../ui/glyph/icon/icon";
import { t } from "../../../../../ui/i18n";
import { DONE_GLYPH } from "../../glyphs";
import { hostOf } from "../../sections/server-line/host";
import { StatusLine, webSocketStatusView } from "../../sections/status-line/status-line";
import type { StatusView } from "../../sections/status-line/status-view";
import { TabGroup } from "../../tabs/tab-group";
import { type ModelStatusPhase, serverStatusView } from "../chat/model-status";
import { type ChatReading, isSocketReady } from "../chat-connection";
import { NextRow, type NextRowProps } from "./next-row";
import { ReleaseRow } from "./release-row";
import "../../../../../ui/controls/check-line/check-line.css";
import "./connected.css";

interface ConnectedStateProps extends NextRowProps {
  chat: ChatReading;
  /** The done line's text key, right after a connect; null hides it. */
  done: string | null;
  /** Undefined where the character's window is not open. */
  webSocketState: WebSocketClientState | undefined;
  /** The chat server's last answer to its model list. */
  serverRead: ModelStatusPhase | null;
  onReconnect(): void;
  /** The connect card shows above the connection. */
  choosing: boolean;
  /** Shows or closes the connect card above the connection. */
  onChange(): void;
}

function statusOf(
  { chat, webSocketState, serverRead }: ConnectedStateProps,
  name: string,
): StatusView {
  const host = hostOf(chat.url) || chat.url;
  if (!isWebSocketApi(chat.api)) return serverStatusView(serverRead, { host, model: chat.model });
  if (!webSocketState) return { text: t("start.agent_opens_later", { name }), dot: [] };
  // A socket ready on another address is still moving to this one.
  if (webSocketState.kind === "ready" && !isSocketReady(chat, webSocketState)) {
    return webSocketStatusView({ kind: "connecting" });
  }
  return webSocketStatusView(webSocketState);
}

export function ConnectedState(props: ConnectedStateProps) {
  const { chat, done, webSocketState } = props;
  const agent = chat.server === "agent";
  const name = chat.preset?.name ?? t("start.own_server");
  // The release row shows while the socket is ready on this address with a backend release that differs.
  const backend = isSocketReady(chat, webSocketState) ? webSocketState.backend_version : undefined;
  const gap = backend === undefined ? null : releaseGap(__APP_VERSION__, backend);
  return (
    <TabGroup
      scope="character"
      title={t(agent ? "start.connected_agent" : "start.connected_server")}
    >
      {done ? (
        <p className="yui-connected__done yui-check__fade" role="status">
          {DONE_GLYPH}
          <span>
            {done === "release.done" ? t(done, { name, mine: __APP_VERSION__ }) : t(done)}
          </span>
        </p>
      ) : null}
      <div className="yui-group yui-connected__group">
        <Row
          className="yui-connected__row"
          label={
            <>
              <Icon name={agent ? "agent" : "conn"} size={34} />
              {name}
            </>
          }
          detail={<StatusLine view={statusOf(props, name)} onAction={props.onReconnect} />}
        >
          <Button size="sm" onClick={props.onChange}>
            {t(props.choosing ? "start.keep_current" : "start.agent_change")}
          </Button>
        </Row>
        {gap !== null && backend !== undefined ? (
          <ReleaseRow key={`${chat.url}|${backend}`} chat={chat} theirs={backend} gap={gap} />
        ) : null}
        {done === "start.done" ? (
          <NextRow openVoice={props.openVoice} onTalk={props.onTalk} />
        ) : null}
      </div>
    </TabGroup>
  );
}
