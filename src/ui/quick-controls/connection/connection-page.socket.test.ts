// @vitest-environment jsdom
/**
 * connection-page.socket.test.ts — the path of an agent that connects over the push socket: Copy
 * prompt writes the connection and its key, then the page waits for this attempt's socket.
 */
import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PushSocketState } from "../../../io/chat/push/push-socket";
import { setLocale } from "../../i18n";
import { buildConnectionPage, fakePushPort, stubClipboard } from "../test-helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HM_URL = "http://127.0.0.1:8646";
const OLD_URL = "http://10.0.0.2:8646";
const SKILL = "integrations/hermes/platform/yui/skills/yui-platform-install/SKILL.md";
const ready = (base_url: string): PushSocketState => ({
  kind: "ready",
  chat_id: "yui-1",
  base_url,
});
const WAITING = "Waiting for Hermes Agent on 127.0.0.1:8646…";

const pages: { unmount(): void }[] = [];
function build(
  o: {
    initial?: PushSocketState;
    port?: false;
    url?: string;
    api?: string;
    key?: string;
    fetch?: typeof globalThis.fetch;
  } = {},
) {
  const clip = stubClipboard();
  const port = fakePushPort(o.initial ?? { kind: "disconnected" });
  const s = buildConnectionPage({
    fetch: o.fetch,
    pushSocket: o.port === false ? undefined : port,
    stores: ({ endpointsSettings, chatKeySettings }) => {
      endpointsSettings.set({ chat_base_url: o.url ?? "", chat_api: o.api ?? "" });
      if (o.key) chatKeySettings.setApiKey(o.key);
    },
  });
  pages.push(s.page);
  const copyPrompt = async () => {
    s.click("Copy prompt");
    await s.settle();
  };
  return { ...s, clip, port, copyPrompt };
}

