/** Whether the character's agent can write her lines now: an address is set, and a WebSocket agent's socket is not down. */

import { isWebSocketApi } from "../../../../../contract";
import { type ChatConnectionDeps, createChatConnection } from "../../connection/chat-connection";
import type { WebSocketClientPanelPort } from "../../connection/websocket-client-port";

export interface AgentConnected {
  get(): boolean;
  subscribe(cb: () => void): () => void;
}

const DOWN = ["disconnected", "reconnecting", "failed"];

export function createAgentConnected(
  deps: ChatConnectionDeps & {
    webSocketClient?: WebSocketClientPanelPort;
    /** The dispatcher is degraded and drops non-user turns now. */
    isDegraded?: () => boolean;
  },
): AgentConnected {
  const connection = createChatConnection(deps);
  const { webSocketClient } = deps;
  return {
    get() {
      const { api, server } = connection.read();
      if (server === "none") return false;
      if (isWebSocketApi(api))
        return !webSocketClient || !DOWN.includes(webSocketClient.getState().kind);
      return !deps.isDegraded?.();
    },
    subscribe(cb) {
      const offs = [connection.subscribe(cb), webSocketClient?.onState(cb)];
      return () => {
        for (const off of offs) off?.();
      };
    },
  };
}
