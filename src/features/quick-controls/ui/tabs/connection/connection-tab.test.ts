// @vitest-environment jsdom
// The Connection tab through the panel: what stands in view, what a click opens, and the state each row shows.

import { fireEvent, within } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSocketClientState } from "../../../../../io/chat/websocket/websocket-client";
import type { PluginHostPlugin } from "../../../../../io/mcp-host/mcp-host";
import { createScreenshotSettings } from "../../../../../settings/capture/screenshot-settings";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs, fakePlugins, fakeWebSocketPort } from "../../test-helpers";
import { inView, rowNamed, rowsInView, sentencesInView } from "../rest-test-helpers";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HM_URL = "http://127.0.0.1:8646";
const READY: WebSocketClientState = { kind: "ready", chat_id: "yui-1", base_url: HM_URL };

const PLUGIN: PluginHostPlugin = {
  id: "weather-notes",
  version: "0.1.0",
  description: "Weather for the day.",
  source: "official",
  path: "/plugins/weather-notes",
  enabled: true,
  consented: true,
  error: null,
  servers: [
    {
      id: "weather-notes/main",
      name: "main",
      status: "running",
      phase: null,
      reason: null,
      command: "/plugins/weather-notes/bin/main",
    },
  ],
  tools: [],
  skills: [],
  hidden: [],
};

const open: { dispose(): void }[] = [];

function build(
  o: {
    /** The stored chat connection; none is the first run. */
    server?: { url: string; api: "websocket" | "chat_completions"; model?: string };
    state?: WebSocketClientState;
    plugins?: PluginHostPlugin[];
    fetch?: typeof globalThis.fetch;
    settings?: ReturnType<typeof createScreenshotSettings>;
  } = {},
) {
  const mount = document.body.appendChild(document.createElement("div"));
  const args = defaultQcArgs(mount);
  if (o.server) {
    args.endpointsSettings.set({
      chat_base_url: o.server.url,
      chat_api: o.server.api,
      chat_model: o.server.model ?? "",
    });
  }
  const { host, manage } = fakePlugins({ revision: 1, plugins: o.plugins ?? [] });
  const settings =
    o.settings ?? createScreenshotSettings({ storage: { load: () => null, save: () => {} } });
  const port = fakeWebSocketPort(o.state ?? READY);
  const qc = createQuickControls({
    ...args,
    settings,
    plugins: { host, manage },
    webSocketClient: port,
    getChatApiKey: async () => undefined,
    getFetch: async () => o.fetch,
  });
  open.push(qc);
  act(() => qc.open({ page: "connection" }));
  const panel = qc.el.querySelector<HTMLElement>("#yui-panel-connection")!;
  return { ...args, qc, panel, settings, port, manage };
}

const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const advanced = (panel: HTMLElement) =>
  panel.querySelector<HTMLDetailsElement>("details.yui-tabadvanced__fold")!;
const AGENT = { url: HM_URL, api: "websocket" } as const;

