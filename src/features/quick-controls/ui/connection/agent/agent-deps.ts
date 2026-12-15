/** What the agent paths read and write: the chat connection's stores, the fetch the probe uses, and the WebSocket port the wait follows. */

import type { ChatKeySettingsStore } from "../../../../../settings/backend/api-key-settings";
import type { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import type { WebSocketClientPanelPort } from "../websocket-client-port";

export interface AgentDeps {
  endpointsSettings: Pick<ReturnType<typeof createEndpointsSettings>, "get" | "set">;
  chatKeySettings: Pick<ChatKeySettingsStore, "get" | "setApiKey">;
  getFetch: () => Promise<typeof globalThis.fetch | undefined>;
  /** Absent where the character's window is not open. */
  webSocketClient?: WebSocketClientPanelPort;
}
