// @vitest-environment jsdom
// The pet window's boot with configs that load: the setup hint and its settings action, a typed turn's request and reply, when the bubble's name plate shows, the main window's global shortcut, and the Character menu's open request.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { testRenderer } from "./main-test-helpers";

// The first boot of the file transforms the whole pet window graph.
vi.setConfig({ testTimeout: 30_000 });

const CONFIGS_DIR = join(process.cwd(), "configs");

const h = vi.hoisted(() => {
  const errors: string[] = [];
  const requests: Array<{ url: string; method: string; body: string | null }> = [];
  const shortcutRegistrations: string[] = [];
  /** Every `set_click_through` invoke's `ignore` argument. */
  const clickThrough: boolean[] = [];
  /** When set, the chip column's ResizeObserver throws while observing the status label. */
  const failure = { postBootstrapWiring: false };

  const currentWindow = {
    setTheme: async () => {},
    onFocusChanged: async () => () => {},
    listen: async () => () => {},
    onMoved: async () => () => {},
    onResized: async () => () => {},
    onScaleChanged: async () => () => {},
    outerPosition: async () => ({ x: 0, y: 0 }),
    outerSize: async () => ({ width: 400, height: 600 }),
    scaleFactor: async () => 1,
  };

  const currentWebviewWindow = {
    listen: async () => () => {},
  };

  const invoke = async (command: string, args?: { ignore?: boolean }) => {
    switch (command) {
      case "local_access_all_commands":
        return { revision: 0, folders: [], commands: [], all_commands: [] };
      case "set_click_through":
        clickThrough.push(args!.ignore!);
        return undefined;
      default:
        return undefined;
    }
  };

  const ambient = {
    setConfig() {},
    trigger() {},
  };

  const reset = () => {
    errors.length = 0;
    requests.length = 0;
    shortcutRegistrations.length = 0;
    clickThrough.length = 0;
    failure.postBootstrapWiring = false;
  };

  return {
    errors,
    requests,
    shortcutRegistrations,
    clickThrough,
    failure,
    currentWindow,
    currentWebviewWindow,
    invoke,
    ambient,
    reset,
  };
});

vi.mock(
  "../logger",
  () =>
    ({
      initLogger: async () => {},
      createLogger: () => ({
        debug() {},
        info() {},
        warn() {},
        error(msg: string, meta?: unknown) {
          h.errors.push(meta === undefined ? msg : `${msg} ${String(meta)}`);
        },
      }),
    }) satisfies Partial<typeof import("../logger")>,
);

// WebGL: the stage stays out of jsdom.
vi.mock("../app/stage/stage-renderer", () => ({
  createStageRenderer: vi.fn<typeof import("../app/stage/stage-renderer").createStageRenderer>(
    () => ({
      renderer: testRenderer,
      ambient: h.ambient as never,
      lockWheelZoom() {},
    }),
  ),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: h.invoke,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async () => () => {},
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => h.currentWindow,
  availableMonitors: async () => {
    const area = { position: { x: 0, y: 0 }, size: { width: 1440, height: 900 } };
    return [{ name: "main", scaleFactor: 1, ...area, workArea: area }];
  },
}));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: {
    getByLabel: async () => null,
  },
  getCurrentWebviewWindow: () => h.currentWebviewWindow,
}));
vi.mock("@tauri-apps/plugin-global-shortcut", () => ({
  register: async (accelerator: string) => {
    h.shortcutRegistrations.push(accelerator);
  },
  unregister: async () => {},
  unregisterAll: async () => {},
}));

