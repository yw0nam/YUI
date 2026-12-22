// @vitest-environment jsdom
// The pet window's boot with configs that load: the setup hint and its settings action, a typed turn's request and reply, and the main window's global shortcut.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Renderer } from "../renderer";

// The first boot of the file transforms the whole pet window graph.
vi.setConfig({ testTimeout: 15_000 });

const CONFIGS_DIR = join(process.cwd(), "configs");

const h = vi.hoisted(() => {
  const logs: string[] = [];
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

  const makeWindow = (label: string, url?: string) => {
    const win: Record<string, unknown> & { label: string; url?: string } = {
      label,
      url,
      once: async () => () => {},
      show: async () => {},
      setFocus: async () => {},
      hide: async () => {},
      destroy: async () => {},
      onCloseRequested: async () => () => {},
      listen: async (name: string, handler: (event: { payload: unknown }) => void) =>
        addEventListener(`${label}:${name}`, handler),
    };
    return win;
  };

  const currentWindow = {
    label: "main",
    setTheme: async () => {},
    onFocusChanged: async (handler: (event: { payload: boolean }) => void) =>
      addEventListener("focus-changed", handler as (event: { payload: unknown }) => void),
    listen: async (name: string, handler: (event: { payload: unknown }) => void) =>
      addEventListener(name, handler),
    show: async () => {},
    setFocus: async () => {},
    close: async () => {},
    destroy: async () => {},
    setTitle: async () => {},
    onCloseRequested: async () => () => {},
    onMoved: async () => () => {},
    onResized: async () => () => {},
    onScaleChanged: async () => () => {},
    outerPosition: async () => ({ x: 0, y: 0 }),
    outerSize: async () => ({ width: 400, height: 600 }),
    innerPosition: async () => ({ x: 0, y: 0 }),
    innerSize: async () => ({ width: 400, height: 600 }),
    scaleFactor: async () => 1,
    setPosition: async () => {},
    setSize: async () => {},
    setIgnoreCursorEvents: async () => {},
    startDragging: async () => {},
    isVisible: async () => true,
  };

  const currentWebviewWindow = {
    label: "main",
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
      case "app_started_at":
        return 1;
      case "step_aside_state":
        return { manual: false, presentation: false };
      case "screen_lock_state":
        return false;
      case "threads_snapshot":
        return { revision: 0, threads: [] };
      case "terminal_snapshot":
        return { revision: 0, terminals: [], requests: [] };
      case "local_access_all_commands":
        return { revision: 0, folders: [], commands: [], all_commands: [] };
      case "plugin_host_snapshot":
        return { revision: 0, plugins: [] };
      case "window_frame_logical":
        return {
          outer: { x: 0, y: 0, width: 400, height: 600 },
          content: { x: 0, y: 0, width: 400, height: 600 },
        };
      case "window_bounds":
        return null;
      case "window_dock_attach":
        return false;
      default:
        return undefined;
    }
  };

  const lease = () => ({ release() {}, releaseAfterHold() {} });

  const renderer = {
    loadVRM: async () => ({ metaName: null }),
    onTick: () => () => {},
    onGazeShift: () => () => {},
    onAttentionNod: () => () => {},
    onBoneOffsets: () => () => {},
    applyDirective: () => null,
    showFace: () => lease(),
    showFaceBeneath: () => lease(),
    setRestingEmotion() {},
    setFaceHoldMs() {},
    setEmotionRegistry() {},
    canResolveEmotion: () => false,
    setMouthOpen() {},
    stopMouth() {},
    setAmbientBlink() {},
    playMotion: () => null,
    releaseKeptMotion() {},
    endStateMotion() {},
    onMotionChange: () => () => {},
    getCurrentMotion: () => null,
    setMotionRegistry() {},
    setIdleVariants() {},
    setFraming() {},
    setViewWindow() {},
    setFloorClipY() {},
    setBottomEdgeGrip() {},
    setZoom() {},
    setOrbit() {},
    getCharacterAnchor: () => null,
    getFrameFit: () => null,
    getFloorSeamShare: () => null,
    setStageFraming() {},
    getCharacterWidthPx: () => null,
    hitTest: () => false,
    getSilhouetteBounds: () => null,
    setHitTestThreshold() {},
    getPerchProbe: () => null,
    land: async () => {},
    vanish: async () => {},
    appear: async () => {},
    getHandAnchors: () => null,
    getTapPoints: () => null,
    setPerchTarget() {},
    isPerched: () => false,
    setPeekTarget: () => false,
    setBodyYaw() {},
    getPxPerMetre: () => null,
    getMotionDuration: () => null,
    getMotionTravelY: () => null,
    getMotionTravelAt: () => null,
    getCurrentMotionTime: () => null,
    preloadMotion: async () => {},
    setIdleThrottleEnabled() {},
    suspend() {},
    resume() {},
    setGaze() {},
    setAttentionPhase() {},
    setAttention() {},
    setReducedMotion() {},
    isAttentionActive: () => false,
    setGazeEnabled() {},
    setGazeSaccades() {},
    setGazeCursor() {},
    setToolPanels() {},
    markToolPanelOutcome() {},
    showReactionMark() {},
    setReactionMarksEnabled() {},
    setReactionMarksHand() {},
    setHeldPill: () => false,
    onHeldPill: () => () => {},
    setMouthTape() {},
    isMouthTaped: () => false,
    setNotepad() {},
    isNotepadHeld: () => false,
    dispose() {},
  } satisfies Renderer;

  const ambient = {
    setConfig() {},
    start() {},
    trigger() {},
    stop() {},
  };

  const reset = () => {
    logs.length = 0;
    errors.length = 0;
    createdWindows.length = 0;
    requests.length = 0;
    shortcutRegistrations.length = 0;
    for (const off of listenerCleanups.splice(0)) off();
    eventListeners.clear();
  };

  return {
    logs,
    errors,
    createdWindows,
    requests,
    eventListeners,
    shortcutRegistrations,
    addEventListener,
    currentWindow,
    currentWebviewWindow,
    invoke,
    renderer,
    ambient,
    reset,
  };
});