describe("createConnectionPage — the socket path", () => {
  beforeEach(() => setLocale("en"));
  afterEach(() => {
    for (const page of pages.splice(0)) page.unmount();
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("picking Hermes Agent shows the prompt row with its skill page and no token row", () => {
    const s = build();

    s.pick("Hermes Agent");

    expect(s.text(".yui-row__label, .yui-input-row__label")).toEqual([
      "Which agent?",
      "Let your agent set up its side",
    ]);
    const steps = s.shown("a").find((a) => a.textContent === "Read the steps") as HTMLAnchorElement;
    expect(steps.href).toBe(`https://github.com/yw0nam/YUI/blob/v9.9.9/${SKILL}`);
  });

  it("Copy prompt writes push, the address and a new key, copies the prompt that carries it, and waits", async () => {
    const s = build();
    s.pick("Hermes Agent");

    await s.copyPrompt();

    const key = s.chatKeySettings.get().apiKey;
    expect(key).toMatch(/^[0-9a-f]{48}$/);
    expect(s.endpointsSettings.get()).toMatchObject({ chat_api: "push", chat_base_url: HM_URL });
    expect(s.clip.writes).toEqual([
      `Connect my Hermes Agent to YUI, the desktop character app I just installed, as its chat backend. Follow the setup skill at https://raw.githubusercontent.com/yw0nam/YUI/v9.9.9/${SKILL}, run every check in it, and finish by telling me what to do in YUI. Use port 8646 and this key: ${key}.`,
    ]);
    expect(s.text(".yui-start__wait")).toEqual([WAITING]);
  });

  it.each([
    ["push on its address", true, { url: HM_URL, api: "push", key: "k-old" }],
    ["push set by hand on another address", true, { url: OLD_URL, api: "push", key: "k-old" }],
    ["another protocol on its address", false, { url: HM_URL, api: "responses", key: "k-old" }],
  ])("Copy prompt with %s stored keeps the key: %s", async (_, kept, stored) => {
    const s = build({ ...stored, initial: { kind: "connecting" } });
    if (s.shown('.yui-start__choice [role="radio"][aria-checked="true"]').length === 0) {
      if (s.shown(".yui-start__choice").length === 0) s.click("Connect it");
      s.pick("Hermes Agent");
    }

    await s.copyPrompt();

    expect(s.chatKeySettings.get().apiKey === "k-old").toBe(kept);
    expect(s.clip.writes[0]).toContain(`this key: ${s.chatKeySettings.get().apiKey}.`);
  });

  it("a ready on the new address connects once, with the done line", async () => {
    const s = build();
    s.pick("Hermes Agent");
    await s.copyPrompt();

    s.port.emit({ kind: "connecting" });
    s.port.emit(ready(HM_URL));
    s.port.emit({ kind: "reconnecting", delay_ms: 1000 });
    s.port.emit(ready(HM_URL));

    expect(s.onConnected).toHaveBeenCalledOnce();
    expect(s.text(".yui-start__done")).toEqual(["Connected. You can start talking now."]);
    expect(s.text(".yui-start__connected .yui-row__label")).toEqual(["Hermes Agent"]);
  });

  it("a ready left from the previous key does not complete the new wait; one after a fresh attempt does", async () => {
    const s = build({
      url: HM_URL,
      api: "push",
      initial: { kind: "reconnecting", delay_ms: 1000 },
    });
    await s.copyPrompt();

    s.port.emit(ready(HM_URL));
    expect(s.text(".yui-start__wait")).toEqual([WAITING]);
    expect(s.onConnected).not.toHaveBeenCalled();

    s.port.emit({ kind: "connecting" });
    s.port.emit(ready(HM_URL));
    expect(s.onConnected).toHaveBeenCalledOnce();
  });

  it("the old socket's reconnecting and then ready on the old address during a new setup completes nothing", async () => {
    const s = build({
      url: "https://generativelanguage.googleapis.com/v1beta/openai",
      key: "AIza-1",
      initial: ready(OLD_URL),
    });
    s.click("Connect it");
    s.pick("Hermes Agent");
    await s.copyPrompt();

    s.port.emit({ kind: "reconnecting", delay_ms: 2000 });
    s.port.emit(ready(OLD_URL));

    expect(s.text(".yui-start__wait")).toEqual([WAITING]);
    expect(s.onConnected).not.toHaveBeenCalled();
  });

  it("a refused key (4401) says the agent has another key, with Copy prompt and Reconnect", async () => {
    const s = build();
    s.pick("Hermes Agent");
    await s.copyPrompt();

    s.port.emit({ kind: "failed", code: 4401 });

    expect(s.text(".yui-start__err-text")).toEqual([
      "Hermes Agent was set up with a different key. Copy the prompt again and give it to your agent.",
    ]);
    expect(s.text(".yui-start__err button")).toEqual(["Copy prompt", "Reconnect"]);
    s.click("Reconnect");
    expect(s.port.reconnectNow).toHaveBeenCalledOnce();
  });

  it("after a minute the dot stops and the line says what to check, with Copy for your agent and Try again", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const s = build();
    s.pick("Hermes Agent");
    s.click("Copy prompt");
    await act(() => vi.advanceTimersByTimeAsync(0));

    await act(() => vi.advanceTimersByTimeAsync(59_999));
    expect(s.shown(".yui-start__dot.is-still")).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(1));

    expect(s.shown(".yui-start__wait .yui-start__dot.is-still")).toHaveLength(1);
    expect(s.text(".yui-start__wait-text")).toEqual([
      "Hermes Agent has not answered on 127.0.0.1:8646 yet.",
      "Check that the agent's gateway was restarted after the setup.",
    ]);
    s.click("Copy for your agent");
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(s.clip.writes[1]).toContain("port 8646");
    expect(s.clip.writes[1]).toContain(
      `https://raw.githubusercontent.com/yw0nam/YUI/v9.9.9/${SKILL}`,
    );

    s.click("Try again");
    expect(s.port.reconnectNow).toHaveBeenCalledOnce();
    expect(s.text(".yui-start__wait-text")).toEqual([WAITING]);

    s.port.emit({ kind: "connecting" });
    s.port.emit(ready(HM_URL));
    expect(s.onConnected).toHaveBeenCalledOnce();
  });

  it("a ready after the page's teardown connects nothing", async () => {
    const s = build();
    s.pick("Hermes Agent");
    await s.copyPrompt();

    s.page.unmount();
    s.port.emit({ kind: "connecting" });
    s.port.emit(ready(HM_URL));

    expect(s.onConnected).not.toHaveBeenCalled();
  });

  it("with no socket port, Copy prompt writes the connection and says it connects once her window is open", async () => {
    const s = build({ port: false });
    s.pick("Hermes Agent");

    await s.copyPrompt();

    expect(s.endpointsSettings.get()).toMatchObject({ chat_api: "push", chat_base_url: HM_URL });
    expect(s.text(".yui-start__wait-text")).toEqual([
      "She connects to Hermes Agent once her window is open.",
    ]);
    expect(s.shown(".yui-start__wait .yui-start__dot")).toEqual([]);
  });

  it("entering with push set and its socket not ready shows Hermes Agent picked with the waiting line", () => {
    const s = build({
      url: HM_URL,
      api: "push",
      key: "k-1",
      initial: { kind: "reconnecting", delay_ms: 2000 },
    });

    expect(s.text('[role="radio"][aria-checked="true"]')).toEqual(["Hermes Agent"]);
    expect(s.text(".yui-start__wait-text")).toEqual([WAITING]);
  });

  it("a push connection set by hand on another host names that host, and Copy prompt keeps its address and port", async () => {
    const s = build({
      url: "http://192.168.1.5:9000",
      api: "push",
      key: "k-1",
      initial: { kind: "connecting" },
    });

    expect(s.text(".yui-start__wait-text")).toEqual([
      "Waiting for Hermes Agent on 192.168.1.5:9000…",
    ]);
    await s.copyPrompt();

    expect(s.endpointsSettings.get().chat_base_url).toBe("http://192.168.1.5:9000");
    expect(s.clip.writes[0]).toContain("Use port 9000 and this key: k-1.");
    expect(s.text(".yui-start__wait-text")).toEqual([
      "Waiting for Hermes Agent on 192.168.1.5:9000…",
    ]);
  });

  it("the old socket's refusal does not show as this attempt's once Copy prompt changed the address", async () => {
    const s = build({
      url: "https://generativelanguage.googleapis.com/v1beta/openai",
      key: "AIza-1",
      initial: { kind: "failed", code: 4401 },
    });
    s.click("Connect it");
    s.pick("Hermes Agent");
    await s.copyPrompt();

    expect(s.endpointsSettings.get().chat_base_url).toBe(HM_URL);
    expect(s.text(".yui-start__err-text")).toEqual([]);
    expect(s.text(".yui-start__wait-text")).toEqual([WAITING]);
  });

  it("a token connect made while a socket attempt waits drops that attempt, so a late ready connects nothing", async () => {
    const s = build({
      fetch: async () =>
        new Response('{"error":{"message":"model: Invalid input"}}', { status: 400 }),
    });
    s.pick("Hermes Agent");
    await s.copyPrompt();
    s.pick("OpenClaw");
    act(() => {
      fireEvent.change(s.el.querySelector("#yui-start-gateway-token")!, {
        target: { value: "tok-1" },
      });
    });
    s.click("Connect");
    await s.settle();

    s.port.emit({ kind: "connecting" });
    s.port.emit(ready(HM_URL));

    expect(s.onConnected).toHaveBeenCalledOnce();
    expect(s.text(".yui-start__connected .yui-row__label")).toEqual(["OpenClaw"]);
    expect(s.text(".yui-start__done")).toEqual(["Connected. You can start talking now."]);
  });

  it("when the clipboard refuses, the key-differs line's Copy prompt shows the prompt as text", async () => {
    const s = build();
    s.pick("Hermes Agent");
    await s.copyPrompt();
    s.port.emit({ kind: "failed", code: 4401 });
    s.clip.refuse();

    act(() =>
      (
        s
          .shown(".yui-start__err button")
          .find((b) => b.textContent === "Copy prompt") as HTMLButtonElement
      ).click(),
    );
    await s.settle();

    expect(
      s.text(".yui-start__err ~ .yui-start__copy-text, .yui-start__err .yui-start__copy-text"),
    ).toEqual([expect.stringContaining(`this key: ${s.chatKeySettings.get().apiKey}.`)]);
  });

  it("when the clipboard refuses, Copy for your agent shows its text", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const s = build();
    s.pick("Hermes Agent");
    s.click("Copy prompt");
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    s.clip.refuse();

    s.click("Copy for your agent");
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(s.text(".yui-start__wait ~ .yui-start__copy-text")).toEqual([
      expect.stringContaining("port 8646"),
    ]);
  });

  it("Copy prompt that changes nothing on a ready socket copies the prompt, closes row 1 and connects nothing", async () => {
    const s = build({ url: HM_URL, api: "push", key: "k-1", initial: ready(HM_URL) });
    s.click("Change");

    await s.copyPrompt();

    expect(s.chatKeySettings.get().apiKey).toBe("k-1");
    expect(s.clip.writes).toEqual([expect.stringContaining("this key: k-1.")]);
    expect(s.onConnected).not.toHaveBeenCalled();
    expect(s.text(".yui-start__done")).toEqual([]);
    expect(s.shown(".yui-start__choice")).toEqual([]);
    expect(s.text(".yui-start__connected .yui-row__label")).toEqual(["Hermes Agent"]);
  });

  it("push with no address draws no waiting line, and Copy prompt writes the preset's address with a key", async () => {
    const s = build({ api: "push" });
    s.pick("Hermes Agent");

    expect(s.shown(".yui-start__wait")).toEqual([]);
    await s.copyPrompt();

    expect(s.endpointsSettings.get()).toMatchObject({ chat_api: "push", chat_base_url: HM_URL });
    expect(s.clip.writes).toEqual([
      expect.stringContaining(`Use port 8646 and this key: ${s.chatKeySettings.get().apiKey}.`),
    ]);
    expect(s.text(".yui-start__wait")).toEqual([WAITING]);
  });

  it("a push address that does not parse counts as none: no waiting line, and Copy prompt writes the preset's address", async () => {
    const s = build({ url: "not a url", api: "push", key: "k-1", initial: { kind: "connecting" } });

    expect(s.shown(".yui-start__wait")).toEqual([]);
    await s.copyPrompt();

    expect(s.endpointsSettings.get().chat_base_url).toBe(HM_URL);
    expect(s.clip.writes).toEqual([expect.stringContaining("Use port 8646 and this key: ")]);
    expect(s.text(".yui-start__wait")).toEqual([WAITING]);
  });

  it("Copy prompt that changes nothing on a ready socket keeps row 1 open with the prompt as text when the clipboard refuses", async () => {
    const s = build({ url: HM_URL, api: "push", key: "k-1", initial: ready(HM_URL) });
    s.clip.refuse();
    s.click("Change");

    await s.copyPrompt();

    expect(s.shown(".yui-start__choice")).toHaveLength(1);
    expect(s.text(".yui-start__copy-text")).toEqual([expect.stringContaining("this key: k-1.")]);
    expect(s.onConnected).not.toHaveBeenCalled();
  });

  /** A clipboard whose write answers when the test says so; `answer` is unset until a write began. */
  function handClipboard() {
    const pending: { answer?: () => void } = {};
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: () =>
          new Promise<void>((resolve) => {
            pending.answer = resolve;
          }),
      },
    });
    return pending;
  }

  it("a new address's socket that is ready before the copy answers connects once", async () => {
    const s = build();
    const clip = handClipboard();
    s.pick("Hermes Agent");
    s.click("Copy prompt");

    s.port.emit({ kind: "connecting" });
    s.port.emit(ready(HM_URL));
    clip.answer?.();
    await s.settle();

    expect(s.onConnected).toHaveBeenCalledOnce();
    expect(s.text(".yui-start__connected .yui-row__label")).toEqual(["Hermes Agent"]);
  });

  it("a key-only change whose socket reconnects before the copy answers counts the ready after it", async () => {
    const s = build({
      url: HM_URL,
      api: "push",
      initial: { kind: "reconnecting", delay_ms: 1000 },
    });
    const clip = handClipboard();
    s.click("Copy prompt");

    s.port.emit({ kind: "connecting" });
    clip.answer?.();
    await s.settle();
    s.port.emit(ready(HM_URL));

    expect(s.onConnected).toHaveBeenCalledOnce();
    expect(s.text(".yui-start__connected .yui-row__label")).toEqual(["Hermes Agent"]);
  });

  it("a copy that never answers still waits from the write and connects on this attempt's ready", async () => {
    const s = build();
    handClipboard();
    s.pick("Hermes Agent");
    s.click("Copy prompt");

    s.port.emit({ kind: "connecting" });
    s.port.emit(ready(HM_URL));

    expect(s.onConnected).toHaveBeenCalledOnce();
    expect(s.text(".yui-start__connected .yui-row__label")).toEqual(["Hermes Agent"]);
  });
});