describe("the Connection tab", () => {
  beforeEach(() => {
    localStorage.clear();
    setLocale("en");
  });
  afterEach(() => {
    act(() => {
      for (const qc of open.splice(0)) qc.dispose();
    });
    document.body.innerHTML = "";
  });

  it("shows the connection, what is allowed and the plugins, each as a name with its value, and no sentence", async () => {
    const { panel } = build({ server: AGENT, plugins: [PLUGIN] });
    await settle();

    expect(rowsInView(panel)).toEqual([
      "Hermes Agent | Connected · 127.0.0.1:8646 | Change",
      "Send my screen with every message | off",
      "Let her look at my screen | off",
      "weather-notes Official · Running | on",
      "Add a plugin: it runs programs on this computer",
    ]);
    expect(sentencesInView(panel)).toEqual([]);
  });

  it("holds the connect card and the closed Advanced alone before anything is connected", () => {
    const { panel } = build({ plugins: [] });

    expect(rowsInView(panel)).toEqual([]);
    expect(
      [...panel.querySelectorAll(".yui-setup__choice [role=radio]")].map((r) => r.textContent),
    ).toEqual(["OpenClaw", "Hermes Agent", "No agent yet"]);
    expect([...panel.querySelectorAll("h2")].filter(inView).map((h) => h.textContent)).toEqual([
      "Who do you want to connect with?",
    ]);
    expect(advanced(panel).open).toBe(false);
  });

  it.each<[string, WebSocketClientState, string]>([
    ["refuses the key", { kind: "failed", code: 4401 }, "The backend refused the key | Reconnect"],
    ["is away", { kind: "disconnected" }, "Not connected"],
    ["comes back", { kind: "reconnecting", delay_ms: 4000 }, "Reconnecting in 4s | Connect now"],
  ])("says on the connection's own row that the agent %s, with the way on", (_, state, shown) => {
    const { panel } = build({ server: AGENT, state });

    expect(rowsInView(panel)[0]).toBe(`Hermes Agent | ${shown} | Change`);
  });

  it("names the model and says a server that does not answer is away, with Reconnect", async () => {
    const { panel } = build({
      server: { url: "http://127.0.0.1:11434/v1", api: "chat_completions", model: "qwen3:8b" },
      fetch: () => Promise.reject(new TypeError("fetch failed")),
    });
    await settle();
    await settle();

    expect(rowsInView(panel)[0]).toBe(
      "Your server | Could not reach 127.0.0.1:11434 | Reconnect | Change",
    );
  });

  it.each([
    [
      "an agent on WebSocket",
      AGENT,
      [
        "Connection type | WebSocket",
        "Provider | Hermes Agent",
        "Address | http://127.0.0.1:8646",
        "Model and thinking depth | The agent decides",
        "Context length",
        "Key | Not saved yet. The agent needs a key",
        "Reset the connection",
      ],
    ],
    [
      "a server on Chat Completions",
      {
        url: "http://127.0.0.1:11434/v1",
        api: "chat_completions",
        model: "qwen3:8b",
      } as const,
      [
        "Connection type | Chat Completions",
        "Provider | Custom",
        "Address | http://127.0.0.1:11434/v1",
        "Model | qwen3:8b",
        "Thinking depth | Default",
        "Context length",
        "Key | Only if the server needs one",
        "Reset the connection",
      ],
    ],
  ])("counts and opens the fields set by hand for %s in Advanced", async (_, server, rows) => {
    const { panel } = build({
      server,
      fetch: async () => new Response(JSON.stringify({ data: [{ id: "qwen3:8b" }] })),
    });
    await settle();
    const fold = advanced(panel);
    expect(fold.querySelector("summary")?.textContent).toBe(`Advanced · ${rows.length}`);

    fireEvent.click(fold.querySelector("summary")!);

    expect(rowsInView(fold)).toEqual(rows);
  });

  it("opens the screen list in place once a screen may leave, and shows the picked one while closed", async () => {
    const { panel, settings } = build({ server: AGENT });
    expect(rowNamed(panel, "Screen to send")).toBeUndefined();
    const send = within(panel).queryByRole("switch", { name: "Send my screen with every message" });
    expect(send).not.toBeNull();

    await act(async () => {
      fireEvent.click(send!);
    });
    const row = rowNamed(panel, "Screen to send");
    expect([row?.open, row?.querySelector("summary")?.textContent]).toEqual([
      false,
      "Screen to send Display 1",
    ]);

    act(() => settings.setSource({ kind: "monitor", index: 1 }));

    expect(row?.querySelector("summary")?.textContent).toBe("Screen to send Display 2");
  });

  it("opens a plugin on a press of its row, and the consent it asks for by itself", () => {
    const { panel } = build({
      server: AGENT,
      plugins: [PLUGIN, { ...PLUGIN, id: "calendar", enabled: false, consented: false }],
    });
    const notes = rowNamed(panel, "weather-notes");
    const calendar = rowNamed(panel, "calendar");
    expect([notes?.open, calendar?.open]).toEqual([false, false]);

    fireEvent.click(notes!.querySelector("summary")!);
    act(() => {
      fireEvent.click(within(panel).getByRole("switch", { name: "calendar" }));
    });

    expect(notes?.open).toBe(true);
    expect(calendar?.open).toBe(true);
    expect(calendar?.querySelector(".yui-plg-consent__q")?.textContent).toBe(
      "Run calendar's code?",
    );
  });

  it("says a failed plugin and one that waits for a new OK on their closed rows", () => {
    const failed = { ...PLUGIN.servers[0], status: "failed" as const, reason: "exit 1" };
    const { panel } = build({
      server: AGENT,
      plugins: [
        { ...PLUGIN, id: "broken", servers: [failed] },
        { ...PLUGIN, id: "changed", consented: false },
      ],
    });

    expect(rowsInView(panel).slice(3, 5)).toEqual([
      "broken Official · Unavailable | on",
      "changed Official · Needs your approval again | off",
    ]);
  });

  it("opens the plugin list behind the row that says a program runs", async () => {
    const { panel } = build({ server: AGENT });
    await settle();
    const row = rowNamed(panel, "Add a plugin: it runs programs on this computer");
    expect(row?.open).toBe(false);

    fireEvent.click(row!.querySelector("summary")!);

    expect(within(row!).getByRole("button", { name: "Add from folder…" })).toBeInstanceOf(
      HTMLButtonElement,
    );
  });

  it("lands the capture mark's link on its switch, before a connection too, while her screen is sent", () => {
    const settings = createScreenshotSettings({ storage: { load: () => null, save: () => {} } });
    settings.setEnabled(true);
    const { qc } = build({ settings });

    act(() => qc.open({ page: "connection", focus: "permissions" }));

    const target = document.activeElement;
    expect(target?.getAttribute("aria-label")).toBe("Send my screen with every message");
    expect(target?.closest("[hidden]")).toBeNull();
  });
});

