// @vitest-environment jsdom
/**
 * settings-window.test.ts — pop-out settings window opener + cross-window sync.
 *
 * Pins the contract for src/io/window/openers/settings-window.ts:
 *   openSettingsWindow(env) routes Tauri vs browser (pure, injectable)
 *   titleSettingsWindow(title) sets the document title, plus the native one under Tauri
 *   wireStorageSync(stores) re-reads every store on a `storage` event; disposer detaches.
 *
 * The real factory createSettingsWindowOpener() wires WebviewWindow / window.open — pinned here are
 * its creation-time title (English while the document title follows the app language), the URL a
 * requested page puts on a new window, and the page request an open window is sent.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getByLabel, invoke, windows, setTitle, log } = vi.hoisted(() => {
  const windows = new Map<
    string,
    {
      once: ReturnType<typeof vi.fn>;
      show?: ReturnType<typeof vi.fn>;
      setFocus?: ReturnType<typeof vi.fn>;
    }
  >();
  return {
    getByLabel: vi.fn(async (label: string) => windows.get(label) ?? null),
    invoke: vi.fn(
      async (command: string, args?: { options?: { label?: string } }): Promise<void> => {
        const label = args?.options?.label;
        if (command === "create_app_window" && label) windows.set(label, { once: vi.fn() });
      },
    ),
    windows,
    setTitle: vi.fn(async () => {}),
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
});

vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({ WebviewWindow: { getByLabel } }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ setTitle }) }));
vi.mock(
  "../../../logger",
  () => ({ createLogger: () => log }) satisfies Partial<typeof import("../../../logger")>,
);

import {
  createSettingsWindowOpener,
  openSettingsWindow,
  type SettingsWindowEnv,
  titleSettingsWindow,
  wireStorageSync,
} from "./settings-window";

beforeEach(() => {
  windows.clear();
});

// ─────────────────────────────────────────────────────────────────────────────
// openSettingsWindow — routing
// ─────────────────────────────────────────────────────────────────────────────

describe("openSettingsWindow", () => {
  it("routes to createTauriWindow when isTauri is true", () => {
    const createTauriWindow = vi.fn();
    const openBrowserWindow = vi.fn();
    const env: SettingsWindowEnv = { isTauri: true, createTauriWindow, openBrowserWindow };

    openSettingsWindow(env);

    expect(createTauriWindow).toHaveBeenCalledOnce();
    expect(openBrowserWindow).not.toHaveBeenCalled();
  });

  it("routes to openBrowserWindow when isTauri is false", () => {
    const createTauriWindow = vi.fn();
    const openBrowserWindow = vi.fn();
    const env: SettingsWindowEnv = { isTauri: false, createTauriWindow, openBrowserWindow };

    openSettingsWindow(env);

    expect(openBrowserWindow).toHaveBeenCalledOnce();
    expect(createTauriWindow).not.toHaveBeenCalled();
  });

  it.each([
    ["hearth", [42, 33, 54]],
    ["dawn", [255, 247, 242]],
  ])("creates the Tauri window with an English title on the %s panel colour", async (theme, rgb) => {
    const globals = globalThis as { __TAURI_INTERNALS__?: unknown };
    globals.__TAURI_INTERNALS__ = {};
    document.documentElement.dataset.theme = theme;
    try {
      createSettingsWindowOpener(undefined, vi.fn())();
      await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce());
      expect(invoke).toHaveBeenCalledWith(
        "create_app_window",
        expect.objectContaining({
          options: expect.objectContaining({
            label: "settings",
            title: "YUI Settings",
            backgroundColor: rgb,
          }),
        }),
      );
    } finally {
      delete globals.__TAURI_INTERNALS__;
      delete document.documentElement.dataset.theme;
    }
  });

  it("logs settings_window_closed when the created window is destroyed, not before", async () => {
    const globals = globalThis as { __TAURI_INTERNALS__?: unknown };
    globals.__TAURI_INTERNALS__ = {};
    try {
      createSettingsWindowOpener(undefined, vi.fn())();
      await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce());
      const win = windows.get("settings")!;
      await vi.waitFor(() => expect(win.once).toHaveBeenCalled());
      const destroyed = win.once.mock.calls.find(([event]) => event === "tauri://destroyed");
      expect(log.info).not.toHaveBeenCalledWith("settings_window_closed", expect.anything());

      destroyed?.[1]();

      expect(log.info).toHaveBeenCalledWith("settings_window_closed", { label: "settings" });
    } finally {
      delete globals.__TAURI_INTERNALS__;
    }
  });

  it("creates and reuses the bound settings singleton", async () => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    try {
      createSettingsWindowOpener("a", vi.fn())();
      await vi.waitFor(() =>
        expect(invoke).toHaveBeenCalledWith(
          "create_app_window",
          expect.objectContaining({
            options: expect.objectContaining({
              label: "settings-a",
              url: "settings.html?preset=a",
            }),
          }),
        ),
      );
      const show = vi.fn(async () => {}),
        setFocus = vi.fn(async () => {});
      Object.assign(windows.get("settings-a")!, { show, setFocus });
      createSettingsWindowOpener("a", vi.fn())();
      await vi.waitFor(() => expect(setFocus).toHaveBeenCalledTimes(1));
      expect(invoke).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// createSettingsWindowOpener — page request
// ─────────────────────────────────────────────────────────────────────────────

describe("createSettingsWindowOpener page request", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    [undefined, "connection", "settings.html?page=connection"],
    ["a", "general", "settings.html?preset=a&page=general"],
    [undefined, undefined, "settings.html"],
  ] as const)("creates the Tauri window for %s on page %s at %s", async (boundId, page, url) => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    const emit = vi.fn();

    createSettingsWindowOpener(boundId, emit)(page);

    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "create_app_window",
        expect.objectContaining({
          options: expect.objectContaining({
            url,
            width: 1160,
            height: 712,
            minWidth: 880,
            minHeight: 672,
          }),
        }),
      ),
    );
    expect(emit).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, "general", "/settings.html?page=general"],
    ["a", "connection", "/settings.html?preset=a&page=connection"],
  ] as const)("opens the browser window for %s on page %s at %s", (boundId, page, url) => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);

    createSettingsWindowOpener(boundId, vi.fn())(page);

    expect(open).toHaveBeenCalledWith(url, expect.any(String), "width=1160,height=680");
  });

  it.each([
    [null, "connection", { preset: null, page: "connection" }],
    ["a", "general", { preset: "a", page: "general" }],
    ["a", undefined, { preset: "a" }],
  ] as const)("an open window of %s is asked for page %s with %j after it is focused", async (boundId, page, request) => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    const order: string[] = [];
    const show = vi.fn(async () => void order.push("show"));
    const setFocus = vi.fn(async () => void order.push("focus"));
    windows.set(boundId ? "settings-a" : "settings", { once: vi.fn(), show, setFocus });
    const emit = vi.fn(() => void order.push("emit"));

    createSettingsWindowOpener(boundId, emit)(page);

    await vi.waitFor(() => expect(emit).toHaveBeenCalledExactlyOnceWith(request));
    expect(order).toEqual(["show", "focus", "emit"]);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("a new Tauri window carries the key focus in its URL", async () => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});

    createSettingsWindowOpener("a", vi.fn())("connection", "chat_key");

    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "create_app_window",
        expect.objectContaining({
          options: expect.objectContaining({
            url: "settings.html?preset=a&page=connection&focus=chat_key",
          }),
        }),
      ),
    );
  });

  it("the browser window carries the key focus in its URL", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);

    createSettingsWindowOpener(undefined, vi.fn())("connection", "chat_key");

    expect(open).toHaveBeenCalledWith(
      "/settings.html?page=connection&focus=chat_key",
      expect.any(String),
      "width=1160,height=680",
    );
  });

  it("an open window is asked for the key focus with its page", async () => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    windows.set("settings-a", { once: vi.fn(), show: vi.fn(), setFocus: vi.fn() });
    const emit = vi.fn();

    createSettingsWindowOpener("a", emit)("connection", "chat_key");

    await vi.waitFor(() =>
      expect(emit).toHaveBeenCalledExactlyOnceWith({
        preset: "a",
        page: "connection",
        focus: "chat_key",
      }),
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// titleSettingsWindow — document title + native title
// ─────────────────────────────────────────────────────────────────────────────

describe("titleSettingsWindow", () => {
  const globals = globalThis as { __TAURI_INTERNALS__?: unknown };

  afterEach(() => {
    delete globals.__TAURI_INTERNALS__;
  });

  it("sets the document title and the native title under Tauri", async () => {
    globals.__TAURI_INTERNALS__ = {};

    titleSettingsWindow("YUI 설정");

    expect(document.title).toBe("YUI 설정");
    await vi.waitFor(() => expect(setTitle).toHaveBeenCalledWith("YUI 설정"));
  });

  it("sets only the document title outside Tauri", async () => {
    titleSettingsWindow("YUI Settings");

    expect(document.title).toBe("YUI Settings");
    await Promise.resolve();
    expect(setTitle).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// wireStorageSync — cross-window store resync
// ─────────────────────────────────────────────────────────────────────────────

describe("wireStorageSync", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls reloadFromStorage on every store when a storage event fires", () => {
    const a = { reloadFromStorage: vi.fn() };
    const b = { reloadFromStorage: vi.fn() };

    const dispose = wireStorageSync([a, b]);
    window.dispatchEvent(new StorageEvent("storage"));

    expect(a.reloadFromStorage).toHaveBeenCalledOnce();
    expect(b.reloadFromStorage).toHaveBeenCalledOnce();

    dispose();
  });

  it("disposer removes the listener — later events do not call reloadFromStorage", () => {
    const a = { reloadFromStorage: vi.fn() };

    const dispose = wireStorageSync([a]);
    dispose();
    window.dispatchEvent(new StorageEvent("storage"));

    expect(a.reloadFromStorage).not.toHaveBeenCalled();
  });

  it("registers a 'storage' listener on window", () => {
    const addSpy = vi.spyOn(window, "addEventListener");
    const dispose = wireStorageSync([{ reloadFromStorage: vi.fn() }]);
    expect(addSpy).toHaveBeenCalledWith("storage", expect.any(Function));
    dispose();
  });

  it("does not throw with an empty store list", () => {
    const dispose = wireStorageSync([]);
    expect(() => window.dispatchEvent(new StorageEvent("storage"))).not.toThrow();
    dispose();
  });
});