vi.mock("../logger", () => ({
  initLogger: async () => {},
  createLogger: () => ({
    debug() {},
    info(msg: string) {
      h.logs.push(msg);
    },
    warn(msg: string) {
      h.logs.push(msg);
    },
    error(msg: string, meta?: unknown) {
      h.logs.push(msg);
      h.errors.push(meta === undefined ? msg : `${msg} ${String(meta)}`);
    },
  }),
}));

// WebGL: the stage stays out of jsdom.
vi.mock("../app/stage/stage-renderer", () => ({
  createStageRenderer: () => ({
    renderer: h.renderer,
    ambient: h.ambient,
    lockWheelZoom() {},
  }),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: h.invoke,
  convertFileSrc: (path: string) => `asset://localhost/${path}`,
  Channel: class {
    onmessage: ((data: unknown) => void) | null = null;
  },
}));
vi.mock("@tauri-apps/api/event", () => ({
  emit: async (name: string, payload: unknown) => {
    for (const handler of [...(h.eventListeners.get(name) ?? [])]) {
      handler({ payload });
    }
  },
  emitTo: async (_target: string, name: string, payload: unknown) => {
    for (const handler of [...(h.eventListeners.get(name) ?? [])]) {
      handler({ payload });
    }
  },
  listen: async (name: string, handler: (event: { payload: unknown }) => void) =>
    h.addEventListener(name, handler),
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => h.currentWindow,
  availableMonitors: async () => [],
  primaryMonitor: async () => null,
  cursorPosition: async () => ({ x: 0, y: 0 }),
}));
vi.mock("@tauri-apps/api/dpi", () => ({
  LogicalPosition: class {
    x: number;
    y: number;
    constructor(x: number, y: number) {
      this.x = x;
      this.y = y;
    }
  },
  LogicalSize: class {
    width: number;
    height: number;
    constructor(width: number, height: number) {
      this.width = width;
      this.height = height;
    }
  },
  PhysicalPosition: class {
    x: number;
    y: number;
    constructor(x: number, y: number) {
      this.x = x;
      this.y = y;
    }
  },
  PhysicalSize: class {
    width: number;
    height: number;
    constructor(width: number, height: number) {
      this.width = width;
      this.height = height;
    }
  },
}));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  WebviewWindow: {
    getByLabel: async (label: string) =>
      h.createdWindows.find((win) => win.label === label) ?? null,
  },
  getAllWebviewWindows: async () => h.createdWindows,
  getCurrentWebviewWindow: () => h.currentWebviewWindow,
}));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ onDragDropEvent: async () => () => {} }),
}));
vi.mock("@tauri-apps/plugin-global-shortcut", () => ({
  register: async (accelerator: string) => {
    h.shortcutRegistrations.push(accelerator);
  },
  unregister: async () => {},
  unregisterAll: async () => {},
}));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  readText: async () => "",
  writeText: async () => {},
}));
vi.mock("@tauri-apps/plugin-log", () => ({
  debug: async () => {},
  info: async () => {},
  warn: async () => {},
  error: async () => {},
  trace: async () => {},
}));
vi.mock("@tauri-apps/api/path", () => ({
  resolveResource: async (path: string) => `/resource/${path}`,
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
let stopTracking: (() => void) | null = null;

interface TrackedListener {
  type: string;
  listener: EventListenerOrEventListenerObject;
  options?: boolean | AddEventListenerOptions;
}

/** Records timers, frames and window/document listeners the boot leaves, so teardown clears them. */
function trackEnvironment(): () => void {
  const timeouts = new Set<ReturnType<typeof setTimeout>>();
  const intervals = new Set<ReturnType<typeof setInterval>>();
  const frames = new Set<number>();
  const windowListeners: TrackedListener[] = [];
  const documentListeners: TrackedListener[] = [];

  const realSetTimeout = globalThis.setTimeout as unknown as (
    handler: unknown,
    timeout?: number,
    ...args: unknown[]
  ) => ReturnType<typeof setTimeout>;
  const realSetInterval = globalThis.setInterval as unknown as (
    handler: unknown,
    timeout?: number,
    ...args: unknown[]
  ) => ReturnType<typeof setInterval>;
  const realRequestAnimationFrame = globalThis.requestAnimationFrame;
  const addWindowListener = window.addEventListener.bind(window);
  const addDocumentListener = document.addEventListener.bind(document);

  vi.spyOn(globalThis, "setTimeout").mockImplementation(((
    handler: unknown,
    timeout?: number,
    ...args: unknown[]
  ) => {
    const handle = realSetTimeout(handler, timeout, ...args);
    timeouts.add(handle);
    return handle;
  }) as unknown as typeof setTimeout);
  vi.spyOn(globalThis, "setInterval").mockImplementation(((
    handler: unknown,
    timeout?: number,
    ...args: unknown[]
  ) => {
    const handle = realSetInterval(handler, timeout, ...args);
    intervals.add(handle);
    return handle;
  }) as unknown as typeof setInterval);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
    const handle = realRequestAnimationFrame(cb);
    frames.add(handle);
    return handle;
  });
  vi.spyOn(window, "addEventListener").mockImplementation(((
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) => {
    windowListeners.push({ type, listener, options });
    addWindowListener(type, listener, options);
  }) as unknown as typeof window.addEventListener);
  vi.spyOn(document, "addEventListener").mockImplementation(((
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) => {
    documentListeners.push({ type, listener, options });
    addDocumentListener(type, listener, options);
  }) as unknown as typeof document.addEventListener);

  return () => {
    for (const handle of timeouts) clearTimeout(handle);
    for (const handle of intervals) clearInterval(handle);
    for (const frame of frames) cancelAnimationFrame(frame);
    for (const { type, listener, options } of windowListeners) {
      window.removeEventListener(type, listener, options);
    }
    for (const { type, listener, options } of documentListeners) {
      document.removeEventListener(type, listener, options);
    }
  };
}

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
  stopTracking = trackEnvironment();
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

afterEach(async () => {
  window.dispatchEvent(new Event("beforeunload"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  stopTracking?.();
  stopTracking = null;
  h.reset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  document.body.innerHTML = "";
  for (const key of DEV_GLOBALS) delete (globalThis as Record<string, unknown>)[key];
});

async function bootToReady(): Promise<void> {
  await import("./main");
  await vi.waitFor(
    () => {
      const error = document.querySelector("#app .yui-boot-error");
      if (error) {
        throw new Error(`boot failed: ${error.textContent ?? ""} ${h.errors.join(" | ")}`);
      }
      if (!h.logs.includes("bootstrap_ready")) throw new Error("boot has not reached ready");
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
