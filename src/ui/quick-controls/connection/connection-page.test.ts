// @vitest-environment jsdom
/**
 * connection-page.test.ts — the Connection page: Quick start, then the "Set it by hand"
 * disclosure, what entering the page enters, and where a focus request lands.
 */
import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgentSettings } from "../../../settings/backend/agent-settings";
import { createChatKeySettings } from "../../../settings/backend/api-key-settings";
import { createEndpointsSettings } from "../../../settings/backend/endpoints-settings";
import { createProactiveSettings } from "../../../settings/cues/proactive-settings";
import { createScheduleSettings } from "../../../settings/cues/schedule-settings";
import { setLocale } from "../../i18n";
import { GEMINI_PRESET } from "../constants";
import { inMemoryAgentStorage, renderPage } from "../test-helpers";
import { createConnectionPage } from "./connection-page";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const models = () => new Response(JSON.stringify({ data: [{ id: "m" }] }), { status: 200 });

function setup(chatUrl = "") {
  const endpointsSettings = createEndpointsSettings();
  const chatKeySettings = createChatKeySettings();
  endpointsSettings.set({ chat_base_url: chatUrl });
  // Set it by hand is entered when its model list read fetches; Quick start when its stored-key check reads.
  const handFetch = vi.fn(async () => models());
  const quickFetch = vi.fn(async () => models());
  const page = renderPage(
    createConnectionPage({
      quick: {
        endpointsSettings,
        chatKeySettings,
        proactiveSettings: createProactiveSettings({ locale: "en" }),
        scheduleSettings: createScheduleSettings({ locale: "en" }),
        getFetch: async () => quickFetch,
        onConnected: () => {},
      },
      detail: {
        endpointsSettings,
        chatKeySettings,
        agentSettings: createAgentSettings({ storage: inMemoryAgentStorage() }),
        getFetch: async () => handFetch,
        getChatApiKey: async () => "key-1",
        isOpen: () => true,
        log: { debug() {}, info() {}, warn() {}, error() {} },
      },
    }),
  );
  pages.push(page);
  const hand = () => page.el.querySelector<HTMLDetailsElement>("details.yui-conn-hand")!;
  return { page, el: page.el, endpointsSettings, chatKeySettings, handFetch, quickFetch, hand };
}

// Each page a case built, unmounted after it.
const pages: { unmount(): void }[] = [];

describe("createConnectionPage — the page", () => {
  beforeEach(() => {
    globalThis.localStorage?.clear();
    setLocale("en");
  });
  afterEach(() => {
    for (const page of pages.splice(0)) page.unmount();
    document.body.innerHTML = "";
  });

  it("shows Quick start, then a closed Set it by hand that holds the chat fields, and no view switch", () => {
    const s = setup();

    const outside = [...s.el.querySelectorAll('[role="radio"]')].filter(
      (r) => !s.hand().contains(r),
    );
    expect(outside).toEqual([]);
    expect(s.hand().open).toBe(false);
    expect(s.hand().querySelector("summary")!.textContent).toBe("Set it by hand");
    expect(s.hand().querySelector('[data-svc="chat"]')).not.toBeNull();
    expect(s.el.querySelector(".yui-start__setup")!.compareDocumentPosition(s.hand())).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it.each([
    ["no server", "", false],
    ["Quick start's server", GEMINI_PRESET.url, false],
    ["another server", "http://localhost:8643/v1", true],
  ])("with %s set, Set it by hand opens: %s", (_, url, open) => {
    expect(setup(url).hand().open).toBe(open);
  });

  it.each([
    ["Quick start's server: its stored-key check", GEMINI_PRESET.url, "", 1, 0],
    ["another server: the chat fields' read", "http://localhost:8643/v1", "", 0, 1],
    ["a push server: nothing", "http://127.0.0.1:8646", "push", 0, 0],
  ])("entering the page on %s sends the models requests", async (_, url, api, quick, hand) => {
    const s = setup(url);
    s.chatKeySettings.setApiKey("AIza-good");
    s.endpointsSettings.set({ chat_api: api });

    act(() => s.page.entered());
    await settle();
    await settle();

    expect(s.quickFetch).toHaveBeenCalledTimes(quick);
    expect(s.handFetch).toHaveBeenCalledTimes(hand);
  });

  it("opening Set it by hand on the shown page runs the chat fields' read once", async () => {
    const s = setup(GEMINI_PRESET.url);
    s.chatKeySettings.setApiKey("AIza-good");
    act(() => s.page.entered());
    await settle();
    expect(s.handFetch).not.toHaveBeenCalled();

    act(() => {
      s.hand().open = true;
    });
    await settle();
    await settle();

    expect(s.handFetch).toHaveBeenCalledOnce();
  });

  it("focusKey() opens the closed Set it by hand disclosure and focuses the chat key in it", () => {
    const s = setup();
    const hand = s.el.querySelector<HTMLDetailsElement>("details.yui-conn-hand");
    expect(hand?.open).toBe(false);
    act(() => s.endpointsSettings.set({ chat_base_url: "http://localhost:8643/v1" }));

    act(() => s.page.focusKey());

    expect(hand?.open).toBe(true);
    expect(document.activeElement).toBe(hand?.querySelector("#yui-chatkey-input"));
  });

  it("focusKey() on Quick start's server focuses Quick start's key and leaves Set it by hand closed", () => {
    const s = setup();

    act(() => s.page.focusKey());

    expect(s.hand().open).toBe(false);
    expect(document.activeElement?.id).toBe("yui-start-key");
  });
});
