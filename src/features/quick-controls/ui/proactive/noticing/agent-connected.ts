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
  deps: ChatConnectionDeps & { webSocketClient?: WebSocketClientPanelPort },
): AgentConnected {
  const connection = createChatConnection(deps);
  const { webSocketClient } = deps;
  return {
    get() {
      const { api, server } = connection.read();
      if (server === "none") return false;
      // No port, or a server asked per request: nothing is known to be down.
      if (!isWebSocketApi(api) || !webSocketClient) return true;
      return !DOWN.includes(webSocketClient.getState().kind);
    },
    subscribe(cb) {
      const offs = [connection.subscribe(cb), webSocketClient?.onState(cb)];
      return () => {
        for (const off of offs) off?.();
      };
    },
  };
}
