// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { createQuickControls as createQuickControlsType } from "../../features/quick-controls/ui/quick-controls";
import { createSettingsBridge } from "../../io/bridge/settings-bridge";
import { createEndpointsSettings } from "../../settings/backend/endpoints-settings";
import { createSttServerSettings } from "../../settings/backend/stt-server-settings";
import { createProactiveSettings } from "../../settings/cues/proactive-settings";
import { createScheduleSettings } from "../../settings/cues/schedule-settings";
import { createMoodStore } from "../../settings/mood/mood-store";
import { createSpeakingReasonsSettings } from "../../settings/noticing/speaking-reasons-settings";
import { createFlagSettings } from "../../settings/persisted-store";
import { createPetWindows } from "../../settings/preset/pet-windows";
import { createPresetRegistry } from "../../settings/preset/preset-registry";
import { createPushToTalkSettings } from "../../settings/voice/push-to-talk-settings";
import { setLocale } from "../../ui/i18n";
import { createDisposers } from "../disposers";
import { wireWindowSettings as realWireWindowSettings } from "../settings/wire-window-settings";
import { wireSettingsWindow } from "./wire-settings-window";

const createQuickControls = vi.fn<typeof createQuickControlsType>();
const wireWindowSettings = vi.fn<typeof realWireWindowSettings>();

const settle = () => new Promise<void>((r) => setTimeout(r, 0));
const lifecycle = { current: createDisposers() };

async function open(chatUrl: () => string) {
  const presetRegistry = createPresetRegistry();
  createQuickControls.mockReset();
  wireWindowSettings.mockReset();
  createQuickControls.mockImplementation(
    () =>
      ({
        open: vi.fn(),
        dispose: vi.fn(),
        selectedTab: () => "connection",
      }) as never,
  );
  wireWindowSettings.mockResolvedValue({
    settingsStores: {
      unifiedChatSwitch: createFlagSettings(false),
      moodSwitch: createFlagSettings(true),
      endpointsSettings: createEndpointsSettings(),
      sttServerSettings: createSttServerSettings(),
      pushToTalkSettings: createPushToTalkSettings(),
      proactiveSettings: createProactiveSettings({ locale: "en" }),
      scheduleSettings: createScheduleSettings({ locale: "en" }),
      speakingReasonsSettings: createSpeakingReasonsSettings({ locale: "en" }),
    },
    conversationStores: {
      moodStore: createMoodStore(),
    },
    presetRegistry,
    petWindows: createPetWindows(),
    config: {},
    speaker: {},
    sessionReset: {},
    getEndpoints: () => ({ chat_base_url: chatUrl() }),
  } as never);
  lifecycle.current = createDisposers();
  const app = document.createElement("div");
  await wireSettingsWindow({
    app,
    lifecycle: lifecycle.current,
    presetRegistry,
    createQuickControls,
    wireWindowSettings,
  });
  return { app, presetRegistry };
}

