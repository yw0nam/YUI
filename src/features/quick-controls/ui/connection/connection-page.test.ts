// @vitest-environment jsdom
/**
 * connection-page.test.ts — the Connection page: the guided part, then the "Set it by hand"
 * disclosure, what entering the page sends, and where a focus request lands.
 */
import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WebSocketClientState } from "../../../../io/chat/websocket/websocket-client";
import { setLocale } from "../../../../ui/i18n";
import { buildConnectionPage, fakeWebSocketPort } from "../test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const models = () => new Response(JSON.stringify({ data: [{ id: "m" }] }), { status: 200 });
const OC_URL = "http://127.0.0.1:18647";
const HM_URL = "http://127.0.0.1:8646";
const READY: WebSocketClientState = { kind: "ready", chat_id: "yui-1", base_url: HM_URL };

const pages: { unmount(): void }[] = [];
function setup(chatUrl = "", api = "", key = "") {
  const s = buildConnectionPage({
    fetch: async () => models(),
    webSocketClient: fakeWebSocketPort(READY),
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
    expect(s.el.querySelector(".yui-setup__choice")).not.toBeNull();
    expect(s.el.querySelector(".yui-setup__choice")!.compareDocumentPosition(s.hand())).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("the only radios outside Set it by hand are the choice row's", () => {
    const s = setup();

    const outside = [...s.el.querySelectorAll('[role="radio"]')].filter(
      (r) => !s.hand().contains(r),
    );
    expect(outside.map((r) => r.closest(".yui-setup__choice") !== null)).toEqual([
      true,
      true,
      true,
    ]);
  });

  it("opens on the lead sentence and the agents, then No agent yet", () => {
    const s = setup();

    expect(s.text(".yui-sec__note")[0]).toBe(
      "Connect the agent you already run. She keeps its memory and tools, and speaks first on her own.",
    );
    expect(s.text('.yui-setup__choice [role="radio"]')).toEqual([
      "OpenClaw",
      "Hermes Agent",
      "No agent yet",
    ]);
    expect(s.shown('[role="radio"][aria-checked="true"]')).toEqual([]);
  });

  it.each([
    ["no server", "", "", false],
    ["an agent's OpenClaw WebSocket server", OC_URL, "websocket", false],
    ["an agent's Hermes WebSocket server", HM_URL, "websocket", false],
    ["another server", "http://localhost:8643/v1", "", true],
  ])("with %s set, Set it by hand opens: %s", (_, url, api, open) => {
    expect(setup(url, api).hand().open).toBe(open);
  });

  it.each([
    [
      "a server set by hand: the chat fields' read",
      "http://localhost:8643/v1",
      "chat_completions",
      ["models"],
    ],
    ["another server: the chat fields' read", "http://localhost:8643/v1", "", ["models"]],
    ["an agent's OpenClaw WebSocket server: nothing", OC_URL, "websocket", []],
    ["an agent's Hermes WebSocket server: nothing", HM_URL, "websocket", []],
  ])("entering the page on %s sends one request at most", async (_, url, api, sent) => {
    const s = setup(url, api, "AIza-good");

    s.entered();
    await s.settle();

    expect(s.sent()).toEqual(sent);
  });

  it("a revisit with Set it by hand open sends the chat fields' read alone", async () => {
    const s = setup("http://localhost:8643/v1", "chat_completions", "k-1");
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
    const s = setup("http://localhost:8643/v1", "chat_completions", "k-1");
    s.entered();
    await s.settle();
    act(() => {
      s.hand().open = false;
    });
    await s.settle();
    s.fetchMock.mockClear();

    act(() => {
      s.hand().open = true;
    });
    await s.settle();

    expect(s.sent()).toEqual(["models"]);
  });

  it("focusKey() opens the closed Set it by hand disclosure and focuses the chat key in it", () => {
    const s = setup(OC_URL, "websocket");
    expect(s.hand().open).toBe(false);

    act(() => s.page.focusKey());

    expect(s.hand().open).toBe(true);
    expect(document.activeElement).toBe(s.hand().querySelector("#yui-chatkey-input"));
  });

  it("No agent yet recommends installing an agent, with its guides and no free-key button", () => {
    const s = setup();

    s.pick("No agent yet");

    expect(s.text(".yui-row__label, .yui-input-row__label")).toEqual([
      "Which agent?",
      "We strongly recommend using an agent",
    ]);
    const guides = s.shown(".yui-start__guides a") as HTMLAnchorElement[];
    expect(guides.map((a) => [a.textContent, a.href])).toEqual([
      ["OpenClaw guide", "https://docs.openclaw.ai/install"],
      [
        "Hermes Agent guide",
        "https://hermes-agent.nousresearch.com/docs/getting-started/installation",
      ],
    ]);
    expect(s.text('button.yui-btn[data-variant="link"]')).toEqual([]);
  });

  it("focusKey() with no server opens Set it by hand and focuses the chat key in it", () => {
    const s = setup();

    act(() => s.page.focusKey());

    expect(s.hand().open).toBe(true);
    expect(document.activeElement).toBe(s.hand().querySelector("#yui-chatkey-input"));
  });
});
