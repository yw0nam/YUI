// @vitest-environment jsdom
/** The Session section through the History page: when the readout and the lost line redraw, and what disposal releases. */

import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChatHistoryStore } from "../../../../../io/chat/conversation/chat-history-store";
import { createSessionDiagnosticsStore } from "../../../../../io/chat/conversation/session-diagnostics";
import type { WebSocketClientState } from "../../../../../io/chat/websocket/websocket-client";
import type { DelegationItem } from "../../../../../io/chat/websocket/websocket-frames";
import type { Logger } from "../../../../../logger";
import { createAgentSettings } from "../../../../../settings/backend/agent-settings";
import { setLocale } from "../../../../../ui/i18n";
import type { WebSocketClientPanelPort } from "../../connection/websocket-client-port";
import { createDelegationFeed } from "../../delegations/delegation-feed";
import { countSubscriptions, inMemoryAgentStorage, renderPage } from "../../test-helpers";
import { createHistoryPage } from "../history-page";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RUNNING: DelegationItem = { id: "d-1", title: "work d-1", started_at: 0, state: "running" };

const pages: { unmount(): void }[] = [];

function build({ webSocketMode = true }: { webSocketMode?: boolean } = {}) {
  const sessionDiagnostics = createSessionDiagnosticsStore();
  const sessionCounts = countSubscriptions(sessionDiagnostics);

  let webSocketState: WebSocketClientState = {
    kind: "ready",
    chat_id: "chat-1",
    base_url: "http://127.0.0.1:8646",
  };
  const webSocketListeners = new Set<(state: WebSocketClientState) => void>();
  const webSocketClient = {
    getState: () => webSocketState,
    onState(cb: (state: WebSocketClientState) => void) {
      webSocketListeners.add(cb);
      return () => {
        webSocketListeners.delete(cb);
      };
    },
    sendReset: () => true,
    reconnectNow: () => {},
  } satisfies WebSocketClientPanelPort;

  const page = renderPage(
    createHistoryPage({
      transcript: createChatHistoryStore(),
      sessionDiagnostics,
      webSocketClient,
      isWebSocketMode: () => webSocketMode,
      delegations: createDelegationFeed({ get: () => [RUNNING], subscribe: () => () => {} }),
      agentSettings: createAgentSettings({ storage: inMemoryAgentStorage() }),
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies Logger,
    }),
  );
  pages.push(page);

  return {
    page,
    sessionDiagnostics,
    sessionCounts,
    webSocketListeners,
    lostLine: () => page.el.querySelector<HTMLElement>(".yui-session__deleg-lost")!,
    readout: () => page.el.querySelector<HTMLElement>(".yui-session__value")!,
    setWebSocketState(next: WebSocketClientState) {
      webSocketState = next;
      act(() => {
        for (const cb of [...webSocketListeners]) cb(next);
      });
    },
  };
}

describe("the Session section", () => {
  beforeEach(() => setLocale("en"));

  afterEach(() => {
    act(() => {
      for (const page of pages.splice(0)) page.unmount();
    });
    document.body.innerHTML = "";
  });

  it("a WebSocket-state or diagnostics change redraws", () => {
    const opened = build();
    opened.setWebSocketState({ kind: "connecting" });
    act(() => opened.sessionDiagnostics.setUsage(18200, 200000));
    expect(opened.lostLine().hidden).toBe(false);
    expect(opened.readout().textContent).toContain("18.2K");
  });

  it("the lost line follows the socket only while WebSocket chat is effective", () => {
    const { lostLine, setWebSocketState } = build({ webSocketMode: false });

    setWebSocketState({ kind: "connecting" });

    expect(lostLine().hidden).toBe(true);
  });

  it("dispose() releases the WebSocket and diagnostics sources", () => {
    const { page, sessionCounts, webSocketListeners } = build();

    act(() => page.unmount());

    expect(webSocketListeners.size).toBe(0);
    expect(sessionCounts.taken).toBeGreaterThan(0);
    expect(sessionCounts.released).toBe(sessionCounts.taken);
  });

  it("after dispose() no notification redraws the section", () => {
    const { page, lostLine, readout, sessionDiagnostics, setWebSocketState } = build();
    const lost = lostLine();
    const value = readout();

    act(() => page.unmount());
    setWebSocketState({ kind: "connecting" });
    act(() => sessionDiagnostics.setUsage(18200, 200000));

    expect(lost.hidden).toBe(true);
    expect(value.textContent).toBe("—");
  });
});
