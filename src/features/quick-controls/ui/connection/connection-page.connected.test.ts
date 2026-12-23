// @vitest-environment jsdom
/**
 * connection-page.connected.test.ts — the Connection page once a chat server is set: the row naming
 * the connection, its live status line, the done line right after a connect, and the Next group.
 */
import { within } from "@testing-library/dom";
import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WebSocketClientState } from "../../../../io/chat/websocket/websocket-client";
import { setLocale } from "../../../../ui/i18n";
import { buildConnectionPage, fakeWebSocketPort, stubClipboard } from "../test-helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OC_URL = "http://127.0.0.1:18647";
const HM_URL = "http://127.0.0.1:8646";
const READY: WebSocketClientState = { kind: "ready", chat_id: "yui-1", base_url: HM_URL };
const READY_OC: WebSocketClientState = { kind: "ready", chat_id: "yui-1", base_url: OC_URL };
const readyAt = (backend_version?: string, base_url = HM_URL): WebSocketClientState => ({
  kind: "ready",
  chat_id: "yui-1",
  base_url,
  ...(backend_version === undefined ? {} : { backend_version }),
});
const SKILL =
  "https://raw.githubusercontent.com/yw0nam/YUI/v9.9.9/integrations/hermes/platform/yui/skills/yui-platform-install/SKILL.md";
const models = () => new Response(JSON.stringify({ data: [{ id: "m" }] }), { status: 200 });

const pages: { unmount(): void }[] = [];
function setup(
  server: { url: string; api?: string; model?: string; key?: string },
  fetchImpl: typeof globalThis.fetch = async () => models(),
  webSocket: WebSocketClientState = READY,
) {
  const port = fakeWebSocketPort(webSocket);
  const s = buildConnectionPage({
    fetch: fetchImpl,
    webSocketClient: port,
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
      .text(".yui-connected__group .yui-row__label")
      .concat(s.text(".yui-connected__group .yui-row__sub")),
    status: s.text(".yui-connected__group .yui-chat-status__text"),
    next: s.text(".yui-connected__next .yui-row__label"),
  });
  return { ...s, state, port };
}