function configFileResponse(url: string): Response | null {
  const pathname = new URL(url, "http://yui.local").pathname;
  const match = /\/configs\/([^/]+)$/.exec(pathname);
  if (!match) return null;
  const body = readFileSync(join(CONFIGS_DIR, decodeURIComponent(match[1])), "utf8");
  return new Response(body, {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

let chatResponse: ((url: string, init?: RequestInit) => Promise<Response>) | null = null;

const DEV_GLOBALS = [
  "__yuiSpeech",
  "__yuiRenderer",
  "__yuiAmbient",
  "__yuiSurfaces",
  "__yuiMock",
  "__yuiScreenshot",
  "__yuiLipsync",
  "__yuiAgent",
  "__yuiVoiceInputStatus",
  "__yui_send",
  "__yui_dispatcher",
  "__yui_windowSit",
  "__yuiDemo",
  "__yuiConfig",
];

beforeEach(() => {
  vi.resetModules();
  h.reset();
  chatResponse = null;
  document.body.innerHTML = '<div id="app"></div>';
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(el?: Element) {
        if (h.failure.postBootstrapWiring && el?.classList.contains("yui-status")) {
          throw new Error("resize observer failed");
        }
      }
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("fetch", async (input: unknown, init?: RequestInit) => {
    const raw = input as string | URL | { url: string };
    const url = typeof raw === "string" ? raw : raw instanceof URL ? raw.href : raw.url;
    h.requests.push({
      url,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? init.body : null,
    });
    const config = configFileResponse(url);
    if (config) return config;
    if (chatResponse) return chatResponse(url, init);
    return new Response("not found", { status: 404, statusText: "Not Found" });
  });
});

afterEach(() => {
  window.dispatchEvent(new Event("beforeunload"));
  vi.clearAllTimers();
  vi.useRealTimers();
  h.reset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  document.body.innerHTML = "";
  for (const key of DEV_GLOBALS) delete (globalThis as Record<string, unknown>)[key];
});

/** Boots as the desktop app, which no unload disposes: its timers are dropped when the case ends. */
function stubDesktop(internals: object): void {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("__TAURI_INTERNALS__", internals);
}

/** Boots the window; the dev build's `__yuiConfig` handle is set by the boot's last step. */
async function bootToReady(): Promise<void> {
  await import("./main");
  await vi.waitFor(
    () => {
      const error = document.querySelector("#app .yui-boot-error");
      if (error) {
        throw new Error(`boot failed: ${error.textContent ?? ""} ${h.errors.join(" | ")}`);
      }
      if (!("__yuiConfig" in globalThis)) throw new Error("boot has not reached its last step");
    },
    { timeout: 10_000 },
  );
}

function sseReply(text: string): Response {
  const chunks = [
    {
      id: "chatcmpl-test",
      object: "chat.completion.chunk",
      created: 0,
      model: "test-model",
      choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }],
    },
    {
      id: "chatcmpl-test",
      object: "chat.completion.chunk",
      created: 0,
      model: "test-model",
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    },
  ];
  const body = `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`;
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

it("shows the not-connected hint and opens settings on Connection when no chat server is configured", async () => {
  const opened: string[] = [];
  vi.spyOn(window, "open").mockImplementation((url) => {
    opened.push(String(url));
    return null;
  });

  await bootToReady();

  expect(document.querySelector("#app .yui-boot-error")).toBeNull();
  await vi.waitFor(
    () =>
      expect(document.querySelector(".yui-bubble__text")?.textContent).toBe(
        "We're not connected yet",
      ),
    { timeout: 5_000 },
  );
  const action = document.querySelector<HTMLButtonElement>(".yui-bubble__speech-action button");
  expect(action?.textContent).toBe("Connect");
  action!.click();

  await vi.waitFor(() => expect(opened).toEqual(["/settings.html?page=connection"]));
});

it("sends a typed message to the configured chat server and shows its reply in the bubble", async () => {
  localStorage.setItem(
    "yui.endpoints",
    JSON.stringify({ chat_base_url: "http://127.0.0.1:4137/v1" }),
  );
  chatResponse = async () => sseReply("Hello from the test server");

  await bootToReady();

  window.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true }));
  const field = document.querySelector<HTMLTextAreaElement>(".yui-input__field")!;
  expect(field.closest("form")?.hidden).toBe(false);
  field.value = "Hello there";
  field.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
  );

  await vi.waitFor(() =>
    expect(h.requests).toContainEqual(
      expect.objectContaining({
        url: "http://127.0.0.1:4137/v1/chat/completions",
        method: "POST",
      }),
    ),
  );
  const chatRequest = h.requests.find(
    (request) => request.url === "http://127.0.0.1:4137/v1/chat/completions",
  )!;
  expect(chatRequest.body).toContain("Hello there");
  await vi.waitFor(
    () =>
      expect(document.querySelector(".yui-bubble__text")?.textContent).toBe(
        "Hello from the test server",
      ),
    { timeout: 5_000 },
  );
});

it("registers the configured summon shortcut in the Tauri main window", async () => {
  stubDesktop({});

  await bootToReady();

  expect(document.querySelector("#app .yui-boot-error")).toBeNull();
  await vi.waitFor(() => expect(h.shortcutRegistrations).toEqual(["CmdOrCtrl+Shift+Y"]));
});

