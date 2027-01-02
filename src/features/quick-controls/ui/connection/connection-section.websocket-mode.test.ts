// @vitest-environment jsdom
/**
 * connection-section.websocket-mode.test.ts — what the settings panel's chat section shows and does in WebSocket mode:
 * the Hermes provider preset, the hidden model row, the connection status line, and the reset frame.
 */

import { fireEvent } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { createChatHistoryStore } from "../../../../io/chat/conversation/chat-history-store";
import { createSessionDiagnosticsStore } from "../../../../io/chat/conversation/session-diagnostics";
import type { WebSocketClientState } from "../../../../io/chat/websocket/websocket-client";
import { createEndpointsSettings } from "../../../../settings/backend/endpoints-settings";
import { setLocale, t } from "../../../../ui/i18n";
import { createQuickControls } from "../quick-controls";
import { defaultQcArgs, optionNames, pickOption } from "../test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HM_URL = "http://127.0.0.1:8646";

describe("createQuickControls — WebSocket mode", () => {
  let mount: HTMLElement;
  let endpointsSettings: ReturnType<typeof createEndpointsSettings>;
  let state: WebSocketClientState;
  let listeners: ((s: WebSocketClientState) => void)[];
  let sendReset: Mock<() => boolean>;
  let reconnectNow: Mock<() => void>;

  function webSocketClient() {
    return {
      getState: () => state,
      onState: (cb: (s: WebSocketClientState) => void) => {
        listeners.push(cb);
        return () => {
          listeners = listeners.filter((l) => l !== cb);
        };
      },
      sendReset,
      reconnectNow,
    };
  }

  function emit(next: WebSocketClientState): void {
    state = next;
    for (const cb of listeners) cb(next);
  }

  beforeEach(() => {
    let rafId = 0;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return ++rafId;
    });
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation(() => {});

    setLocale("en");
    mount = document.createElement("div");
    document.body.appendChild(mount);
    endpointsSettings = createEndpointsSettings();
    state = { kind: "disconnected" };
    listeners = [];
    sendReset = vi.fn<() => boolean>(() => true);
    reconnectNow = vi.fn<() => void>();
  });

  afterEach(() => {
    mount.remove();
    vi.restoreAllMocks();
  });

  function buildQc(extra?: Partial<Parameters<typeof createQuickControls>[0]>) {
    return createQuickControls({ ...defaultQcArgs(mount), endpointsSettings, ...extra });
  }

  /** The three stores the "Start fresh" footer needs before it renders. */
  function sessionArgs() {
    return {
      transcript: createChatHistoryStore(),
      sessionDiagnostics: createSessionDiagnosticsStore(),
    };
  }

  function statusEl(qc: { el: HTMLElement }): HTMLElement {
    return [...qc.el.querySelectorAll<HTMLElement>(".yui-chat-status")].find(
      (line) => !line.hidden,
    )!;
  }

  function actionBtn(qc: { el: HTMLElement }): HTMLButtonElement {
    return statusEl(qc).querySelector<HTMLButtonElement>(".yui-chat-status__action")!;
  }

  function modelRow(qc: { el: HTMLElement }): HTMLElement | null {
    return qc.el.querySelector<HTMLElement>('.yui-input-row[data-ep-field="chat_model"]');
  }

  // ── Provider preset ────────────────────────────────────────────────────────

  it("offers Hermes Agent in the chat provider dropdown", async () => {
    const qc = buildQc();
    qc.open();

    const preset = qc.el.querySelector<HTMLElement>(".yui-chat-preset")!;
    expect(await optionNames(preset)).toContain("Hermes Agent");

    act(() => qc.dispose());
  });

  it("selecting Hermes Agent switches to WebSocket and fills its socket address", async () => {
    const qc = buildQc();
    qc.open();

    await pickOption(qc.el.querySelector(".yui-chat-preset")!, "Hermes Agent");

    expect(endpointsSettings.get().chat_api).toBe("websocket");
    expect(endpointsSettings.get().chat_base_url).toBe("http://127.0.0.1:8646");

    act(() => qc.dispose());
  });

  it("shows Hermes Agent as the selected provider at its socket address on WebSocket", () => {
    endpointsSettings.set({ chat_api: "websocket", chat_base_url: "http://127.0.0.1:8646" });
    const qc = buildQc();
    qc.open();

    expect(qc.el.querySelector<HTMLElement>(".yui-chat-preset")!.textContent).toBe("Hermes Agent");

    act(() => qc.dispose());
  });

  it("selecting WebSocket in the type dropdown persists the override", async () => {
    const qc = buildQc({ getDefaultChatApi: () => "chat_completions" });
    qc.open();

    await pickOption(qc.el.querySelector(".yui-chat-type")!, "WebSocket · persistent connection");

    expect(endpointsSettings.get().chat_api).toBe("websocket");

    act(() => qc.dispose());
  });

  // ── Model row ──────────────────────────────────────────────────────────────

  /** The model field, or what stands in its place. */
  const modelShown = (qc: { el: HTMLElement }) => ({
    field: modelRow(qc) !== null,
    agentDecides: [...qc.el.querySelectorAll("#yui-panel-connection .yui-row")].some(
      (row) => row.textContent === "Model and thinking depthThe agent decides",
    ),
  });

  it("says in one row that the agent decides the model and thinking depth on WebSocket, and shows the field again after it", async () => {
    endpointsSettings.set({ chat_api: "websocket" });
    const qc = buildQc();
    qc.open();
    expect(modelShown(qc)).toEqual({ field: false, agentDecides: true });

    await pickOption(
      qc.el.querySelector(".yui-chat-type")!,
      "Chat Completions · YUI sends the history",
    );

    expect(modelShown(qc)).toEqual({ field: true, agentDecides: false });

    act(() => qc.dispose());
  });

  it("the reason's link opens Advanced on Connection and focuses the chat type, keeping WebSocket", () => {
    endpointsSettings.set({ chat_api: "websocket" });
    const qc = buildQc();
    qc.open({ page: "character" });

    fireEvent.click(
      qc.el.querySelector<HTMLButtonElement>(".yui-personality .yui-websocket-reason button")!,
    );

    expect(qc.selectedTab()).toBe("connection");
    expect(
      qc.el.querySelector<HTMLDetailsElement>(
        "#yui-panel-connection details.yui-tabadvanced__fold",
      )!.open,
    ).toBe(true);
    expect(document.activeElement).toBe(qc.el.querySelector(".yui-chat-type"));
    // Focus only: the select's popup stays shut.
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(endpointsSettings.get().chat_api).toBe("websocket");

    act(() => qc.dispose());
  });

  // ── Connection status line ─────────────────────────────────────────────────

  it("shows no socket state outside WebSocket mode", () => {
    endpointsSettings.set({ chat_api: "chat_completions", chat_base_url: "http://127.0.0.1:1/v1" });
    const qc = buildQc({ webSocketClient: webSocketClient() });
    qc.open();

    expect(statusEl(qc).textContent).toBe("127.0.0.1:1");

    act(() => qc.dispose());
  });

  it("says she connects once her window is open when no socket is wired", () => {
    endpointsSettings.set({ chat_api: "websocket", chat_base_url: HM_URL });
    const qc = buildQc();
    qc.open();

    expect(statusEl(qc).textContent).toBe("She connects to Hermes Agent once her window is open.");

    act(() => qc.dispose());
  });

  it("names the address the socket is connected to", () => {
    endpointsSettings.set({ chat_api: "websocket", chat_base_url: HM_URL });
    state = { kind: "ready", chat_id: "yui-3f9a2c1d", base_url: HM_URL };
    const qc = buildQc({ webSocketClient: webSocketClient() });
    qc.open();

    expect(statusEl(qc).hidden).toBe(false);
    expect(statusEl(qc).textContent).toBe("Connected · 127.0.0.1:8646");
    expect(statusEl(qc).classList.contains("is-ready")).toBe(true);

    act(() => qc.dispose());
  });

  it("shows how long until the next attempt while reconnecting", () => {
    endpointsSettings.set({ chat_api: "websocket", chat_base_url: HM_URL });
    state = { kind: "reconnecting", delay_ms: 4_000 };
    const qc = buildQc({ webSocketClient: webSocketClient() });
    qc.open();

    expect(statusEl(qc).textContent).toContain(t("svc.chat_status_reconnecting", { seconds: 4 }));
    expect(statusEl(qc).classList.contains("is-waiting")).toBe(true);

    act(() => qc.dispose());
  });

  it("names the refused key as the reason, instead of the bare close code", () => {
    endpointsSettings.set({ chat_api: "websocket", chat_base_url: HM_URL });
    state = { kind: "failed", code: 4401 };
    const qc = buildQc({ webSocketClient: webSocketClient() });
    qc.open();

    expect(statusEl(qc).textContent).toContain(t("svc.chat_status_refused"));
    expect(statusEl(qc).textContent).not.toContain("4401");
    expect(statusEl(qc).classList.contains("is-failed")).toBe(true);

    act(() => qc.dispose());
  });

  // ── Reconnect button ───────────────────────────────────────────────────────

  it("offers Reconnect in the refused state", () => {
    endpointsSettings.set({ chat_api: "websocket", chat_base_url: HM_URL });
    state = { kind: "failed", code: 4401 };
    const qc = buildQc({ webSocketClient: webSocketClient() });
    qc.open();

    expect(actionBtn(qc).hidden).toBe(false);
    expect(actionBtn(qc).textContent).toBe(t("svc.chat_status_reconnect"));

    act(() => qc.dispose());
  });

  it("opens the socket when Reconnect is pressed", () => {
    endpointsSettings.set({ chat_api: "websocket", chat_base_url: HM_URL });
    state = { kind: "failed", code: 4401 };
    const qc = buildQc({ webSocketClient: webSocketClient() });
    qc.open();

    fireEvent.click(actionBtn(qc));

    expect(reconnectNow).toHaveBeenCalledTimes(1);

    act(() => qc.dispose());
  });

  it("offers Connect now while a reconnect waits", () => {
    endpointsSettings.set({ chat_api: "websocket", chat_base_url: HM_URL });
    state = { kind: "reconnecting", delay_ms: 8_000 };
    const qc = buildQc({ webSocketClient: webSocketClient() });
    qc.open();

    expect(actionBtn(qc).hidden).toBe(false);
    expect(actionBtn(qc).textContent).toBe(t("svc.chat_status_connect_now"));

    act(() => qc.dispose());
  });

  it("skips the wait when Connect now is pressed", () => {
    endpointsSettings.set({ chat_api: "websocket", chat_base_url: HM_URL });
    state = { kind: "reconnecting", delay_ms: 8_000 };
    const qc = buildQc({ webSocketClient: webSocketClient() });
    qc.open();

    fireEvent.click(actionBtn(qc));

    expect(reconnectNow).toHaveBeenCalledTimes(1);

    act(() => qc.dispose());
  });

  it("offers no button while the socket is connecting", () => {
    endpointsSettings.set({ chat_api: "websocket", chat_base_url: HM_URL });
    state = { kind: "connecting" };
    const qc = buildQc({ webSocketClient: webSocketClient() });
    qc.open();

    expect(actionBtn(qc).hidden).toBe(true);

    act(() => qc.dispose());
  });

  it("offers no button once the socket is ready", () => {
    endpointsSettings.set({ chat_api: "websocket", chat_base_url: HM_URL });
    state = { kind: "ready", chat_id: "yui-3f9a2c1d", base_url: HM_URL };
    const qc = buildQc({ webSocketClient: webSocketClient() });
    qc.open();

    expect(actionBtn(qc).hidden).toBe(true);

    act(() => qc.dispose());
  });

  it("drops the button again when the socket comes back", () => {
    endpointsSettings.set({ chat_api: "websocket", chat_base_url: HM_URL });
    state = { kind: "reconnecting", delay_ms: 1_000 };
    const qc = buildQc({ webSocketClient: webSocketClient() });
    qc.open();
    expect(actionBtn(qc).hidden).toBe(false);

    act(() => emit({ kind: "ready", chat_id: "yui-0a1b2c3d", base_url: HM_URL }));

    expect(actionBtn(qc).hidden).toBe(true);

    act(() => qc.dispose());
  });

  it("follows the socket as its state changes while the panel is open", () => {
    endpointsSettings.set({ chat_api: "websocket", chat_base_url: HM_URL });
    const qc = buildQc({ webSocketClient: webSocketClient() });
    qc.open();
    expect(statusEl(qc).textContent).toContain(t("svc.chat_status_offline"));

    act(() => emit({ kind: "connecting" }));
    expect(statusEl(qc).textContent).toContain(t("svc.chat_status_connecting"));

    act(() => emit({ kind: "ready", chat_id: "yui-0a1b2c3d", base_url: HM_URL }));
    expect(statusEl(qc).textContent).toBe("Connected · 127.0.0.1:8646");

    act(() => qc.dispose());
  });

  it("drops its socket subscription on dispose", () => {
    endpointsSettings.set({ chat_api: "websocket", chat_base_url: HM_URL });
    const qc = buildQc({ webSocketClient: webSocketClient() });
    qc.open();
    act(() => qc.dispose());

    expect(listeners).toEqual([]);
  });

  // ── Start fresh ────────────────────────────────────────────────────────────

  it("sends a reset frame when the conversation is reset in WebSocket mode", () => {
    endpointsSettings.set({ chat_api: "websocket" });
    const qc = buildQc({ webSocketClient: webSocketClient(), ...sessionArgs() });
    qc.open();

    act(() =>
      qc.el.querySelector<HTMLButtonElement>(".yui-hist__action .yui-session__reset")!.click(),
    );
    act(() =>
      qc.el.querySelector<HTMLButtonElement>(".yui-hist__action .yui-session__confirm")!.click(),
    );

    expect(sendReset).toHaveBeenCalledTimes(1);

    act(() => qc.dispose());
  });

  it("sends no reset frame outside WebSocket mode", () => {
    const qc = buildQc({ webSocketClient: webSocketClient(), ...sessionArgs() });
    qc.open();

    act(() =>
      qc.el.querySelector<HTMLButtonElement>(".yui-hist__action .yui-session__reset")!.click(),
    );
    act(() =>
      qc.el.querySelector<HTMLButtonElement>(".yui-hist__action .yui-session__confirm")!.click(),
    );

    expect(sendReset).not.toHaveBeenCalled();

    act(() => qc.dispose());
  });
});
