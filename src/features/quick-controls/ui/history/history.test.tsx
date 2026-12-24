// @vitest-environment jsdom
/** The conversations group through its facade: the refresh that disarms a pending start-fresh confirm. */

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createChatHistoryStore } from "../../../../io/chat/conversation/chat-history-store";
import { createSessionDiagnosticsStore } from "../../../../io/chat/conversation/session-diagnostics";
import { createAgentSettings } from "../../../../settings/backend/agent-settings";
import { createDelegationFeed } from "../delegations/delegation-feed";
import { inMemoryAgentStorage, renderPage } from "../test-helpers";
import { createHistory } from "./history";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pages: { unmount(): void }[] = [];

afterEach(() => {
  act(() => {
    for (const page of pages.splice(0)) page.unmount();
  });
  document.body.innerHTML = "";
});

describe("createHistory", () => {
  it("refresh() disarms a pending start-fresh confirm", () => {
    const page = renderPage(
      createHistory({
        transcript: createChatHistoryStore(),
        sessionDiagnostics: createSessionDiagnosticsStore(),
        isWebSocketMode: () => false,
        delegations: createDelegationFeed(),
        agentSettings: createAgentSettings({ storage: inMemoryAgentStorage() }),
        log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      }),
    );
    pages.push(page);
    const reset = page.el.querySelector<HTMLButtonElement>(".yui-session__reset")!;
    act(() => {
      fireEvent.click(reset);
    });
    expect(page.el.querySelector<HTMLElement>(".yui-hist__action .yui-confirm")!.hidden).toBe(
      false,
    );

    act(() => page.refresh());

    expect(page.el.querySelector<HTMLElement>(".yui-hist__action .yui-confirm")!.hidden).toBe(true);
    expect(page.el.querySelector<HTMLButtonElement>(".yui-session__reset")!.hidden).toBe(false);
  });

  it("moves focus to Cancel when Start fresh asks, and back to its button when cancelled", () => {
    const page = renderPage(
      createHistory({
        transcript: createChatHistoryStore(),
        sessionDiagnostics: createSessionDiagnosticsStore(),
        isWebSocketMode: () => false,
        delegations: createDelegationFeed(),
        agentSettings: createAgentSettings({ storage: inMemoryAgentStorage() }),
        log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      }),
    );
    pages.push(page);
    const reset = page.el.querySelector<HTMLButtonElement>(".yui-session__reset")!;
    act(() => {
      fireEvent.click(reset);
    });
    const cancel = page.el.querySelector<HTMLButtonElement>(".yui-session__cancel")!;

    expect(document.activeElement).toBe(cancel);

    act(() => {
      fireEvent.click(cancel);
    });

    expect(document.activeElement).toBe(reset);
    expect(page.el.querySelector<HTMLElement>(".yui-hist__action .yui-confirm")!.hidden).toBe(true);
  });
});
