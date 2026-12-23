/** What the conversations group reads, each told to redraw only while the panel is open. */

import type { ChatHistoryItem } from "../../../../io/chat/conversation/chat-history-store";
import type { SessionDiagnostics } from "../../../../io/chat/conversation/session-diagnostics";
import type { SignalRecord } from "../../../../io/chat/conversation/signal-history-store";
import type { WebSocketClientPanelPort } from "../connection/websocket-client-port";

export interface Readable<T> {
  current(): T;
  subscribe(cb: () => void): () => void;
}

export interface HistoryPorts {
  transcript: Readable<Readonly<ChatHistoryItem[]>>;
  signals: Readable<Readonly<SignalRecord[]>>;
  /** Absent where the context readout is not rendered. */
  diagnostics?: Readable<Readonly<SessionDiagnostics>>;
  /** Whether the WebSocket client is down while WebSocket chat is effective. */
  lost: Readable<boolean>;
}

const NO_SIGNALS: Readonly<SignalRecord[]> = [];
const never = (): (() => void) => () => {};

export function createHistoryPorts(deps: {
  transcript: Readable<Readonly<ChatHistoryItem[]>>;
  signalHistory?: Readable<Readonly<SignalRecord[]>>;
  sessionDiagnostics?: Readable<Readonly<SessionDiagnostics>>;
  webSocketClient?: Pick<WebSocketClientPanelPort, "getState" | "onState">;
  isWebSocketMode: () => boolean;
}): HistoryPorts {
  const { webSocketClient, isWebSocketMode } = deps;
  const readable = <T>(source: Readable<T>): Readable<T> => ({
    current: () => source.current(),
    subscribe: (cb) => source.subscribe(cb),
  });

  return {
    transcript: readable(deps.transcript),
    signals: deps.signalHistory
      ? readable(deps.signalHistory)
      : { current: () => NO_SIGNALS, subscribe: never },
    diagnostics: deps.sessionDiagnostics && readable(deps.sessionDiagnostics),
    lost: webSocketClient
      ? {
          current: () => isWebSocketMode() && webSocketClient.getState().kind !== "ready",
          subscribe: (cb) => webSocketClient.onState(cb),
        }
      : { current: () => false, subscribe: never },
  };
}