it("asks the Character menu window to open when the stage is right-clicked", async () => {
  const menuRequests: unknown[] = [];
  stubDesktop({
    invoke: async (command: string, args: { event?: string; payload?: unknown }) => {
      if (command === "plugin:event|emit" && args.event === "yui://character-menu") {
        menuRequests.push(args.payload);
      }
    },
  });

  await bootToReady();
  document
    .querySelector(".yui-stage")!
    .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));

  await vi.waitFor(() =>
    expect(menuRequests).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ type: "open", kind: "main", name: "Yui" }),
      }),
    ]),
  );
});

/** Tauri's side of the Character menu channel: what the pet window sends, and a message to it. */
function menuChannel() {
  const sent: { payload: { type: string; state?: { things: unknown } } }[] = [];
  const callbacks: Array<(event: { payload: unknown }) => void> = [];
  let hear: (typeof callbacks)[number] = () => {};
  stubDesktop({
    transformCallback: (cb: (typeof callbacks)[number]) => callbacks.push(cb) - 1,
    invoke: async (
      command: string,
      args: { event?: string; payload?: unknown; handler: number },
    ) => {
      if (args?.event !== "yui://character-menu") return;
      if (command === "plugin:event|listen") hear = callbacks[args.handler];
      if (command === "plugin:event|emit") sent.push(args.payload as (typeof sent)[number]);
    },
  });
  return {
    sent,
    hear: (payload: object) => hear({ payload: { ...sent[0], __src: "menu", payload } }),
  };
}

it("tells the open Character menu a turn is running, and that it ended", async () => {
  localStorage.setItem(
    "yui.endpoints",
    JSON.stringify({ chat_base_url: "http://127.0.0.1:4137/v1" }),
  );
  let reply: (response: Response) => void = () => {};
  chatResponse = () =>
    new Promise((resolve) => {
      reply = resolve;
    });
  const { sent, hear } = menuChannel();
  const things = () => sent.map(({ payload }) => payload.state?.things);
  await bootToReady();

  document
    .querySelector(".yui-stage")!
    .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  hear({ type: "shown", id: "main#1" });
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true }));
  const field = document.querySelector<HTMLTextAreaElement>(".yui-input__field")!;
  field.value = "Hello there";
  field.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
  );
  await vi.waitFor(() => expect(things()).toEqual(["ready", "ready", "busy"]));
  reply(sseReply("Hello from the test server"));

  await vi.waitFor(() => expect(things()).toEqual(["ready", "ready", "busy", "ready"]), {
    timeout: 5_000,
  });
});

it("tells the Character menu Things to do is out while the Unified chat window shows", async () => {
  localStorage.setItem(
    "yui.presets",
    JSON.stringify({
      active: "default",
      list: [
        { id: "default", name: "YUI" },
        { id: "natsume", name: "Natsume" },
      ],
    }),
  );
  localStorage.setItem("yui.windows", JSON.stringify({ open: ["natsume"] }));
  localStorage.setItem("yui.unified-chat", JSON.stringify({ enabled: true }));
  const { sent } = menuChannel();
  await bootToReady();

  document
    .querySelector(".yui-stage")!
    .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));

  await vi.waitFor(() => expect(sent.map(({ payload }) => payload.state?.things)).toEqual([null]));
});

it("shows Got it under a reminder the user asked for", async () => {
  localStorage.setItem(
    "yui.endpoints",
    JSON.stringify({ chat_api: "websocket", chat_base_url: "http://127.0.0.1:4137" }),
  );
  const sockets: Pick<WebSocket, "onopen" | "onmessage">[] = [];
  vi.stubGlobal(
    "WebSocket",
    class {
      onopen = null;
      onmessage = null;
      constructor() {
        sockets.push(this);
      }
      send() {}
      close() {}
    },
  );
  const push = (frame: object): void =>
    sockets[0].onmessage?.call(
      {} as WebSocket,
      new MessageEvent("message", { data: JSON.stringify(frame) }),
    );

  await bootToReady();
  await vi.waitFor(() => expect(sockets).toHaveLength(1));
  sockets[0].onopen?.call({} as WebSocket, new Event("open"));
  push({ type: "ready", chat_id: "yui-1" });
  push({
    type: "render",
    turn_id: "r1",
    source: "agent",
    segments: [{ speech: "[TIME_SENSITIVE] It is 3." }],
  });

  await vi.waitFor(() =>
    expect(
      [...document.querySelectorAll(".yui-bubble__speech-action button")].map((b) => b.textContent),
    ).toEqual(["Got it"]),
  );
});

