// @vitest-environment jsdom
/**
 * connection-section.test.ts — the connection's group: the connect card over the fields in Advanced,
 * and what entering the tab sends.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WebSocketClientState } from "../../../../io/chat/websocket/websocket-client";
import { setLocale } from "../../../../ui/i18n";
import { buildConnection, fakeWebSocketPort } from "../test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const models = () => new Response(JSON.stringify({ data: [{ id: "m" }] }), { status: 200 });
const OC_URL = "http://127.0.0.1:18647";
const HM_URL = "http://127.0.0.1:8646";
const READY: WebSocketClientState = { kind: "ready", chat_id: "yui-1", base_url: HM_URL };

const pages: { unmount(): void }[] = [];
function setup(chatUrl = "", api = "", key = "") {
  const s = buildConnection({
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

describe("createConnectionSection — the card and the fields", () => {
  beforeEach(() => {
    globalThis.localStorage?.clear();
    setLocale("en");
  });
  afterEach(() => {
    for (const page of pages.splice(0)) page.unmount();
    document.body.innerHTML = "";
  });

  it("shows the connect card, then a closed Advanced that holds the chat fields", () => {
    const s = setup();

    expect(s.hand().open).toBe(false);
    expect(s.hand().querySelector("summary")!.textContent).toBe("Advanced · 8");
    expect(s.hand().querySelector('[data-svc="chat"]')).not.toBeNull();
    expect(s.el.querySelector(".yui-setup__choice")).not.toBeNull();
    expect(s.el.querySelector(".yui-setup__choice")!.compareDocumentPosition(s.hand())).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("the only radios outside Advanced are the choice's", () => {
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

  it("offers the agents, then No agent yet, with nothing picked", () => {
    const s = setup();

    expect(s.text('.yui-setup__choice [role="radio"]')).toEqual([
      "OpenClaw",
      "Hermes Agent",
      "No agent yet",
    ]);
    expect(s.shown('[role="radio"][aria-checked="true"]')).toEqual([]);
  });

  it.each([
    ["no server", "", ""],
    ["an agent's WebSocket server", HM_URL, "websocket"],
    ["another server", "http://localhost:8643/v1", ""],
  ])("with %s set, Advanced starts closed", (_, url, api) => {
    expect(setup(url, api).hand().open).toBe(false);
  });

  it.each([
    [
      "a server set by hand: its model list",
      "http://localhost:8643/v1",
      "chat_completions",
      ["models"],
    ],
    ["another server: its model list", "http://localhost:8643/v1", "", ["models"]],
    ["an agent's OpenClaw WebSocket server: nothing", OC_URL, "websocket", []],
    ["an agent's Hermes WebSocket server: nothing", HM_URL, "websocket", []],
  ])("entering the tab on %s sends one request at most", async (_, url, api, sent) => {
    const s = setup(url, api, "AIza-good");

    s.entered();
    await s.settle();

    expect(s.sent()).toEqual(sent);
  });

  it("No agent yet asks for a server's address and key, with each agent's guide", () => {
    const s = setup();

    s.pick("No agent yet");

    expect(s.text(".yui-row__label, .yui-input-row__label")).toEqual([
      "Server address",
      "Key (optional)",
    ]);
    const guides = s.shown(".yui-start__guides a") as HTMLAnchorElement[];
    expect(guides.map((a) => [a.textContent, a.href])).toEqual([
      ["OpenClaw guide", "https://docs.openclaw.ai/install"],
      [
        "Hermes Agent guide",
        "https://hermes-agent.nousresearch.com/docs/getting-started/installation",
      ],
    ]);
    expect(s.text('button.yui-btn[type="submit"]')).toEqual(["Connect"]);
  });
});