describe("createConnectionPage — connected", () => {
  beforeEach(() => setLocale("en"));
  afterEach(() => {
    for (const page of pages.splice(0)) page.unmount();
    document.body.innerHTML = "";
  });

  it.each([
    [
      "a server no preset names",
      { url: "http://127.0.0.1:18789/v1", api: "chat_completions", model: "openclaw/main" },
      {
        row: ["127.0.0.1:18789", "openclaw/main at 127.0.0.1:18789"],
        status: [],
        next: ["Voice", "Controls", "Run an agent?"],
      },
    ],
    [
      "a socket agent",
      { url: HM_URL, api: "websocket", key: "k-1" },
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
        row: ["localhost:11434", "llama3 at localhost:11434"],
        status: [],
        next: ["Voice", "Controls", "Run an agent?"],
      },
    ],
  ])("on %s, a later visit names the connection with its status line and the Next rows", async (_, server, shown) => {
    const s = setup(server);

    s.entered();
    await s.settle();

    expect(s.state()).toEqual(shown);
    expect(s.shown(".yui-setup__choice")).toEqual([]);
    expect(s.text(".yui-connected__done")).toEqual([]);
  });

  it("the done line shows right after a connect until the page is entered again, then the status line", async () => {
    const s = setup({ url: "" }, undefined, { kind: "disconnected" });
    s.pick("OpenClaw");
    act(() => {
      fireEvent.change(s.el.querySelector("#yui-agent-gateway-key")!, {
        target: { value: "k-1" },
      });
    });
    s.click("Connect");
    s.port.emit({ kind: "connecting" });
    s.port.emit(READY_OC);
    await s.settle();
    expect(s.text(".yui-connected__done")).toEqual(["Connected. You can start talking now."]);
    expect(s.state().status).toEqual([]);

    s.entered();
    await s.settle();

    expect(s.text(".yui-connected__done")).toEqual([]);
    expect(s.state().status).toEqual(["Connected · yui-1"]);
  });

  it("Change on a ready OpenClaw socket shows its path with it picked above the row, and Set it by hand stays closed", () => {
    const s = setup({ url: OC_URL, api: "websocket", key: "k-1" }, undefined, READY_OC);

    s.click("Change");

    expect(s.hand().open).toBe(false);
    expect(s.text('.yui-setup__choice [role="radio"][aria-checked="true"]')).toEqual(["OpenClaw"]);
    expect(s.shown("#yui-agent-gateway-key")).toHaveLength(1);
    expect(s.text(".yui-connected__group .yui-row__label")).toEqual(["OpenClaw"]);
  });

  it.each<[string, (s: ReturnType<typeof setup>) => void]>([
    ["entering the page again", (s) => s.entered()],
    ["the panel's close", (s) => act(() => s.page.close())],
    ["Change pressed again", (s) => s.click("Change")],
  ])("after an agent's Change, %s closes row 1", (_, close) => {
    const s = setup({ url: OC_URL, api: "websocket", key: "k-1" }, undefined, READY_OC);
    s.click("Change");
    expect(s.shown(".yui-setup__choice")).toHaveLength(1);

    close(s);

    expect(s.shown(".yui-setup__choice")).toEqual([]);
    s.click("Change");
    expect(s.text('.yui-setup__choice [role="radio"][aria-checked="true"]')).toEqual(["OpenClaw"]);
  });

  it("Change on a server set by hand opens Set it by hand", () => {
    const s = setup({ url: "http://localhost:11434/v1", model: "llama3" });
    act(() => {
      s.hand().open = false;
    });

    s.click("Change");

    expect(s.hand().open).toBe(true);
    expect(s.shown(".yui-setup__choice")).toEqual([]);
  });

  it("Change on a ready socket agent shows its prompt row and no waiting line", () => {
    const s = setup({ url: HM_URL, api: "websocket", key: "k-1" });

    s.click("Change");

    expect(s.text('.yui-setup__choice [role="radio"][aria-checked="true"]')).toEqual([
      "Hermes Agent",
    ]);
    expect(s.text(".yui-agent__row .yui-row__label")).toEqual(["Let your agent set up its side"]);
    expect(s.shown(".yui-agent__wait")).toEqual([]);
  });

  it("Give her a voice opens the Voice page, and Ask asks her for the controls guide", () => {
    const s = setup({ url: OC_URL, api: "websocket", key: "k-1" }, undefined, READY_OC);

    s.click("Give her a voice");
    s.click("Ask");

    expect(s.openVoice).toHaveBeenCalledOnce();
    expect(s.onGuide).toHaveBeenCalledWith("controls", "How do I control YUI?");
  });

  it("Connect it shows the first row with nothing picked above the connected row", () => {
    const s = setup({ url: "http://localhost:8643/v1", api: "chat_completions", key: "k-1" });

    s.click("Connect it");

    expect(s.shown('.yui-setup__choice [role="radio"][aria-checked="true"]')).toEqual([]);
    const choice = s.el.querySelector(".yui-setup__choice")!;
    const row = s.el.querySelector(".yui-connected__group")!;
    expect(choice.compareDocumentPosition(row)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  describe("the release row", () => {
    /** The connected group's row labels and sub-lines, the Change row's included. */
    const group = (s: ReturnType<typeof setup>) => ({
      labels: s.text(".yui-connected__group .yui-row__label"),
      subs: s.text(".yui-connected__group .yui-row__sub"),
    });

    it("names the two releases and copies the setup prompt at the app's release, then follows the copy", async () => {
      const clip = stubClipboard();
      const s = setup({ url: HM_URL, api: "websocket", key: "k-1" }, undefined, readyAt("9.9.8"));

      expect(group(s)).toEqual({
        labels: ["Hermes Agent", "Hermes Agent's side is from 9.9.8. This app is 9.9.9."],
        subs: ["127.0.0.1:8646", "Paste the prompt to your agent to set its side to 9.9.9."],
      });
      expect(s.text(".yui-chat-status__text")).toEqual(["Connected · yui-1"]);
      s.click("Copy prompt");
      await s.settle();

      expect(clip.writes).toHaveLength(1);
      expect(clip.writes[0]).toContain(SKILL);
      expect(
        within(s.el.querySelector<HTMLElement>(".yui-connected__group")!).getByRole("button", {
          name: "Copied",
        }).textContent,
      ).toBe("Copied");
      expect(group(s).subs[1]).toBe("Paste it to your agent, then answer what it asks.");
    });

    it("shows the clipboard's refused text beside the row", async () => {
      const clip = stubClipboard();
      clip.refuse();
      const s = setup({ url: HM_URL, api: "websocket", key: "k-1" }, undefined, readyAt("9.9.8"));

      s.click("Copy prompt");
      await s.settle();

      expect(s.text(".yui-connected__group .yui-agent__copy-text")).toEqual([
        expect.stringContaining(SKILL),
      ]);
    });

    it("names updating YUI first when the backend's side is the newer one", () => {
      const s = setup({ url: HM_URL, api: "websocket", key: "k-1" }, undefined, readyAt("9.9.10"));

      expect(group(s).subs[1]).toBe(
        "Update YUI to 9.9.10, or paste the prompt to set its side to 9.9.9.",
      );
    });

    it("names the backend by its role, with no button, when no preset names its address", () => {
      const other = "http://127.0.0.1:9100";
      const s = setup(
        { url: other, api: "websocket", key: "k-1" },
        undefined,
        readyAt("9.9.8", other),
      );

      expect(group(s)).toEqual({
        labels: ["127.0.0.1:9100", "The backend's side is from 9.9.8. This app is 9.9.9."],
        subs: ["127.0.0.1:9100", "Install its side from YUI 9.9.9."],
      });
      expect(
        within(s.el.querySelector<HTMLElement>(".yui-connected__group")!).queryByRole("button", {
          name: "Copy prompt",
        }),
      ).toBeNull();
    });

    it("goes away when the connection is no longer WebSocket, whatever the WebSocket state holds", () => {
      const s = setup({ url: HM_URL, api: "websocket", key: "k-1" }, undefined, readyAt("9.9.8"));
      expect(group(s).labels).toHaveLength(2);

      act(() =>
        s.endpointsSettings.set({
          chat_base_url: "http://127.0.0.1:18789/v1",
          chat_api: "chat_completions",
          chat_model: "m",
        }),
      );

      expect(group(s).labels).toEqual(["127.0.0.1:18789"]);
    });

    it.each([
      ["9.9.9"],
      [undefined],
    ])("goes away when a later ready names %s, and the done line follows only a named release", (named) => {
      const s = setup({ url: HM_URL, api: "websocket", key: "k-1" }, undefined, readyAt("9.9.8"));
      expect(group(s).labels).toHaveLength(2);

      s.port.emit(readyAt(named));

      expect(group(s).labels).toEqual(["Hermes Agent"]);
      expect(s.text(".yui-connected__done")).toEqual(
        named === undefined ? [] : ["Hermes Agent's side is on 9.9.9 now."],
      );
    });

    it("shows the done line beside the status line when the socket comes back on the app's release after the page was entered", async () => {
      const s = setup({ url: HM_URL, api: "websocket", key: "k-1" }, undefined, readyAt("9.9.8"));
      s.entered();
      await s.settle();
      expect(group(s).labels).toHaveLength(2);

      s.port.emit({ kind: "reconnecting", delay_ms: 1000 });
      s.port.emit(readyAt("9.9.9"));

      expect(s.text(".yui-connected__done")).toEqual(["Hermes Agent's side is on 9.9.9 now."]);
      expect(s.text(".yui-chat-status__text")).toEqual(["Connected · yui-1"]);
      expect(group(s).labels).toEqual(["Hermes Agent"]);
    });
  });
});
