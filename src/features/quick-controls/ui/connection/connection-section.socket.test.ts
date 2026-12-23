// @vitest-environment jsdom
/**
 * connection-section.socket.test.ts — the path of an agent that connects over the WebSocket client: Copy
 * prompt copies a prompt with no key, then Connect stores the key the user pastes from the gateway
 * and the page waits for this attempt's socket.
 */
import { act, fireEvent } from "@testing-library/react";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSocketClientState } from "../../../../io/chat/websocket/websocket-client";
import { setLocale } from "../../../../ui/i18n";
import { buildConnection, fakeWebSocketPort, stubClipboard } from "../test-helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HM_URL = "http://127.0.0.1:8646";
const OC_URL = "http://127.0.0.1:18647";
const OLD_URL = "http://10.0.0.2:8646";
const SKILL = "integrations/hermes/platform/yui/skills/yui-platform-install/SKILL.md";
const OC_SKILL = "integrations/openclaw/skills/yui-openclaw-setup/SKILL.md";
const ready = (base_url: string): WebSocketClientState => ({
  kind: "ready",
  chat_id: "yui-1",
  base_url,
});
const WAITING = "Waiting for Hermes Agent on 127.0.0.1:8646…";
const REFUSED = "Hermes Agent refused this key.";
const PRINT_AGAIN = "Run the command above again and paste the key it prints.";

const pages: { unmount(): void }[] = [];
function build(
  o: {
    initial?: WebSocketClientState;
    port?: false;
    /** The socket reopens as the stores change, as the wiring does: each write reports `connecting`. */
    wired?: true;
    url?: string;
    api?: string;
    key?: string;
    fetch?: typeof globalThis.fetch;
  } = {},
) {
  const clip = stubClipboard();
  const port = fakeWebSocketPort(o.initial ?? { kind: "disconnected" });
  const s = buildConnection({
    fetch: o.fetch,
    webSocketClient: o.port === false ? undefined : port,
    stores: ({ endpointsSettings, chatKeySettings }) => {
      endpointsSettings.set({ chat_base_url: o.url ?? "", chat_api: o.api ?? "" });
      if (o.key) chatKeySettings.setApiKey(o.key);
    },
  });
  pages.push(s.page);
  if (o.wired) {
    s.endpointsSettings.subscribe(() => port.emit({ kind: "connecting" }));
    s.chatKeySettings.subscribe(() => port.emit({ kind: "connecting" }));
  }
  const copyPrompt = async () => {
    s.click("Copy prompt");
    await s.settle();
  };
  const connectWith = (value: string) => {
    expect(s.shown("#yui-agent-gateway-key")).toHaveLength(1);
    act(() => {
      fireEvent.change(s.el.querySelector("#yui-agent-gateway-key")!, { target: { value } });
    });
    s.click("Connect");
  };
  return { ...s, clip, port, copyPrompt, connectWith };
}

