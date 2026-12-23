/** agent-connected.test.ts — whether her agent can write her lines on each chat transport. */

import { describe, expect, it } from "vitest";
import type { WebSocketClientState } from "../../../../../io/chat/websocket/websocket-client";
import { createChatKeySettings } from "../../../../../settings/backend/api-key-settings";
import { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import { createAgentConnected } from "./agent-connected";

function fakePort(initial: WebSocketClientState) {
  let state = initial;
  const listeners = new Set<(state: WebSocketClientState) => void>();
  return {
    getState: () => state,
    onState(cb: (next: WebSocketClientState) => void) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    emit(next: WebSocketClientState) {
      state = next;
      for (const cb of listeners) cb(next);
    },
  };
}

describe("createAgentConnected", () => {
  it("reads a configured Chat Completions backend and the degraded state, and the WebSocket state", () => {
    const endpointsSettings = createEndpointsSettings();
    const chatKeySettings = createChatKeySettings();
    endpointsSettings.set({
      chat_api: "chat_completions",
      chat_base_url: "http://127.0.0.1:1234/v1",
    });
    let degraded = true;
    const chat = createAgentConnected({
      endpointsSettings,
      chatKeySettings,
      isDegraded: () => degraded,
    } as never);
    expect(chat.get()).toBe(false);
    degraded = false;
    expect(chat.get()).toBe(true);

    endpointsSettings.set({ chat_api: "chat_completions", chat_base_url: "" });
    expect(chat.get()).toBe(false);

    const wsEndpoints = createEndpointsSettings();
    wsEndpoints.set({ chat_api: "websocket", chat_base_url: "http://127.0.0.1:8642" });
    const port = fakePort({ kind: "disconnected" });
    const ws = createAgentConnected({
      endpointsSettings: wsEndpoints,
      chatKeySettings,
      webSocketClient: port,
    } as never);
    expect(ws.get()).toBe(false);
    port.emit({ kind: "ready", chat_id: "c", base_url: "http://127.0.0.1:8642" });
    expect(ws.get()).toBe(true);
    port.emit({ kind: "failed", code: 4401 });
    expect(ws.get()).toBe(false);
  });
});
