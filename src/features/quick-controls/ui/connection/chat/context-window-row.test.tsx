// @vitest-environment jsdom
/**
 * context-window-row.test.tsx — the chat context window row on the Connection page: its stored
 * override, the configured default as its placeholder, and one committed write per edit.
 */
import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAgentSettings } from "../../../../../settings/backend/agent-settings";
import { createChatKeySettings } from "../../../../../settings/backend/api-key-settings";
import {
  createEndpointsSettings,
  type EndpointOverrides,
  endpointDefaultsFromConfig,
} from "../../../../../settings/backend/endpoints-settings";
import { setLocale } from "../../../../../ui/i18n";
import { inMemoryAgentStorage, renderPage } from "../../test-helpers";
import { createConnectionPage } from "../connection-page";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("chat context window row", () => {
  let endpointsSettings: ReturnType<typeof createEndpointsSettings>;

  beforeEach(() => {
    globalThis.localStorage?.clear();
    setLocale("en");
    endpointsSettings = createEndpointsSettings();
  });
  // Each page the case built, disposed after it.
  const open: { unmount(): void }[] = [];
  afterEach(() => {
    for (const tab of open.splice(0)) tab.unmount();
    document.body.innerHTML = "";
  });

  /** The bundled endpoints with a context-window default, as the page's dep returns them. */
  function defaults(contextWindow: number): EndpointOverrides {
    return endpointDefaultsFromConfig({
      chat_base_url: "",
      chat_model: "",
      stt_base_url: "",
      tts_base_url: "",
      chat_model_context_window: contextWindow,
    });
  }

  function build(getEndpointDefaults?: () => EndpointOverrides | undefined) {
    const chatKeySettings = createChatKeySettings();
    const tab = renderPage(
      createConnectionPage({
        guided: {
          endpointsSettings,
          chatKeySettings,
          onConnected: () => {},
        },
        detail: {
          endpointsSettings,
          chatKeySettings,
          getEndpointDefaults,
          agentSettings: createAgentSettings({ storage: inMemoryAgentStorage() }),
          log: { debug() {}, info() {}, warn() {}, error() {} },
        },
      }),
    );
    tab.refresh();
    open.push(tab);
    return tab;
  }

  /** The row's field, asserted present before a case types in it. */
  function field(): HTMLInputElement {
    const input = document.querySelector<HTMLInputElement>("#yui-svc-chat-context-window");
    expect(input).not.toBeNull();
    return input!;
  }

  it("writes the context window once on blur, not on each keystroke, and an emptied field as empty", () => {
    const writes: string[] = [];
    endpointsSettings.subscribe(() =>
      writes.push(endpointsSettings.get().chat_model_context_window),
    );
    build();
    const input = field();

    act(() => input.focus());
    fireEvent.input(input, { target: { value: "6" } });
    fireEvent.input(input, { target: { value: "64000" } });
    expect(writes).toEqual([]);

    act(() => input.blur());
    expect(writes).toEqual(["64000"]);

    act(() => input.focus());
    fireEvent.input(input, { target: { value: "" } });
    act(() => input.blur());
    expect(writes).toEqual(["64000", ""]);
  });

  it("shows the configured default as the placeholder while the field is empty", () => {
    build(() => defaults(200000));

    expect(field().placeholder).toBe("200000");
  });

  it("shows a stored override as the field's value", () => {
    endpointsSettings.set({ chat_model_context_window: "8192" });
    build();

    expect(field().value).toBe("8192");
  });

  it("shows an outside change of the context window while the field holds no draft", () => {
    build();
    const input = field();

    act(() => endpointsSettings.set({ chat_model_context_window: "128000" }));

    expect(input.value).toBe("128000");
  });

  it("keeps a typed context-window draft over an outside change and commits it on blur", () => {
    build();
    const input = field();

    act(() => input.focus());
    fireEvent.input(input, { target: { value: "64000" } });
    act(() => endpointsSettings.set({ chat_model_context_window: "128000" }));
    expect(input.value).toBe("64000");

    act(() => input.blur());
    expect(input.value).toBe("64000");
    expect(endpointsSettings.get().chat_model_context_window).toBe("64000");
  });

  it("renders the row's localized label, sub line and unit, with the default as its placeholder", () => {
    setLocale("ja");
    build(() => defaults(200000));
    const input = field();

    const row = input.closest(".yui-row")!;
    expect(row.textContent).toContain("コンテキストウィンドウ");
    expect(row.querySelector(".yui-row__sub")?.textContent).toBe(
      "空欄にするとデフォルトを使います",
    );
    expect(row.textContent).toContain("トークン");
    expect(input.placeholder).toBe("200000");
  });

  it("sizes the field for a seven-digit value", () => {
    build(() => defaults(200000));

    expect(field().dataset.digits).toBe("7");
  });

  it("is cleared by Reset Chat, with the section's other fields", () => {
    endpointsSettings.set({ chat_model_context_window: "8192" });
    build(() => defaults(200000));
    expect(field().value).toBe("8192");

    act(() => document.querySelector<HTMLButtonElement>('[data-svc-reset="chat"]')!.click());

    expect(endpointsSettings.get().chat_model_context_window).toBe("");
    expect(field().value).toBe("");
  });
});