it("asks whether to turn her voice off when a Focus starts", async () => {
  localStorage.setItem(
    "yui.endpoints",
    JSON.stringify({
      chat_base_url: "http://127.0.0.1:4137/v1",
      tts_base_url: "http://127.0.0.1:8092",
    }),
  );
  localStorage.setItem("yui.speaker", "voice-1");
  chatResponse = async (url) =>
    url.endsWith("/v1/audio/voices")
      ? new Response(JSON.stringify({ data: [{ id: "voice-1" }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      : new Response("not found", { status: 404, statusText: "Not Found" });
  await bootToReady();
  const now = Date.now();
  localStorage.setItem(
    "yui.dnd",
    JSON.stringify({ choice: "focus_25", startedAt: now, endsAt: now + 25 * 60_000 }),
  );
  window.dispatchEvent(new StorageEvent("storage", { key: "yui.dnd" }));

  await vi.waitFor(() =>
    expect(
      [...document.querySelectorAll(".yui-bubble__speech-action button")].map((b) => b.textContent),
    ).toEqual(["Turn voice off", "Keep it on"]),
  );
});

/** The state word on the bubble's name plate; null while the plate is hidden. */
function plateState(): string | null {
  const plate = document.querySelector<HTMLElement>(".yui-bubble .yui-plate")!;
  return plate.hidden ? null : plate.querySelector(".yui-plate__state")!.textContent;
}

it("keeps the bubble's name plate hidden while she is the one character open, her lost connection on the chip beside her alone", async () => {
  localStorage.setItem(
    "yui.endpoints",
    JSON.stringify({ chat_api: "websocket", chat_base_url: "http://127.0.0.1:4137" }),
  );
  const sockets: Pick<WebSocket, "onclose">[] = [];
  vi.stubGlobal(
    "WebSocket",
    class {
      onclose = null;
      constructor() {
        sockets.push(this);
      }
      send() {}
      close() {}
    },
  );

  await bootToReady();
  await vi.waitFor(() => expect(sockets).toHaveLength(1));
  const up = plateState();
  sockets[0].onclose?.call({} as WebSocket, new CloseEvent("close", { code: 1006 }));

  const chip = document.querySelector(".yui-deleg.is-lost .yui-floating-chip__label");
  expect([up, plateState(), chip?.textContent]).toEqual([null, null, "Reconnecting"]);
});

it("shows the bubble's name plate while a second character is open", async () => {
  localStorage.setItem(
    "yui.presets",
    JSON.stringify({
      active: "default",
      list: [
        { id: "default", name: "YUI" },
        { id: "natsume", name: "Natsume" },
      ],
    }),
  );
  localStorage.setItem("yui.windows", JSON.stringify({ open: ["natsume"] }));

  await bootToReady();

  expect(plateState()).toBe("");
});

it("tears down configured wiring and shows the boot-failure card when a post-bootstrap step throws", async () => {
  const menuRequests: unknown[] = [];
  const callbacks: Array<(event: unknown) => void> = [];
  vi.stubGlobal("__TAURI_EVENT_PLUGIN_INTERNALS__", { unregisterListener: () => {} });
  stubDesktop({
    transformCallback: (cb: (event: unknown) => void) => callbacks.push(cb) - 1,
    unregisterListener: () => {},
    invoke: async (
      command: string,
      args?: { event?: string; payload?: unknown; ignore?: boolean },
    ) => {
      if (command === "plugin:event|emit" && args?.event === "yui://character-menu") {
        menuRequests.push(args.payload);
      }
      await h.invoke(command, args);
    },
  });
  h.failure.postBootstrapWiring = true;

  await import("./main");
  await vi.waitFor(() => expect(document.querySelector("#app .yui-boot-error")).not.toBeNull());

  // The first false is hitTest.start(); the second is showPetBootError.
  await vi.waitFor(() => expect(h.clickThrough).toEqual([false, false]));
  expect(document.querySelector(".yui-threadchip")).toBeNull();
  document
    .querySelector(".yui-stage")!
    .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(menuRequests).toEqual([]);
});