describe("wireSettingsWindow", () => {
  afterEach(async () => {
    lifecycle.current.dispose();
    await settle();
    setLocale("en");
    vi.unstubAllGlobals();
  });

  it("keeps opening on Connection through a locale rebuild after the key connected", async () => {
    let chatUrl = "";
    setLocale("en");
    await open(() => chatUrl);

    chatUrl = "http://localhost:8643/v1";
    setLocale("ko");
    await settle();

    expect(createQuickControls.mock.calls.map(([deps]) => deps.openOnConnection)).toEqual([
      true,
      true,
    ]);
  });

  it("mounts the panel beside the stage, rebuilds only the panel on a new language, and disposes both on close", async () => {
    setLocale("en");
    const { app } = await open(() => "http://localhost:8643/v1");
    const [stage, panelHost] = app.children;

    setLocale("ko");
    await settle();

    expect(stage?.classList.contains("yui-settings-stage")).toBe(true);
    expect([...app.children]).toEqual([stage, panelHost]);
    expect(createQuickControls.mock.calls.map(([deps]) => deps.mount)).toEqual([
      panelHost,
      panelHost,
    ]);
    const panel = createQuickControls.mock.results.at(-1)!.value;
    lifecycle.current.dispose();
    expect(panel.dispose).toHaveBeenCalledOnce();
    expect(app.querySelector(".yui-settings-stage")).toBeNull();
  });

  describe("the stage", () => {
    const shown = (app: HTMLElement) =>
      [".yui-settings-stage__name", ".yui-settings-stage__meta"].map(
        (s) => app.querySelector(s)?.textContent,
      );

    beforeEach(() => {
      localStorage.setItem(
        "yui.presets",
        JSON.stringify({
          active: "default",
          list: [
            { id: "default", name: "Yui" },
            { id: "b", name: "Mio" },
          ],
        }),
      );
      localStorage.setItem("yui.live-window.settings-b", "1");
    });
    afterEach(() => localStorage.clear());

    it.each([
      ["main's", "/settings.html", ["Yui", "Main window"]],
      ["a bound window's", "/settings.html?preset=b", ["Mio", "Window open"]],
    ])("names %s own character over its window state", async (_, url, text) => {
      history.replaceState(null, "", url);
      const { app } = await open(() => "http://localhost:8643/v1");

      await vi.waitFor(() => expect(shown(app)).toEqual(text));
    });
  });

  it("opens the panel on the page and key focus the window's URL asks for", async () => {
    history.replaceState(null, "", "/settings.html?page=connection&focus=chat_key");
    await open(() => "http://localhost:8643/v1");

    const panel = createQuickControls.mock.results.at(-1)!.value;
    expect(panel.open).toHaveBeenCalledExactlyOnceWith({ page: "connection", focus: "chat_key" });
  });

  it("opens an open window's panel on the page and key focus a pet window asks for", async () => {
    history.replaceState(null, "", "/settings.html");
    await open(() => "http://localhost:8643/v1");
    const panel = createQuickControls.mock.results.at(-1)!.value;
    panel.open.mockClear();

    await createSettingsBridge(undefined, { windowKind: "pet" }).emitSettingsPage({
      preset: null,
      page: "connection",
      focus: "chat_key",
    });

    await vi.waitFor(() =>
      expect(panel.open).toHaveBeenCalledExactlyOnceWith({ page: "connection", focus: "chat_key" }),
    );
  });

  it("does not open on Connection while chat is configured at window open", async () => {
    await open(() => "http://localhost:8643/v1");

    expect(createQuickControls.mock.calls[0]![0].openOnConnection).toBe(false);
  });

  it("the STT line's check sends the stored STT key", async () => {
    const requests: { url: string; authorization: string | null }[] = [];
    vi.stubGlobal("fetch", ((input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      requests.push({
        url,
        authorization: new Headers(init?.headers).get("authorization"),
      });
      // The bundled configs load for real, so the window's effective endpoints exist.
      let body = "";
      if (url.startsWith("/configs/")) {
        try {
          body = readFileSync(join(process.cwd(), url), "utf8");
        } catch {
          body = "";
        }
      }
      return Promise.resolve(new Response(body, { status: body ? 200 : 404 }));
    }) as typeof fetch);
    // The real window wiring, so the secret provider the check reads is the one under review.
    const presetRegistry = createPresetRegistry();
    createQuickControls.mockReset();
    createQuickControls.mockImplementation(
      () =>
        ({
          open: vi.fn(),
          dispose: vi.fn(),
          selectedTab: () => "connection",
        }) as never,
    );
    lifecycle.current = createDisposers();
    await wireSettingsWindow({
      app: document.createElement("div"),
      lifecycle: lifecycle.current,
      presetRegistry,
      createQuickControls,
      wireWindowSettings: realWireWindowSettings,
    });

    const deps = createQuickControls.mock.calls.at(-1)![0];
    deps.sttServerSettings.set({ stt_base_url: "https://stt.test/v1" });
    deps.sttKeySettings.setApiKey("stt-key-1841");
    await deps.checkSttServer!();

    const models = requests.find((r) => r.url === "https://stt.test/v1/models");
    expect(models?.authorization).toBe("Bearer stt-key-1841");
  });

  it("injects pushToTalkRow only on an unbound Tauri settings window, and asks for the refusal again on focus", async () => {
    const invoke = vi.fn(async (_command: string, _args?: { event?: string }) => null);
    vi.stubGlobal("__TAURI_INTERNALS__", {
      invoke,
      transformCallback: vi.fn(() => 0),
      metadata: {
        currentWindow: { label: "settings" },
        currentWebview: { label: "settings" },
      },
    });
    vi.stubGlobal("__TAURI_EVENT_PLUGIN_INTERNALS__", { unregisterListener: vi.fn() });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    history.replaceState(null, "", "/settings.html");
    await open(() => "http://localhost:8643/v1");
    expect(typeof createQuickControls.mock.calls[0]![0].pushToTalkRow).toBe("function");

    const asks = () =>
      invoke.mock.calls.filter(([, args]) => args?.event === "yui://push-to-talk-refused-ask")
        .length;
    await vi.waitFor(() => expect(asks()).toBe(1));
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(asks()).toBe(2));

    lifecycle.current.dispose();
    history.replaceState(null, "", "/settings.html?preset=b");
    await open(() => "http://localhost:8643/v1");
    expect(createQuickControls.mock.calls[0]![0].pushToTalkRow).toBeUndefined();

    lifecycle.current.dispose();
    await settle();
    vi.unstubAllGlobals();
    history.replaceState(null, "", "/settings.html");
    await open(() => "http://localhost:8643/v1");
    expect(createQuickControls.mock.calls[0]![0].pushToTalkRow).toBeUndefined();
  });
});
