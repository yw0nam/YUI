// @vitest-environment jsdom
/**
 * connection-section.connected.test.ts — the connection once a chat server is set: the row naming it
 * with its live status, the done line and what is next right after a connect, and the release row.
 */
import { within } from "@testing-library/dom";
import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WebSocketClientState } from "../../../../io/chat/websocket/websocket-client";
import { setLocale } from "../../../../ui/i18n";
import { buildConnection, fakeWebSocketPort, stubClipboard } from "../test-helpers";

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
  const s = buildConnection({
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
  /** The connection's name, its status, and the rows under it. */
  const state = () => ({
    row: s.text(".yui-connected__group .yui-row__label"),
    status: s.text(".yui-connected__group .yui-chat-status__text"),
  });
  return { ...s, state, port };
}

describe("createConnectionSection — connected", () => {
  beforeEach(() => setLocale("en"));
  afterEach(() => {
    for (const page of pages.splice(0)) page.unmount();
    document.body.innerHTML = "";
  });

  it.each([
    [
      "a server no preset names",
      { url: "http://127.0.0.1:18789/v1", api: "chat_completions", model: "openclaw/main" },
      { row: ["Your server"], status: ["Connected · 127.0.0.1:18789 · openclaw/main"] },
    ],
    [
      "a socket agent",
      { url: HM_URL, api: "websocket", key: "k-1" },
      { row: ["Hermes Agent"], status: ["Connected · 127.0.0.1:8646"] },
    ],
    [
      "another server",
      { url: "http://localhost:11434/v1", model: "llama3" },
      { row: ["Your server"], status: ["Connected · localhost:11434 · llama3"] },
    ],
  ])("on %s, a later visit names the connection with its status alone", async (_, server, shown) => {
    const s = setup(server);

    s.entered();
    await s.settle();

    expect(s.state()).toEqual(shown);
    expect(s.shown(".yui-setup__choice")).toEqual([]);
    expect(s.text(".yui-connected__done")).toEqual([]);
  });

  it("the done line and what is next show right after a connect until the tab is entered again", async () => {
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
    expect(s.state()).toEqual({
      row: ["OpenClaw", "What's next?"],
      status: ["Connected · 127.0.0.1:18647"],
    });

    s.entered();
    await s.settle();

    expect(s.text(".yui-connected__done")).toEqual([]);
    expect(s.state()).toEqual({ row: ["OpenClaw"], status: ["Connected · 127.0.0.1:18647"] });
  });

  it("Change on a ready OpenClaw socket shows its path with it picked above the row, and Advanced stays closed", () => {
    const s = setup({ url: OC_URL, api: "websocket", key: "k-1" }, undefined, READY_OC);

    s.click("Change");

    expect(s.hand().open).toBe(false);
    expect(s.text('.yui-setup__choice [role="radio"][aria-checked="true"]')).toEqual(["OpenClaw"]);
    expect(s.shown("#yui-agent-gateway-key")).toHaveLength(1);
    expect(s.text(".yui-connected__group .yui-row__label")).toEqual(["OpenClaw"]);
  });

  it.each<[string, (s: ReturnType<typeof setup>) => void]>([
    ["entering the tab again", (s) => s.entered()],
    ["the panel's close", (s) => act(() => s.page.close())],
    ["Keep this one", (s) => s.click("Keep this one")],
  ])("after an agent's Change, %s closes the card", (_, close) => {
    const s = setup({ url: OC_URL, api: "websocket", key: "k-1" }, undefined, READY_OC);
    s.click("Change");
    expect(s.shown(".yui-setup__choice")).toHaveLength(1);

    close(s);

    expect(s.shown(".yui-setup__choice")).toEqual([]);
    s.click("Change");
    expect(s.text('.yui-setup__choice [role="radio"][aria-checked="true"]')).toEqual(["OpenClaw"]);
  });

  it("Change on a server set by hand shows No agent yet picked, filled with that server", () => {
    const s = setup({ url: "http://localhost:11434/v1", model: "llama3", key: "k-1" });

    s.click("Change");

    expect(s.text('.yui-setup__choice [role="radio"][aria-checked="true"]')).toEqual([
      "No agent yet",
    ]);
    expect(
      (s.shown(".yui-start__form input") as HTMLInputElement[]).map((input) => input.value),
    ).toEqual(["http://localhost:11434/v1", "k-1"]);
    const choice = s.el.querySelector(".yui-setup__choice")!;
    const row = s.el.querySelector(".yui-connected__group")!;
    expect(choice.compareDocumentPosition(row)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("Change on a ready socket agent shows its prompt row and no waiting line", () => {
    const s = setup({ url: HM_URL, api: "websocket", key: "k-1" });

    s.click("Change");

    expect(s.text('.yui-setup__choice [role="radio"][aria-checked="true"]')).toEqual([
      "Hermes Agent",
    ]);
    expect(s.text(".yui-agent__row .yui-row__label")).toEqual([
      "1. Let Hermes Agent set up its side",
    ]);
    expect(s.shown(".yui-agent__wait")).toEqual([]);
  });

  it("right after a connect, Give her a voice opens the Voice tab and Talk to her her input", () => {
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

    s.click("Give her a voice");
    s.click("Talk to her");

    expect(s.openVoice).toHaveBeenCalledOnce();
    expect(s.onTalk).toHaveBeenCalledOnce();
  });

  describe("the release row", () => {
    /** The row's title, and once opened its line and sub-line. */
    const release = (s: ReturnType<typeof setup>) => {
      const row = s.el.querySelector<HTMLDetailsElement>(".yui-connected__group details");
      if (!row) return null;
      act(() => {
        row.open = true;
      });
      return {
        title: row.querySelector("summary")!.textContent,
        labels: s.text(".yui-connected__group details .yui-row > .yui-row__main .yui-row__label"),
        subs: s.text(".yui-connected__group details .yui-row__sub"),
      };
    };

    it("names the two releases and copies the setup prompt at the app's release, then follows the copy", async () => {
      const clip = stubClipboard();
      const s = setup({ url: HM_URL, api: "websocket", key: "k-1" }, undefined, readyAt("9.9.8"));

      expect(release(s)).toEqual({
        title: "The versions differ",
        labels: ["Hermes Agent's YUI plugin is 9.9.8. This app is 9.9.9."],
        subs: ["Paste this prompt into your agent to update the plugin to 9.9.9."],
      });
      expect(s.text(".yui-chat-status__text")).toEqual(["Connected · 127.0.0.1:8646"]);
      s.click("Copy prompt");
      await s.settle();

      expect(clip.writes).toHaveLength(1);
      expect(clip.writes[0]).toContain(SKILL);
      expect(
        within(s.el.querySelector<HTMLElement>(".yui-connected__group")!).getByRole("button", {
          name: "Copied",
        }).textContent,
      ).toBe("Copied");
      expect(release(s)?.subs).toEqual(["Paste this into your agent, then answer what it asks."]);
    });

    it("shows the clipboard's refused text beside the row", async () => {
      const clip = stubClipboard();
      clip.refuse();
      const s = setup({ url: HM_URL, api: "websocket", key: "k-1" }, undefined, readyAt("9.9.8"));

      release(s);
      s.click("Copy prompt");
      await s.settle();

      expect(s.text(".yui-connected__group .yui-agent__copy-text")).toEqual([
        expect.stringContaining(SKILL),
      ]);
    });

    it("names updating YUI first when the backend's side is the newer one", () => {
      const s = setup({ url: HM_URL, api: "websocket", key: "k-1" }, undefined, readyAt("9.9.10"));

      expect(release(s)?.subs).toEqual([
        "Update YUI to 9.9.10, or paste this prompt into your agent to change the plugin to 9.9.9.",
      ]);
    });

    it("names the backend by its role, with no button, when no preset names its address", () => {
      const other = "http://127.0.0.1:9100";
      const s = setup(
        { url: other, api: "websocket", key: "k-1" },
        undefined,
        readyAt("9.9.8", other),
      );

      expect(release(s)).toEqual({
        title: "The versions differ",
        labels: ["The backend's YUI integration is 9.9.8. This app is 9.9.9."],
        subs: ["Install the YUI 9.9.9 integration on the backend."],
      });
      expect(s.text(".yui-connected__group button")).toEqual(["Change"]);
    });

    it("goes away when the connection is no longer WebSocket, whatever the WebSocket state holds", () => {
      const s = setup({ url: HM_URL, api: "websocket", key: "k-1" }, undefined, readyAt("9.9.8"));
      expect(release(s)).not.toBeNull();

      act(() =>
        s.endpointsSettings.set({
          chat_base_url: "http://127.0.0.1:18789/v1",
          chat_api: "chat_completions",
          chat_model: "m",
        }),
      );

      expect(release(s)).toBeNull();
    });

    it.each([
      ["9.9.9"],
      [undefined],
    ])("goes away when a later ready names %s, and the done line follows only a named release", (named) => {
      const s = setup({ url: HM_URL, api: "websocket", key: "k-1" }, undefined, readyAt("9.9.8"));
      expect(release(s)).not.toBeNull();

      s.port.emit(readyAt(named));

      expect(release(s)).toBeNull();
      expect(s.text(".yui-connected__done")).toEqual(
        named === undefined ? [] : ["Hermes Agent's YUI plugin is now 9.9.9."],
      );
    });

    it("shows the done line beside the status line when the socket comes back on the app's release after the page was entered", async () => {
      const s = setup({ url: HM_URL, api: "websocket", key: "k-1" }, undefined, readyAt("9.9.8"));
      s.entered();
      await s.settle();
      expect(release(s)).not.toBeNull();

      s.port.emit({ kind: "reconnecting", delay_ms: 1000 });
      s.port.emit(readyAt("9.9.9"));

      expect(s.text(".yui-connected__done")).toEqual(["Hermes Agent's YUI plugin is now 9.9.9."]);
      expect(s.text(".yui-chat-status__text")).toEqual(["Connected · 127.0.0.1:8646"]);
      expect(release(s)).toBeNull();
    });
  });
});
