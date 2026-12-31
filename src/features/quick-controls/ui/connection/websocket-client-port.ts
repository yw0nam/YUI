/** The port the settings panel reads the WebSocket transport through. */
import type { WebSocketClientState } from "../../../../io/chat/websocket/websocket-client";

/** The WebSocket transport as the settings panel uses it: a state to show and a conversation to reset. */
export interface WebSocketClientPanelPort {
  getState(): WebSocketClientState;
  onState(cb: (state: WebSocketClientState) => void): () => void;
  sendReset(): boolean;
  /** Drop the backoff wait and open now — what the status line's button asks for. */
  reconnectNow(): void;
}