describe("createConnectionSection — the socket path", () => {
  beforeEach(() => setLocale("en"));
  afterEach(() => {
    for (const page of pages.splice(0)) page.unmount();
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("picking Hermes Agent shows the prompt row with its skill page and the key row with the key command", () => {
    const s = build();

    s.pick("Hermes Agent");

    expect(s.text(".yui-row__label, .yui-input-row__label")).toEqual([
      "1. Let Hermes Agent set up its side",
      "2. Paste the key",
    ]);
    expect(s.text(".yui-agent__cmd code")).toEqual(["hermes yui key"]);
    const steps = s.shown("a").find((a) => a.textContent === "Read the steps") as HTMLAnchorElement;
    expect(steps.href).toBe(`https://github.com/yw0nam/YUI/blob/v9.9.9/${SKILL}`);
  });

  it("picking OpenClaw shows its socket path on port 18647 with the key command", async () => {
    const s = build();

    s.pick("OpenClaw");

    expect(s.text(".yui-row__label, .yui-input-row__label")).toEqual([
      "1. Let OpenClaw set up its side",
      "2. Paste the key",
    ]);
    expect(s.text(".yui-agent__cmd code")).toEqual(["openclaw config get channels.yui.key"]);
    const steps = s.shown("a").find((a) => a.textContent === "Read the steps") as HTMLAnchorElement;
    expect(steps.href).toBe(`https://github.com/yw0nam/YUI/blob/v9.9.9/${OC_SKILL}`);

    await s.copyPrompt();

    expect(s.clip.writes).toEqual([
      `Connect my OpenClaw agent to YUI, the desktop character app I just installed, as its chat backend. Follow the setup skill at https://raw.githubusercontent.com/yw0nam/YUI/v9.9.9/${OC_SKILL}, run every check in it, and finish by telling me what to do in YUI. Use port 18647.`,
    ]);
    expect(s.endpointsSettings.get()).toMatchObject({ chat_api: "", chat_base_url: "" });
  });

  it.each([
    ["Hermes Agent", "http://192.168.1.5:8646", 8646],
    ["OpenClaw", "http://192.168.1.5:18647", 18647],
  ])("a WebSocket connection on another host keeps %s: its socket path, that host and its port", async (name, url, port) => {
    const s = build({ url, api: "websocket", key: "k-1", initial: { kind: "connecting" } });
    s.click("Change");

    expect(s.text('.yui-setup__choice [role="radio"][aria-checked="true"]')).toEqual([name]);
    expect(s.text(".yui-agent__wait-text")).toEqual([
      `Waiting for ${name} on 192.168.1.5:${port}…`,
    ]);

    await s.copyPrompt();

    expect(s.clip.writes[0]).toContain(`Use port ${port}.`);
    s.connectWith("k-2");

    expect(s.endpointsSettings.get()).toMatchObject({ chat_api: "websocket", chat_base_url: url });
    expect(s.chatKeySettings.get().apiKey).toBe("k-2");
  });

  it("Copy prompt copies a prompt with the port and no key, and writes nothing to the stores", async () => {
    const s = build();
    s.pick("Hermes Agent");

    await s.copyPrompt();

    expect(s.clip.writes).toEqual([
      `Connect my Hermes Agent to YUI, the desktop character app I just installed, as its chat backend. Follow the setup skill at https://raw.githubusercontent.com/yw0nam/YUI/v9.9.9/${SKILL}, run every check in it, and finish by telling me what to do in YUI. Use port 8646.`,
    ]);
    expect(s.endpointsSettings.get()).toMatchObject({ chat_api: "", chat_base_url: "" });
    expect(s.chatKeySettings.get().apiKey).toBe("");
    expect(s.shown(".yui-agent__wait")).toEqual([]);
  });

  it("Connect with a pasted key writes WebSocket, the address and exactly that key, and waits", () => {
    const s = build();
    s.pick("Hermes Agent");

    s.connectWith(" gw-key-1 ");

    expect(s.chatKeySettings.get().apiKey).toBe("gw-key-1");
    expect(s.endpointsSettings.get()).toMatchObject({
      chat_api: "websocket",
      chat_base_url: HM_URL,
    });
    expect(s.text(".yui-agent__wait")).toEqual([WAITING]);
  });

  it("Connect stores the key when another page redraws on the address write", () => {
    const s = build();
    // What the Persona page's redraw does on an endpoints change: a synchronous flush of the panel.
    s.endpointsSettings.subscribe(() => flushSync(() => {}));
    s.pick("Hermes Agent");

    s.connectWith(" gw-key-1 ");

    expect(s.chatKeySettings.get().apiKey).toBe("gw-key-1");
    expect(s.endpointsSettings.get()).toMatchObject({
      chat_api: "websocket",
      chat_base_url: HM_URL,
    });
  });

  it("with another server configured, picking OpenClaw on the socket path says connecting replaces it", () => {
    const s = build({ url: "http://localhost:11434/v1", key: "k-1" });

    s.click("Change");
    s.pick("OpenClaw");

    expect(s.text(".yui-agent__own")).toEqual([
      "Connecting replaces your current server with OpenClaw.",
    ]);
  });

  it("Connect with an empty field says to paste a key and writes nothing", () => {
    const s = build();
    s.pick("Hermes Agent");

    s.click("Connect");

    expect(s.text(".yui-check__err-text")).toEqual(["Paste a key first."]);
    expect(s.el.querySelector('.yui-check__err [data-icon="warn"]')?.getAttribute("width")).toBe(
      "18",
    );
    expect(s.endpointsSettings.get()).toMatchObject({ chat_api: "", chat_base_url: "" });
    expect(s.chatKeySettings.get().apiKey).toBe("");
  });

  it("a ready on the new address connects once, with the done line", () => {
    const s = build();
    s.pick("Hermes Agent");
    s.connectWith("gw-key-1");

    s.port.emit({ kind: "connecting" });
    s.port.emit(ready(HM_URL));
    s.port.emit({ kind: "reconnecting", delay_ms: 1000 });
    s.port.emit(ready(HM_URL));

    expect(s.onConnected).toHaveBeenCalledOnce();
    expect(s.text(".yui-connected__done")).toEqual(["Connected. You can start talking now."]);
    expect(s.text(".yui-connected__group .yui-row__label")).toEqual([
      "Hermes Agent",
      "What's next?",
    ]);
  });

  it("Change from a connected agent hides the done line and shows the choice row", () => {
    const s = build();
    s.pick("Hermes Agent");
    s.connectWith("gw-key-1");
    s.port.emit({ kind: "connecting" });
    s.port.emit(ready(HM_URL));
    expect(s.text(".yui-connected__done")).toEqual(["Connected. You can start talking now."]);

    s.click("Change");

    expect(s.text(".yui-connected__done")).toEqual([]);
    expect(s.shown(".yui-setup__choice")).toHaveLength(1);
  });

  it("Connect with the key already stored on a ready socket at that address shows connected with no wait", () => {
    const s = build({ url: HM_URL, api: "websocket", key: "k-1", initial: ready(HM_URL) });
    s.click("Change");

    s.connectWith("k-1");

    expect(s.chatKeySettings.get().apiKey).toBe("k-1");
    expect(s.port.reconnectNow).not.toHaveBeenCalled();
    expect(s.onConnected).not.toHaveBeenCalled();
    expect(s.shown(".yui-setup__choice")).toEqual([]);
    expect(s.shown(".yui-agent__wait")).toEqual([]);
    expect(s.text(".yui-connected__group .yui-row__label")).toEqual(["Hermes Agent"]);
  });

  it("after a 4401, Connect with the same key reconnects now and the ready that follows connects", () => {
    const s = build({
      url: HM_URL,
      api: "websocket",
      key: "k-1",
      initial: { kind: "failed", code: 4401 },
    });
    s.click("Change");

    s.connectWith("k-1");

    expect(s.port.reconnectNow).toHaveBeenCalledOnce();
    s.port.emit({ kind: "connecting" });
    s.port.emit(ready(HM_URL));
    expect(s.onConnected).toHaveBeenCalledOnce();
  });

  it("Connect with a changed key on the address in use connects on the ready after the write's connecting", () => {
    const s = build({
      url: HM_URL,
      api: "websocket",
      key: "k-old",
      initial: ready(HM_URL),
      wired: true,
    });
    s.click("Change");

    s.connectWith("k-new");

    expect(s.chatKeySettings.get().apiKey).toBe("k-new");
    expect(s.text(".yui-agent__wait")).toEqual([WAITING]);
    s.port.emit(ready(HM_URL));
    expect(s.onConnected).toHaveBeenCalledOnce();
  });

  it("a ready left from the previous key does not complete the new wait; one after a fresh attempt does", () => {
    const s = build({
      url: HM_URL,
      api: "websocket",
      key: "k-old",
      initial: { kind: "reconnecting", delay_ms: 1000 },
    });
    s.click("Change");
    s.connectWith("k-new");

    s.port.emit(ready(HM_URL));
    expect(s.text(".yui-agent__wait")).toEqual([WAITING]);
    expect(s.onConnected).not.toHaveBeenCalled();

    s.port.emit({ kind: "connecting" });
    s.port.emit(ready(HM_URL));
    expect(s.onConnected).toHaveBeenCalledOnce();
  });

  it("the old socket's reconnecting and then ready on the old address during a new setup completes nothing", () => {
    const s = build({
      url: "http://localhost:8643/v1",
      key: "AIza-1",
      initial: ready(OLD_URL),
    });
    s.click("Change");
    s.pick("Hermes Agent");
    s.connectWith("gw-key-1");

    s.port.emit({ kind: "reconnecting", delay_ms: 2000 });
    s.port.emit(ready(OLD_URL));

    expect(s.text(".yui-agent__wait")).toEqual([WAITING]);
    expect(s.onConnected).not.toHaveBeenCalled();
  });

  it("a refused key (4401) says the gateway refused it and to print it again, with no Copy prompt or Reconnect", () => {
    const s = build();
    s.pick("Hermes Agent");
    s.connectWith("wrong-key");

    s.port.emit({ kind: "failed", code: 4401 });

    expect(s.text(".yui-check__err-text")).toEqual([REFUSED]);
    expect(s.text(".yui-check__err-help")).toEqual([PRINT_AGAIN]);
    expect(s.el.querySelector('.yui-check__err [data-icon="warn"]')?.getAttribute("width")).toBe(
      "18",
    );
    expect(s.shown(".yui-check__err button")).toEqual([]);
  });

  it("after a minute the dot stops and the line says what to check, with Copy for your agent and Try again", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const s = build();
    s.pick("Hermes Agent");
    s.connectWith("gw-key-1");

    await act(() => vi.advanceTimersByTimeAsync(59_999));
    expect(s.shown(".yui-check__dot.is-still")).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(1));

    expect(s.shown(".yui-agent__wait .yui-check__dot.is-still")).toHaveLength(1);
    expect(s.text(".yui-agent__wait-text")).toEqual([
      "Hermes Agent has not answered on 127.0.0.1:8646 yet.",
      "Check that the agent's gateway was restarted after the setup.",
    ]);
    s.click("Copy for your agent");
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(s.clip.writes[0]).toContain("port 8646");
    expect(s.clip.writes[0]).toContain(
      `https://raw.githubusercontent.com/yw0nam/YUI/v9.9.9/${SKILL}`,
    );

    s.click("Try again");
    expect(s.port.reconnectNow).toHaveBeenCalledOnce();
    expect(s.text(".yui-agent__wait-text")).toEqual([WAITING]);

    s.port.emit({ kind: "connecting" });
    s.port.emit(ready(HM_URL));
    expect(s.onConnected).toHaveBeenCalledOnce();
  });

  it("a ready after the page's teardown connects nothing", () => {
    const s = build();
    s.pick("Hermes Agent");
    s.connectWith("gw-key-1");

    s.page.unmount();
    s.port.emit({ kind: "connecting" });
    s.port.emit(ready(HM_URL));

    expect(s.onConnected).not.toHaveBeenCalled();
  });

  it("with no socket port, Connect writes the connection and says it connects once her window is open", () => {
    const s = build({ port: false });
    s.pick("Hermes Agent");

    s.connectWith("gw-key-1");

    expect(s.endpointsSettings.get()).toMatchObject({
      chat_api: "websocket",
      chat_base_url: HM_URL,
    });
    expect(s.text(".yui-connected__group .yui-chat-status__text")).toEqual([
      "She connects to Hermes Agent once her window is open.",
    ]);
    expect(s.shown(".yui-setup__choice")).toEqual([]);
  });

  it("Change on an agent whose socket is not ready shows it picked with the waiting line", () => {
    const s = build({
      url: HM_URL,
      api: "websocket",
      key: "k-1",
      initial: { kind: "reconnecting", delay_ms: 2000 },
    });
    s.click("Change");

    expect(s.text('.yui-setup__choice [role="radio"][aria-checked="true"]')).toEqual([
      "Hermes Agent",
    ]);
    expect(s.text(".yui-agent__wait-text")).toEqual([WAITING]);
  });

  it.each([
    "http://192.168.1.5:9000",
    "not a url",
  ])("a WebSocket address no preset names (%s) picks no agent and counts as none", (url) => {
    const s = build({
      url,
      api: "websocket",
      key: "k-1",
      initial: { kind: "connecting" },
    });
    s.click("Change");

    expect(s.text('.yui-setup__choice [role="radio"][aria-checked="true"]')).toEqual([]);
    expect(s.shown(".yui-agent__wait")).toEqual([]);

    s.pick("Hermes Agent");
    s.connectWith("k-2");

    expect(s.endpointsSettings.get().chat_base_url).toBe(HM_URL);
    expect(s.chatKeySettings.get().apiKey).toBe("k-2");
    expect(s.text(".yui-agent__wait-text")).toEqual([WAITING]);
  });

  it("the old socket's refusal does not show as this attempt's once Connect changed the address", () => {
    const s = build({
      url: "http://localhost:8643/v1",
      key: "AIza-1",
      initial: { kind: "failed", code: 4401 },
    });
    s.click("Change");
    s.pick("Hermes Agent");
    s.connectWith("gw-key-1");

    expect(s.endpointsSettings.get().chat_base_url).toBe(HM_URL);
    expect(s.text(".yui-check__err-text")).toEqual([]);
    expect(s.text(".yui-agent__wait-text")).toEqual([WAITING]);
  });

  it("an OpenClaw connect made while a Hermes attempt waits drops that attempt, so a late ready connects nothing", () => {
    const s = build();
    s.pick("Hermes Agent");
    s.connectWith("gw-key-1");
    s.pick("OpenClaw");
    s.connectWith("gw-key-2");

    s.port.emit({ kind: "connecting" });
    s.port.emit(ready(HM_URL));
    s.port.emit(ready(OC_URL));

    expect(s.onConnected).toHaveBeenCalledOnce();
    expect(s.endpointsSettings.get()).toMatchObject({
      chat_api: "websocket",
      chat_base_url: OC_URL,
    });
    expect(s.text(".yui-connected__group .yui-row__label")).toEqual(["OpenClaw", "What's next?"]);
    expect(s.text(".yui-connected__done")).toEqual(["Connected. You can start talking now."]);
  });

  it("when the clipboard refuses, Copy for your agent shows its text", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const s = build();
    s.pick("Hermes Agent");
    s.connectWith("gw-key-1");
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    s.clip.refuse();

    s.click("Copy for your agent");
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(s.text(".yui-agent__wait ~ .yui-agent__copy-text")).toEqual([
      expect.stringContaining("port 8646"),
    ]);
  });

  it("WebSocket with no address draws no waiting line, and Connect writes the preset's address with the pasted key", () => {
    const s = build({ api: "websocket" });
    s.pick("Hermes Agent");

    expect(s.shown(".yui-agent__wait")).toEqual([]);
    s.connectWith("gw-key-1");

    expect(s.endpointsSettings.get()).toMatchObject({
      chat_api: "websocket",
      chat_base_url: HM_URL,
    });
    expect(s.chatKeySettings.get().apiKey).toBe("gw-key-1");
    expect(s.text(".yui-agent__wait")).toEqual([WAITING]);
  });
});
