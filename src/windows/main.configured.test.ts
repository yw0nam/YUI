// @vitest-environment jsdom
// The pet window's boot with configs that load: the setup hint and its settings action, a typed turn's request and reply, and the main window's global shortcut.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { testRenderer } from "./main-test-renderer";

// The first boot of the file transforms the whole pet window graph.
vi.setConfig({ testTimeout: 15_000 });

const CONFIGS_DIR = join(process.cwd(), "configs");

const h = vi.hoisted(() => {
  const errors: string[] = [];
  const createdWindows: Array<Record<string, unknown> & { label: string; url?: string }> = [];
  const requests: Array<{ url: string; method: string; body: string | null }> = [];
  const listenerCleanups: Array<() => void> = [];
  const eventListeners = new Map<string, Set<(event: { payload: unknown }) => void>>();
  const shortcutRegistrations: string[] = [];

  const addEventListener = (name: string, handler: (event: { payload: unknown }) => void) => {
    let set = eventListeners.get(name);
    if (!set) {
      set = new Set();
      eventListeners.set(name, set);
    }
    set.add(handler);
    const off = () => {
      set!.delete(handler);
    };
    listenerCleanups.push(off);
    return off;
  };

  const makeWindow = (label: string, url?: string) => ({ label, url });

  const currentWindow = {
    setTheme: async () => {},
    onFocusChanged: async (handler: (event: { payload: boolean }) => void) =>
      addEventListener("focus-changed", handler as (event: { payload: unknown }) => void),
    listen: async (name: string, handler: (event: { payload: unknown }) => void) =>
      addEventListener(name, handler),
    onMoved: async () => () => {},
    onResized: async () => () => {},
    onScaleChanged: async () => () => {},
  };

  const currentWebviewWindow = {
    listen: async (name: string, handler: (event: { payload: unknown }) => void) =>
      addEventListener(`webview:${name}`, handler),
  };

  const invoke = async (command: string, args?: Record<string, unknown>) => {
    switch (command) {
      case "create_app_window": {
        const options = args?.options as { label?: string; url?: string } | undefined;
        if (options?.label) createdWindows.push(makeWindow(options.label, options.url));
        return undefined;
      }
      case "local_access_all_commands":
        return { revision: 0, folders: [], commands: [], all_commands: [] };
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
    createdWindows.length = 0;
    requests.length = 0;
    shortcutRegistrations.length = 0;
    for (const off of listenerCleanups.splice(0)) off();
    eventListeners.clear();
  };

  return {
    errors,
    createdWindows,
    requests,
    eventListeners,
    shortcutRegistrations,
    addEventListener,
    currentWindow,
    currentWebviewWindow,
    invoke,
    ambient,
    reset,
  };
});

vi.mock("../logger", () => ({
  initLogger: async () => {},
  createLogger: () => ({
    debug() {},
    info() {},
    warn() {},
    error(msg: string, meta?: unknown) {
      h.errors.push(meta === undefined ? msg : `${msg} ${String(meta)}`);
    },
  }),
}));

// WebGL: the stage stays out of jsdom.
vi.mock("../app/stage/stage-renderer", () => ({
  createStageRenderer: () => ({
    renderer: testRenderer,
    ambient: h.ambient,
    lockWheelZoom() {},
  }),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: h.invoke,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, handler: (event: { payload: unknown }) => void) =>
    h.addEventListener(name, handler),
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => h.currentWindow,
}));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: {
    getByLabel: async (label: string) =>
      h.createdWindows.find((win) => win.label === label) ?? null,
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
      observe() {}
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
  h.reset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  document.body.innerHTML = "";
  for (const key of DEV_GLOBALS) delete (globalThis as Record<string, unknown>)[key];
});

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
        "We're not connected yet · shall we set it up?",
      ),
    { timeout: 5_000 },
  );
  const action = document.querySelector<HTMLButtonElement>(".yui-bubble__speech-action button");
  expect(action?.textContent).toBe("Connect");
  action!.click();

  await vi.waitFor(() => expect(opened).toEqual(["/settings.html?page=conn"]));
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
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  // The launch Entrance already claimed in this process, so boot skips it.
  sessionStorage.setItem("yui.entrance.launch", "1");

  await bootToReady();

  expect(document.querySelector("#app .yui-boot-error")).toBeNull();
  await vi.waitFor(() => expect(h.shortcutRegistrations).toEqual(["CmdOrCtrl+Shift+Y"]));
});
