/** The History page: its view, and what the panel's open redraws. */

import { createElement } from "react";
import type { PersonaConfig } from "../../../../config/validators/persona/types";
import type { createChatHistoryStore } from "../../../../io/chat/conversation/chat-history-store";
import { resetConversation } from "../../../../io/chat/conversation/reset-conversation";
import type { createSessionDiagnosticsStore } from "../../../../io/chat/conversation/session-diagnostics";
import type { createSignalHistoryStore } from "../../../../io/chat/conversation/signal-history-store";
import type { Logger } from "../../../../logger";
import type { createAgentSettings } from "../../../../settings/backend/agent-settings";
import type { WebSocketClientPanelPort } from "../connection/websocket-client-port";
import type { DelegationFeed } from "../delegations/delegation-feed";
import { createPageRevision, type PageView, pageStack } from "../page-view";
import { editedCharacterName } from "./character-name";
import { HistoryPageView } from "./history-page-view";
import { createHistoryPorts } from "./history-ports";

export interface HistoryPage extends PageView {
  /** Re-reads every source and disarms a pending start-fresh confirm. */
  refresh(): void;
}

export function createHistoryPage(deps: {
  /** Unified conversation transcript. Feeds the list; "Start fresh" closes the running session in it. */
  transcript: Pick<
    ReturnType<typeof createChatHistoryStore>,
    "startNewSession" | "current" | "subscribe"
  >;
  /** Signal records shown beside the turns they ran in. */
  signalHistory?: Pick<ReturnType<typeof createSignalHistoryStore>, "current" | "subscribe">;
  sessionDiagnostics?: ReturnType<typeof createSessionDiagnosticsStore>;
  /** Tells the preset's other windows, and this window's greeting, that a new session opened. */
  announceSessionReset?: () => void;
  /** Clears this preset's folder access on Start fresh before the new session is announced. */
  clearLocalAccess?: () => Promise<void> | void;
  /** The WebSocket transport — "Start fresh" resets the conversation on it on WebSocket. */
  webSocketClient?: WebSocketClientPanelPort;
  /** Whether the WebSocket transport is the effective protocol. */
  isWebSocketMode: () => boolean;
  delegations: DelegationFeed;
  /** With the persona, names the character's lines. */
  agentSettings: Pick<ReturnType<typeof createAgentSettings>, "get">;
  getPersona?: () => PersonaConfig | undefined;
  log: Logger;
}): HistoryPage {
  const { transcript, sessionDiagnostics, webSocketClient } = deps;
  // The readout and start fresh need the diagnostics; the list alone renders without them.
  const session = sessionDiagnostics ? { sessionDiagnostics } : undefined;
  const ports = createHistoryPorts({
    ...deps,
    sessionDiagnostics: session?.sessionDiagnostics,
    // The lost line belongs to the delegated list, so it shows only with one.
    webSocketClient: deps.delegations.present ? webSocketClient : undefined,
  });

  const props = {
    ports,
    delegations: deps.delegations,
    characterName: () => editedCharacterName(deps.agentSettings.get(), deps.getPersona?.()),
    onReset:
      session &&
      (() => {
        void resetConversation({
          transcript,
          ...session,
          clearLocalAccess: deps.clearLocalAccess,
          announceSessionReset: deps.announceSessionReset,
          webSocket: deps.isWebSocketMode() ? webSocketClient : undefined,
          log: deps.log,
        });
      }),
  };
  const revision = createPageRevision();
  return {
    view: () =>
      pageStack((n) => createElement(HistoryPageView, { ...props, revision: n }), { revision }),
    refresh: revision.bump,
  };
}
