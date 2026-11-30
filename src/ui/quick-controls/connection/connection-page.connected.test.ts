// @vitest-environment jsdom
/**
 * connection-page.connected.test.ts — the Connection page once a chat server is set: the row naming
 * the connection, its live status line, the done line right after a connect, and the Next group.
 */
import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PushSocketState } from "../../../io/chat/push/push-socket";
import { setLocale } from "../../i18n";
import { GEMINI_PRESET } from "../constants";
import { buildConnectionPage, fakePushPort } from "../test-helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OC_URL = "http://127.0.0.1:18789/v1";
const HM_URL = "http://127.0.0.1:8646";
const READY: PushSocketState = { kind: "ready", chat_id: "yui-1", base_url: HM_URL };
const ACCEPTED = () =>
  new Response('{"error":{"message":"model: Invalid input"}}', { status: 400 });
const models = () => new Response(JSON.stringify({ data: [{ id: "m" }] }), { status: 200 });

const pages: { unmount(): void }[] = [];
function setup(
  server: { url: string; api?: string; model?: string; key?: string },
  fetchImpl: typeof globalThis.fetch = async (url) =>
    String(url).endsWith("/responses") ? ACCEPTED() : models(),
) {
  const s = buildConnectionPage({
    fetch: fetchImpl,
    pushSocket: fakePushPort(READY),
    stores: ({ endpointsSettings, chatKeySettings }) => {
      endpointsSettings.set({
        chat_base_url: server.url,
        chat_api: server.api ?? "",
        chat_model: server.model ?? "",
      });
      if (server.key) chatKeySettings.setApiKey(server.key);
    },
  });
  pages.push(s.page);
  /** The connected row's label and line, the status line, and the Next rows' labels. */
  const state = () => ({
    row: s
      .text(".yui-start__connected .yui-row__label")
      .concat(s.text(".yui-start__connected .yui-row__sub")),
    status: s.text(".yui-start__connected .yui-chat-status__text"),
    next: s.text(".yui-start__next .yui-row__label"),
  });
  return { ...s, state };
}