describe("the first connection", () => {
  const URL_ = "http://127.0.0.1:11434/v1";
  const models = () =>
    new Response(JSON.stringify({ data: [{ id: "qwen3:8b" }, { id: "gemma3:12b" }] }));

  beforeEach(() => {
    localStorage.clear();
    setLocale("en");
  });
  afterEach(() => {
    act(() => {
      for (const qc of open.splice(0)) qc.dispose();
    });
    document.body.innerHTML = "";
  });

  function start(fetchImpl: typeof globalThis.fetch) {
    const mount = document.body.appendChild(document.createElement("div"));
    const args = defaultQcArgs(mount);
    const fetchMock = vi.fn<typeof globalThis.fetch>(fetchImpl);
    const onConnected = vi.fn();
    const onReplay = vi.fn();
    const qc = createQuickControls({
      ...args,
      getFetch: async () => fetchMock,
      getChatApiKey: async () => args.chatKeySettings.get().apiKey || undefined,
      onFirstConversationConnected: onConnected,
      onReplayFirstConversation: onReplay,
      openOnConnection: true,
    });
    open.push(qc);
    const panel = qc.el.querySelector<HTMLElement>("#yui-panel-connection")!;
    act(() => {
      fireEvent.click(within(panel).getByRole("radio", { name: "No agent yet" }));
    });
    const field = (label: string): HTMLInputElement => {
      const input = within(panel).queryByLabelText<HTMLInputElement>(label);
      expect(input, label).not.toBeNull();
      return input!;
    };
    const type = (label: string, value: string) =>
      act(() => {
        fireEvent.change(field(label), { target: { value } });
      });
    const connect = async () => {
      act(() => {
        fireEvent.click(within(panel).getByRole("button", { name: "Connect" }));
      });
      await settle();
      await settle();
    };
    const stored = () => {
      const { chat_api, chat_base_url, chat_model } = args.endpointsSettings.get();
      return [chat_api, chat_base_url, chat_model, args.chatKeySettings.get().apiKey];
    };
    const outcome = () => within(panel).queryByRole("alert")?.textContent;
    return {
      ...args,
      panel,
      fetchMock,
      onConnected,
      onReplay,
      field,
      type,
      connect,
      stored,
      outcome,
    };
  }

  it("connects with an address alone, takes the server's first model, and offers to talk, with Advanced closed", async () => {
    const s = start(async () => models());
    s.type("Server address", URL_);

    await s.connect();

    expect(s.stored()).toEqual(["chat_completions", URL_, "qwen3:8b", ""]);
    expect(s.onConnected).toHaveBeenCalledOnce();
    expect(s.panel.textContent).toContain("Connected. You can start talking now.");
    expect(rowsInView(s.panel).slice(0, 2)).toEqual([
      "Your server | Connected · 127.0.0.1:11434 · qwen3:8b | Change",
      "What's next? | Give her a voice | Talk to her",
    ]);
    expect(advanced(s.panel).open).toBe(false);

    fireEvent.click(within(s.panel).getByRole("button", { name: "Talk to her" }));
    expect(s.onReplay).toHaveBeenCalledOnce();
  });

  it("sends the key it was given and stores it", async () => {
    const s = start(async () => models());
    s.type("Server address", URL_);
    s.type("Key (optional)", "mock-key");

    await s.connect();

    expect(new Headers(s.fetchMock.mock.calls[0]?.[1]?.headers).get("authorization")).toBe(
      "Bearer mock-key",
    );
    expect(s.stored()).toEqual(["chat_completions", URL_, "qwen3:8b", "mock-key"]);
  });

  it.each([
    ["no address", "", "Enter the server's address first."],
    ["a bare host", "127.0.0.1:11434", "An address starts with http:// or https://."],
  ])("with %s it asks for one, sends nothing and puts focus on the address", async (_, url, line) => {
    const s = start(async () => models());
    s.type("Server address", url);

    await s.connect();

    expect(s.outcome()).toBe(line);
    expect(document.activeElement).toBe(s.field("Server address"));
    expect(s.fetchMock).not.toHaveBeenCalled();
  });

  it.each<[string, typeof globalThis.fetch, string, string]>([
    [
      "a refused key",
      async () => new Response("", { status: 401 }),
      "The server refused this key. Check that you copied all of it. If the server needs no key, leave the field empty.",
      "Key (optional)",
    ],
    [
      "no answer",
      () => Promise.reject(new TypeError("fetch failed")),
      "127.0.0.1:11434 did not answer. Check that the server is running and that the address ends in /v1.",
      "Connect",
    ],
    [
      "an error of the server's",
      async () => new Response("", { status: 500 }),
      "127.0.0.1:11434 returned an error (500). Check that the server is running and that the address ends in /v1.",
      "Connect",
    ],
  ])("on %s says what to check, writes nothing and puts focus where it is fixed", async (_, answer, line, focus) => {
    const s = start(answer);
    s.type("Server address", URL_);
    s.type("Key (optional)", "mock-key");

    await s.connect();

    expect(s.outcome()).toBe(line);
    expect(s.stored()).toEqual(["", "", "", ""]);
    expect(s.onConnected).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(
      focus === "Connect"
        ? within(s.panel).getByRole("button", { name: "Connect" })
        : s.field(focus),
    );
    expect(s.field("Server address").value).toBe(URL_);
  });

  it("asks a server without a model list for the model's name, then connects with it", async () => {
    const s = start(async () => new Response("", { status: 404 }));
    s.type("Server address", URL_);

    await s.connect();

    expect(s.outcome()).toBe(
      "This address has no model list. Check that it ends in /v1, or type the model's name.",
    );
    expect(document.activeElement).toBe(s.field("Model name"));
    expect(s.stored()).toEqual(["", "", "", ""]);

    s.type("Model name", "my-model");
    await s.connect();

    expect(s.stored()).toEqual(["chat_completions", URL_, "my-model", ""]);
    expect(s.onConnected).toHaveBeenCalledOnce();
  });

  it.each<[string, string, typeof globalThis.fetch, string | null]>([
    ["no address", "", async () => models(), "Server address"],
    ["a bare host", "127.0.0.1:11434", async () => models(), "Server address"],
    ["a refused key", URL_, async () => new Response("", { status: 401 }), "Key (optional)"],
    ["no model list", URL_, async () => new Response("", { status: 404 }), "Model name"],
    ["no answer", URL_, () => Promise.reject(new TypeError("fetch failed")), null],
    ["a server error", URL_, async () => new Response("", { status: 500 }), null],
  ])("ties %s to its field alone and clears it on edit", async (_, url, answer, invalidField) => {
    const s = start(answer);
    s.type("Server address", url);

    await s.connect();

    const alert = within(s.panel).getByRole("alert");
    const fields =
      invalidField === "Model name"
        ? ["Server address", "Key (optional)", "Model name"]
        : ["Server address", "Key (optional)"];

    for (const name of fields) {
      const input = s.field(name);
      if (name === invalidField) {
        expect(input.getAttribute("aria-invalid")).toBe("true");
        const describedBy = input.getAttribute("aria-describedby");
        expect(describedBy).not.toBeNull();
        expect(document.getElementById(describedBy!)?.textContent).toBe(alert.textContent);
      } else {
        expect(input.getAttribute("aria-invalid")).toBeNull();
        expect(input.getAttribute("aria-describedby")).toBeNull();
      }
    }

    if (invalidField) {
      s.type(invalidField, "edited");
      expect(s.field(invalidField).getAttribute("aria-invalid")).toBeNull();
      expect(s.field(invalidField).getAttribute("aria-describedby")).toBeNull();
      expect(s.outcome()).toBeUndefined();
    }
  });
});
