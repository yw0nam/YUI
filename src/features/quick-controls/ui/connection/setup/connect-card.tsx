/** The connect card: who to connect with, and the picked choice's own path under it. */

import type { WebSocketClientState } from "../../../../../io/chat/websocket/websocket-client";
import { AGENT_PRESETS } from "../../../../../settings/backend/chat-provider-presets";
import { t } from "../../../../../ui/i18n";
import { TabGroup } from "../../tabs/tab-group";
import { SocketPath } from "../agent/socket/socket-path";
import type { SocketWait } from "../agent/socket/socket-wait";
import type { ChatReading } from "../chat-connection";
import { NoAgentPath } from "../quick-start/no-agent-path";
import type { ServerConnectDeps } from "../quick-start/use-server-connect";
import { ChoiceRow, NO_AGENT } from "./choice-row";

interface ConnectCardProps {
  pick: string;
  onPick(id: string): void;
  chat: ChatReading;
  wait: SocketWait | null;
  webSocketState: WebSocketClientState | undefined;
  server: ServerConnectDeps;
}

export function ConnectCard({
  pick,
  onPick,
  chat,
  wait,
  webSocketState,
  server,
}: ConnectCardProps) {
  const agent = AGENT_PRESETS.find((p) => p.id === pick);
  return (
    <TabGroup scope="character" title={t("start.which_agent")} help={t("start.agent_help")}>
      <div className="yui-group">
        <ChoiceRow value={pick} onPick={onPick} />
        {agent ? (
          <SocketPath
            key={agent.id}
            agent={agent}
            connection={server.connection}
            chat={chat}
            wait={wait}
            webSocketState={webSocketState}
          />
        ) : null}
        {pick === NO_AGENT ? <NoAgentPath {...server} /> : null}
      </div>
    </TabGroup>
  );
}
