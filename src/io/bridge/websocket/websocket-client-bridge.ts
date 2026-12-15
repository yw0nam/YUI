/**
 * websocket-client-bridge — the WebSocket client seen from a window that does not own it.
 *
 * One socket lives in each pet window; its companions mirror it through preset-scoped channels.
 */

import { createLogger } from "../../../logger";
import type { WebSocketClientState } from "../../chat/websocket/websocket-client";
import { channelMirror } from "../core/channel-table";
import { channels, type SettingsBridge } from "../settings-bridge";

const log = createLogger("websocket-client-bridge");

type WebSocketBridge = Pick<
  SettingsBridge,
  | "emitWebSocketState"
  | "onWebSocketState"
  | "emitWebSocketStateAsk"
  | "onWebSocketStateAsk"
  | "emitWebSocketReset"
  | "onWebSocketReset"
  | "emitWebSocketReconnect"
  | "onWebSocketReconnect"
>;

/** The socket as another window sees it — the shape the settings panel's port needs. */
export interface WebSocketClientMirror {
  getState(): WebSocketClientState;
  onState(cb: (state: WebSocketClientState) => void): () => void;
  sendReset(): boolean;
  /** Ask the owner to drop the backoff wait and open now. */
  reconnectNow(): void;
  /** Ask the owner again — for a window that opened before the socket had anything to say. */
  refresh(): void;
  dispose(): void;
}

/**
 * Owner side: publishes every state change, answers a newly opened window's ask with the state as
 * it stands, and performs the reset another window requested. Returns its teardown.
 */
export function publishWebSocketClient(deps: {
  socket: {
    getState(): WebSocketClientState;
    onState(cb: (state: WebSocketClientState) => void): () => void;
    sendReset(): boolean;
    reconnectNow(): void;
  };
  /** Ends the running turn, the way the pet window's own reset does. */
  stopTurn: () => void;
  bridge: WebSocketBridge;
}): () => void {
  const stopState = channelMirror(channels, "WebSocketState", deps.bridge).publish({
    get: () => deps.socket.getState(),
    subscribe: (cb) => deps.socket.onState(cb),
  });
  const unsubscribes = [
    deps.bridge.onWebSocketReset(() => {
      log.info("reset_requested");
      // A turn still running stops with the conversation, before the reset frame goes out.
      deps.stopTurn();
      deps.socket.sendReset();
    }),
    deps.bridge.onWebSocketReconnect(() => {
      log.info("reconnect_requested");
      deps.socket.reconnectNow();
    }),
  ];
  return () => {
    stopState();
    for (const off of unsubscribes) off();
  };
}

/**
 * Reader side: mirrors the owner's state and forwards a reset request. It starts disconnected and
 * asks at once, so a window opened long after the socket settled still shows where it stands.
 */
export function createMirroredWebSocketClient(deps: {
  bridge: WebSocketBridge;
}): WebSocketClientMirror {
  const mirror = channelMirror(channels, "WebSocketState", deps.bridge).create();

  return {
    getState: mirror.get,
    onState: mirror.subscribe,
    refresh: mirror.refresh,
    dispose: mirror.dispose,

    // The owner window performs it; a request that reaches no owner changes nothing.
    sendReset(): boolean {
      deps.bridge.emitWebSocketReset();
      return true;
    },

    reconnectNow(): void {
      deps.bridge.emitWebSocketReconnect();
    },
  };
}
