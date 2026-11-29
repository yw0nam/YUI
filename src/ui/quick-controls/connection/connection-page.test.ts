// @vitest-environment jsdom
/**
 * connection-page.test.ts — the Connection page: the guided part, then the "Set it by hand"
 * disclosure, what entering the page sends, and where a focus request lands.
 */
import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PushSocketState } from "../../../io/chat/push/push-socket";
import { setLocale } from "../../i18n";
import { GEMINI_PRESET } from "../constants";
import { buildConnectionPage, fakePushPort } from "../test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const models = () => new Response(JSON.stringify({ data: [{ id: "m" }] }), { status: 200 });
const OC_URL = "http://127.0.0.1:18789/v1";
const HM_URL = "http://127.0.0.1:8646";
const READY: PushSocketState = { kind: "ready", chat_id: "yui-1", base_url: HM_URL };

const pages: { unmount(): void }[] = [];
function setup(chatUrl = "", api = "", key = "") {
  const s = buildConnectionPage({
    fetch: async (url) =>
      String(url).endsWith("/responses")
        ? new Response('{"error":{"message":"model: Invalid input"}}', { status: 400 })
        : models(),
    pushSocket: fakePushPort(READY),
    stores: ({ endpointsSettings, chatKeySettings }) => {
      endpointsSettings.set({ chat_base_url: chatUrl, chat_api: api });
      if (key) chatKeySettings.setApiKey(key);
    },
  });
  pages.push(s.page);
  /** The requests sent, by the path they asked for. */
  const sent = () =>
    s.fetchMock.mock.calls.map(([url]) => new URL(String(url)).pathname.split("/").pop());
  return { ...s, sent };
}

describe("createConnectionPage — the page", () => {
  beforeEach(() => {
    globalThis.localStorage?.clear();
    setLocale("en");
  });
  afterEach(() => {
    for (const page of pages.splice(0)) page.unmount();
    document.body.innerHTML = "";
  });

  it("shows the guided part, then a closed Set it by hand that holds the chat fields", () => {
    const s = setup();

    expect(s.hand().open).toBe(false);
    expect(s.hand().querySelector("summary")!.textContent).toBe("Set it by hand");
    expect(s.hand().querySelector('[data-svc="chat"]')).not.toBeNull();
    expect(s.el.querySelector(".yui-start__choice")).not.toBeNull();
    expect(s.el.querySelector(".yui-start__choice")!.compareDocumentPosition(s.hand())).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("the only radios outside Set it by hand are the choice row's", () => {
    const s = setup();

    const outside = [...s.el.querySelectorAll('[role="radio"]')].filter(
      (r) => !s.hand().contains(r),
    );
    expect(outside.map((r) => r.closest(".yui-start__choice") !== null)).toEqual([
      true,
      true,
      true,
    ]);
  });

  it.each([
    ["no server", "", "", false],
    ["the free key's server", GEMINI_PRESET.url, "", false],
    ["an agent's token server", OC_URL, "responses", false],
    ["an agent's socket", HM_URL, "push", false],
    ["another server", "http://localhost:8643/v1", "", true],
  ])("with %s set, Set it by hand opens: %s", (_, url, api, open) => {
    expect(setup(url, api).hand().open).toBe(open);
  });

  it.each([
    ["the free key's server: its stored-key check", GEMINI_PRESET.url, "", ["models"]],
    ["an agent's token server: its probe", OC_URL, "responses", ["responses"]],
    ["another server: the chat fields' read", "http://localhost:8643/v1", "", ["models"]],
    ["an agent's socket: nothing", HM_URL, "push", []],
  ])("entering the page on %s sends one request at most", async (_, url, api, sent) => {
    const s = setup(url, api, "AIza-good");

    s.entered();
    await s.settle();

    expect(s.sent()).toEqual(sent);
  });

  it("a revisit with Set it by hand open sends the chat fields' read alone", async () => {
    const s = setup(OC_URL, "responses", "tok-1");
    act(() => {
      s.hand().open = true;
    });
    s.entered();
    await s.settle();
    s.fetchMock.mockClear();

    s.entered();
    await s.settle();

    expect(s.sent()).toEqual(["models"]);
  });

  it("opening Set it by hand on the shown page runs the chat fields' read once", async () => {
    const s = setup(GEMINI_PRESET.url, "", "AIza-good");
    s.entered();
    await s.settle();
    s.fetchMock.mockClear();

    act(() => {
      s.hand().open = true;
    });
    await s.settle();

    expect(s.sent()).toEqual(["models"]);
  });

  it("focusKey() opens the closed Set it by hand disclosure and focuses the chat key in it", () => {
    const s = setup(OC_URL, "responses");
    expect(s.hand().open).toBe(false);

    act(() => s.page.focusKey());

    expect(s.hand().open).toBe(true);
    expect(document.activeElement).toBe(s.hand().querySelector("#yui-chatkey-input"));
  });

  it("focusKey() with no server picks No agent yet, opens the free-key rows and focuses their key", () => {
    const s = setup();

    act(() => s.page.focusKey());

    expect(s.hand().open).toBe(false);
    expect(s.text('[role="radio"][aria-checked="true"]')).toEqual(["No agent yet"]);
    expect(document.activeElement?.id).toBe("yui-start-key");
  });
});