describe("createConnectionPage — connected", () => {
  beforeEach(() => setLocale("en"));
  afterEach(() => {
    for (const page of pages.splice(0)) page.unmount();
    document.body.innerHTML = "";
  });

  it.each([
    [
      "the free key",
      { url: GEMINI_PRESET.url, key: "AIza-good" },
      {
        row: ["Google Gemini", "You can replace it with a new key at any time."],
        status: [],
        next: ["Voice", "Controls", "Run an agent?"],
      },
    ],
    [
      "a token agent",
      { url: OC_URL, api: "responses", model: "openclaw/main", key: "tok-1" },
      {
        row: ["OpenClaw", "openclaw/main at 127.0.0.1:18789"],
        status: ["Connected · 127.0.0.1:18789"],
        next: ["Voice", "Controls"],
      },
    ],
    [
      "a socket agent",
      { url: HM_URL, api: "push", key: "k-1" },
      {
        row: ["Hermes Agent", "127.0.0.1:8646"],
        status: ["Connected · yui-1"],
        next: ["Voice", "Controls"],
      },
    ],
    [
      "another server",
      { url: "http://localhost:11434/v1", model: "llama3" },
      {
        row: ["Ollama", "llama3 at localhost:11434"],
        status: [],
        next: ["Voice", "Controls", "Run an agent?"],
      },
    ],
  ])("on %s, a later visit names the connection with its status line and the Next rows", async (_, server, shown) => {
    const s = setup(server);

    s.entered();
    await s.settle();

    expect(s.state()).toEqual(shown);
    expect(s.shown(".yui-start__choice")).toEqual([]);
    expect(s.text(".yui-start__done")).toEqual([]);
  });

  it.each<[string, () => Promise<Response>, string]>([
    [
      "unreachable",
      () => Promise.reject(new TypeError("network")),
      "Could not reach 127.0.0.1:18789",
    ],
    ["refused", async () => new Response("{}", { status: 401 }), "The server refused the key"],
  ])("a token agent's status line with the gateway %s offers Reconnect, which checks again", async (_, answer, line) => {
    const s = setup({ url: OC_URL, api: "responses", key: "tok-1" }, answer);
    s.entered();
    await s.settle();

    expect(s.state().status).toEqual([line]);
    s.click("Reconnect");
    await s.settle();

    expect(s.fetchMock).toHaveBeenCalledTimes(2);
  });

  it("the done line shows right after a connect until the page is entered again, then the status line", async () => {
    const s = setup({ url: "" }, async () => ACCEPTED());
    s.pick("OpenClaw");
    act(() => {
      fireEvent.change(s.el.querySelector("#yui-start-gateway-token")!, {
        target: { value: "tok-1" },
      });
    });
    s.click("Connect");
    await s.settle();
    expect(s.text(".yui-start__done")).toEqual(["Connected. You can start talking now."]);
    expect(s.state().status).toEqual([]);

    s.entered();
    await s.settle();

    expect(s.text(".yui-start__done")).toEqual([]);
    expect(s.state().status).toEqual(["Connected · 127.0.0.1:18789"]);
  });

  it("Change on a token agent shows its path with it picked above the row, and Set it by hand stays closed", () => {
    const s = setup({ url: OC_URL, api: "responses", key: "tok-1" });

    s.click("Change");

    expect(s.hand().open).toBe(false);
    expect(s.text('.yui-start__choice [role="radio"][aria-checked="true"]')).toEqual(["OpenClaw"]);
    expect(s.shown("#yui-start-gateway-token")).toHaveLength(1);
    expect(s.text(".yui-start__connected .yui-row__label")).toEqual(["OpenClaw"]);
  });

  it.each<[string, (s: ReturnType<typeof setup>) => void]>([
    ["entering the page again", (s) => s.entered()],
    ["the panel's close", (s) => act(() => s.page.close())],
    ["Change pressed again", (s) => s.click("Change")],
  ])("after an agent's Change, %s closes row 1", (_, close) => {
    const s = setup({ url: OC_URL, api: "responses", key: "tok-1" });
    s.click("Change");
    expect(s.shown(".yui-start__choice")).toHaveLength(1);

    close(s);

    expect(s.shown(".yui-start__choice")).toEqual([]);
    s.click("Change");
    expect(s.text('.yui-start__choice [role="radio"][aria-checked="true"]')).toEqual(["OpenClaw"]);
  });

  it("Change on a server set by hand opens Set it by hand", () => {
    const s = setup({ url: "http://localhost:11434/v1", model: "llama3" });
    act(() => {
      s.hand().open = false;
    });

    s.click("Change");

    expect(s.hand().open).toBe(true);
    expect(s.shown(".yui-start__choice")).toEqual([]);
  });

  it("Change on a ready socket agent shows its prompt row and its gateway key row, and no waiting line", () => {
    const s = setup({ url: HM_URL, api: "push", key: "k-1" });

    s.click("Change");

    expect(s.text('.yui-start__choice [role="radio"][aria-checked="true"]')).toEqual([
      "Hermes Agent",
    ]);
    expect(s.text(".yui-start__agent-row .yui-row__label")).toEqual([
      "Let your agent set up its side",
    ]);
    expect(s.text(".yui-input-row__label")).toEqual(["Paste the gateway key"]);
    expect(s.text(".yui-start__cmd code")).toEqual([
      "hermes config get --raw platforms.yui.extra.key",
    ]);
    expect(s.shown(".yui-start__wait")).toEqual([]);
  });

  it("Give her a voice opens the Voice page, and Ask asks her for the controls guide", () => {
    const s = setup({ url: OC_URL, api: "responses", key: "tok-1" });

    s.click("Give her a voice");
    s.click("Ask");

    expect(s.openVoice).toHaveBeenCalledOnce();
    expect(s.onGuide).toHaveBeenCalledWith("controls", "How do I control YUI?");
  });

  it("Connect it shows the first row with nothing picked above the connected row", () => {
    const s = setup({ url: GEMINI_PRESET.url, key: "AIza-good" });

    s.click("Connect it");

    expect(s.shown('.yui-start__choice [role="radio"][aria-checked="true"]')).toEqual([]);
    const choice = s.el.querySelector(".yui-start__choice")!;
    const row = s.el.querySelector(".yui-start__connected")!;
    expect(choice.compareDocumentPosition(row)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});
