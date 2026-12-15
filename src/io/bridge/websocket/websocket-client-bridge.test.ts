// @vitest-environment jsdom
/**
 * websocket-client-bridge.test.ts — the WebSocket client lives in the pet window, so the settings window
 * reads its state and asks for a reset over the cross-window bridge.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSocketClientState } from "../../chat/websocket/websocket-client";
import type { BridgeTransport } from "../core/bridge-core";
import { createSettingsBridge } from "../settings-bridge";
import { createMirroredWebSocketClient, publishWebSocketClient } from "./websocket-client-bridge";

/** In-memory pub/sub shared by two bridges — one per window. */
function createFakeTransport(): BridgeTransport {
  const listeners = new Map<string, Set<(p: unknown) => void>>();
  return {
    emit(name, payload) {
      for (const cb of [...(listeners.get(name) ?? [])]) cb(payload);
    },
    listen(name, cb) {
      let set = listeners.get(name);
      if (!set) {
        set = new Set();
        listeners.set(name, set);
      }
      set.add(cb);
      return () => set?.delete(cb);
    },
  };
}

function fakeSocket(initial: WebSocketClientState = { kind: "disconnected" }) {
  let state = initial;
  const subs = new Set<(s: WebSocketClientState) => void>();
  return {
    sendReset: vi.fn(() => true),
    reconnectNow: vi.fn(),
    getState: () => state,
    onState(cb: (s: WebSocketClientState) => void) {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    set(next: WebSocketClientState): void {
      state = next;
      for (const cb of subs) cb(next);
    },
    listenerCount: () => subs.size,
  };
}

let transport: BridgeTransport;
let petBridge: ReturnType<typeof createSettingsBridge>;
let settingsBridge: ReturnType<typeof createSettingsBridge>;
let socket: ReturnType<typeof fakeSocket>;
let stopTurn: ReturnType<typeof vi.fn<() => void>>;

function publish(): () => void {
  return publishWebSocketClient({ socket, stopTurn, bridge: petBridge });
}

beforeEach(() => {
  transport = createFakeTransport();
  petBridge = createSettingsBridge(transport, { windowKind: "pet" });
  settingsBridge = createSettingsBridge(transport, { windowKind: "settings" });
  socket = fakeSocket();
  stopTurn = vi.fn<() => void>();
});

describe("WebSocket client across windows", () => {
  it("carries every state change from the pet window to the mirror", () => {
    publish();
    const mirror = createMirroredWebSocketClient({ bridge: settingsBridge });

    socket.set({ kind: "ready", chat_id: "yui-3f9a2c1d", base_url: "http://127.0.0.1:8646" });

    expect(mirror.getState()).toEqual({
      kind: "ready",
      chat_id: "yui-3f9a2c1d",
      base_url: "http://127.0.0.1:8646",
    });
  });

  it("notifies the mirror's own subscribers", () => {
    publish();
    const mirror = createMirroredWebSocketClient({ bridge: settingsBridge });
    const seen: WebSocketClientState[] = [];
    mirror.onState((s) => seen.push(s));

    socket.set({ kind: "reconnecting", delay_ms: 2_000 });

    expect(seen).toEqual([{ kind: "reconnecting", delay_ms: 2_000 }]);
  });

  it("answers a mirror opened after the socket settled", () => {
    socket = fakeSocket({
      kind: "ready",
      chat_id: "yui-0a1b2c3d",
      base_url: "http://127.0.0.1:8646",
    });
    publish();

    const mirror = createMirroredWebSocketClient({ bridge: settingsBridge });

    expect(mirror.getState()).toEqual({
      kind: "ready",
      chat_id: "yui-0a1b2c3d",
      base_url: "http://127.0.0.1:8646",
    });
  });

  it("starts disconnected while no pet window answers", () => {
    const mirror = createMirroredWebSocketClient({ bridge: settingsBridge });
    expect(mirror.getState()).toEqual({ kind: "disconnected" });
  });

  it("sends the mirror's reset request to the real socket", () => {
    publish();
    const mirror = createMirroredWebSocketClient({ bridge: settingsBridge });

    expect(mirror.sendReset()).toBe(true);
    expect(socket.sendReset).toHaveBeenCalledTimes(1);
  });

  it("stops the running turn before the mirror's reset reaches the socket", () => {
    const calls: string[] = [];
    stopTurn.mockImplementation(() => calls.push("stopTurn"));
    socket.sendReset.mockImplementation(() => {
      calls.push("sendReset");
      return true;
    });
    publish();
    const mirror = createMirroredWebSocketClient({ bridge: settingsBridge });

    mirror.sendReset();

    expect(calls).toEqual(["stopTurn", "sendReset"]);
  });

  it("does not reset the socket from its own window's publish", () => {
    publish();
    petBridge.emitWebSocketReset();

    expect(socket.sendReset).not.toHaveBeenCalled();
  });

  it("sends the mirror's reconnect request to the real socket", () => {
    publish();
    const mirror = createMirroredWebSocketClient({ bridge: settingsBridge });

    mirror.reconnectNow();

    expect(socket.reconnectNow).toHaveBeenCalledTimes(1);
  });

  it("does not reconnect the socket from its own window's publish", () => {
    publish();
    petBridge.emitWebSocketReconnect();

    expect(socket.reconnectNow).not.toHaveBeenCalled();
  });

  it("asks again on refresh, for a window that opened before the socket did", () => {
    const mirror = createMirroredWebSocketClient({ bridge: settingsBridge });
    expect(mirror.getState()).toEqual({ kind: "disconnected" });

    socket = fakeSocket({
      kind: "ready",
      chat_id: "yui-0a1b2c3d",
      base_url: "http://127.0.0.1:8646",
    });
    publish();
    mirror.refresh();

    expect(mirror.getState()).toEqual({
      kind: "ready",
      chat_id: "yui-0a1b2c3d",
      base_url: "http://127.0.0.1:8646",
    });
  });

  it("stops publishing after the pet side is disposed", () => {
    publish()();
    const mirror = createMirroredWebSocketClient({ bridge: settingsBridge });

    socket.set({ kind: "ready", chat_id: "yui-3f9a2c1d", base_url: "http://127.0.0.1:8646" });

    expect(mirror.getState()).toEqual({ kind: "disconnected" });
    expect(socket.listenerCount()).toBe(0);
  });

  it("stops the reset path after the pet side is disposed", () => {
    publish()();
    const mirror = createMirroredWebSocketClient({ bridge: settingsBridge });

    mirror.sendReset();

    expect(socket.sendReset).not.toHaveBeenCalled();
  });

  it("stops the reconnect path after the pet side is disposed", () => {
    publish()();
    const mirror = createMirroredWebSocketClient({ bridge: settingsBridge });

    mirror.reconnectNow();

    expect(socket.reconnectNow).not.toHaveBeenCalled();
  });

  it("stops updating after the mirror is disposed", () => {
    publish();
    const mirror = createMirroredWebSocketClient({ bridge: settingsBridge });
    mirror.dispose();

    socket.set({ kind: "ready", chat_id: "yui-3f9a2c1d", base_url: "http://127.0.0.1:8646" });

    expect(mirror.getState()).toEqual({ kind: "disconnected" });
  });

  it("isolates WebSocket owners and their mirrors by preset", () => {
    const t = createFakeTransport();
    history.replaceState(null, "", "/?preset=a");
    const a = createSettingsBridge(t, { windowKind: "pet" });
    const sa = fakeSocket({ kind: "disconnected" });
    const offA = publishWebSocketClient({ socket: sa, stopTurn: () => {}, bridge: a });
    const askA = vi.spyOn(sa, "getState");
    history.replaceState(null, "", "/?preset=b");
    const b = createSettingsBridge(t, { windowKind: "pet" });
    const sb = fakeSocket({ kind: "connecting" });
    const offB = publishWebSocketClient({ socket: sb, stopTurn: () => {}, bridge: b });
    const mirrorB = createMirroredWebSocketClient({
      bridge: createSettingsBridge(t, { windowKind: "settings" }),
    });
    sa.set({ kind: "disconnected" });
    expect(mirrorB.getState()).toEqual({ kind: "connecting" });
    expect(askA).not.toHaveBeenCalled();
    history.replaceState(null, "", "/?preset=a");
    const mirrorA = createMirroredWebSocketClient({
      bridge: createSettingsBridge(t, { windowKind: "settings" }),
    });
    expect(askA).toHaveBeenCalledTimes(1);
    expect(mirrorA.getState()).toEqual({ kind: "disconnected" });
    offA();
    offB();
    a.dispose();
    b.dispose();
    mirrorA.dispose();
    mirrorB.dispose();
    history.replaceState(null, "", "/");
  });
});
