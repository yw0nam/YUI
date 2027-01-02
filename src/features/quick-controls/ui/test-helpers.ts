// @vitest-environment jsdom
/**
 * Shared setup for the quick-controls test suite (split from quick-controls.test.ts):
 * in-memory storages, minimal option stubs, and real store factories.
 * Importing this module also installs the jsdom CSS.escape polyfill.
 */

import { fireEvent } from "@testing-library/react";
import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, vi } from "vitest";
import type { AvatarOption } from "../../../config/validators/avatar/types";
import { createVrmSelection } from "../../../io/assets/vrm-selection";
import type { WebSocketClientState } from "../../../io/chat/websocket/websocket-client";
import type { McpHost, McpHostManage, PluginHostSnapshot } from "../../../io/mcp-host/mcp-host";
import {
  createSpeakerSelection,
  type SpeakerOption,
} from "../../../io/voice/voices/speaker-selection";
import { createTextSizeSettings } from "../../../settings/appearance/text-size-settings";
import { createThemeSettings } from "../../../settings/appearance/theme-settings";
import { createLipsyncSettings } from "../../../settings/avatar/lipsync-settings";
import {
  type AgentSettings,
  type AgentStorage,
  createAgentSettings,
} from "../../../settings/backend/agent-settings";
import {
  createChatKeySettings,
  createSttKeySettings,
  createTtsKeySettings,
} from "../../../settings/backend/api-key-settings";
import {
  createEndpointsSettings,
  type EndpointOverrides,
} from "../../../settings/backend/endpoints-settings";
import { createSttServerSettings } from "../../../settings/backend/stt-server-settings";
import { createWorkflowSettings } from "../../../settings/backend/workflow-settings";
import { createProactiveSettings } from "../../../settings/cues/proactive-settings";
import { createScheduleSettings } from "../../../settings/cues/schedule-settings";
import { createUserNameSettings } from "../../../settings/identity/user-name-settings";
import { createFlagSettings } from "../../../settings/persisted-store";
import { createExcludedAppsSettings } from "../../../settings/playful/excluded-apps-settings";
import { createRestSettings } from "../../../settings/rest/rest-settings";
import { createFillerSettings } from "../../../settings/voice/filler-settings";
import { createVoiceOutput, type VoiceOutput } from "../../../settings/voice/output/voice-output";
import { createReadingsSettings } from "../../../settings/voice/readings-settings";
import { createTtsParamsSettings } from "../../../settings/voice/tts-params/tts-params-settings";
import { createVadSettings } from "../../../settings/voice/vad-settings";
import { type ConnectionSection, createConnectionSection } from "./connection/connection-section";
import type { WebSocketClientPanelPort } from "./connection/websocket-client-port";
import { TabAdvanced } from "./tabs/tab-advanced";

// jsdom 29 lacks CSS.escape (browsers have it) — polyfill so selector-escaping paths run.
// Escapes ASCII chars that aren't safe identifier chars; non-ASCII passes through (safe unescaped).
if (typeof (globalThis as { CSS?: { escape?: unknown } }).CSS?.escape !== "function") {
  (globalThis as { CSS?: { escape: (s: string) => string } }).CSS = {
    escape: (value: string) =>
      // biome-ignore lint/suspicious/noControlCharactersInRegex: the polyfill must match the C0 control range to escape it.
      String(value).replace(/[\x00-\x7f]/g, (ch) => (/[a-zA-Z0-9_-]/.test(ch) ? ch : `\\${ch}`)),
  };
}

// Counts the subscriptions a store hands out and how many of them are released.
export function countSubscriptions(store: { subscribe(cb: never): () => void }): {
  taken: number;
  released: number;
} {
  const counts = { taken: 0, released: 0 };
  const real = store.subscribe.bind(store) as (cb: unknown) => () => void;
  vi.spyOn(store, "subscribe").mockImplementation(((cb: unknown) => {
    counts.taken += 1;
    const off = real(cb);
    return () => {
      counts.released += 1;
      off();
    };
  }) as never);
  return counts;
}

// In-memory AgentStorage so each test starts from a clean store.
export function inMemoryAgentStorage(): AgentStorage {
  let value: AgentSettings | null = null;
  return {
    load: () => (value ? { ...value } : null),
    save: (s) => {
      value = { ...s };
    },
  };
}

// In-memory ApiKeyStorage so stt/tts key stores don't share localStorage in tests.
export function inMemoryApiKeyStorage(): import("../../../settings/backend/api-key-settings").ApiKeyStorage {
  let value: { apiKey: string } | null = null;
  return {
    load: () => (value ? { ...value } : null),
    save: (s) => {
      value = { ...s };
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Minimal stubs for existing required options
// ─────────────────────────────────────────────────────────────────────────────

export function makeSettings() {
  const state = {
    enabled: false,
    allowRequests: false,
    source: { kind: "monitor" as const, index: 0 },
  };
  return {
    get: () => state,
    current: () => state,
    setEnabled: vi.fn(),
    setAllowRequests: vi.fn(),
    setSource: vi.fn(),
    reloadFromStorage: vi.fn(),
    subscribe: vi.fn(() => () => {}),
    dispose: vi.fn(),
  };
}

function makeSourceProvider() {
  return {
    listMonitors: async () => [],
    frontWindowSupported: async () => true,
    screenRecording: async (): Promise<"granted" | "denied" | "unknown"> => "unknown",
  };
}

function makeVoiceStatus() {
  return {
    get: () => ({
      state: "idle" as const,
      detail: "Voice input is off",
      visible: false,
    }),
    set: vi.fn(),
    subscribe: vi.fn(() => () => {}),
    dispose: vi.fn(),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

// Build a real createVrmSelection over an explicit manifest (default Carlotta).
export function makeVrmSelection(ids: string[] = ["carlotta", "aria", "mirai"]) {
  const available: AvatarOption[] = ids.map((id) => ({
    id,
    label: id.charAt(0).toUpperCase() + id.slice(1),
    url: `/vrms/${id}.vrm`,
    source: "bundled",
  }));
  return createVrmSelection({ available, defaultValue: available[0].url });
}

// A user (imported) option mirroring vrm-import's output shape.
export const USER_OPTION: AvatarOption = {
  id: "cat",
  label: "깜냥이",
  url: "asset://localhost/app-data/vrms/cat.vrm",
  source: "user",
};

// Build a real createSpeakerSelection over an explicit manifest (default first id).
export function makeSpeakerSelection(ids: string[] = ["natsume", "ayase", "rena"]) {
  const available: SpeakerOption[] = ids.map((id) => ({
    id,
    label: id.charAt(0).toUpperCase() + id.slice(1),
    ref_url: `/references/${id}.wav`,
  }));
  return createSpeakerSelection({ available, defaultValue: available[0].id });
}

// A user (imported) voice mirroring voice-import's output shape.
export const USER_VOICE: SpeakerOption = {
  id: "myvoice",
  label: "내 목소리",
  ref_url: "asset://localhost/app-data/references/myvoice/clip.mp3",
  source: "user",
};

/** Her voice as the panel reads it, over the given switch and Rest record. */
export function makeVoiceOutput(
  ttsSettings = createFlagSettings(true),
  restSettings = createRestSettings(),
): VoiceOutput {
  return createVoiceOutput({ ttsSettings, restSettings });
}

export function defaultQcArgs(mount: HTMLElement) {
  return {
    mount,
    settings: makeSettings(),
    idleThrottleSettings: createFlagSettings(true),
    stepAsidePresentationsSettings: createFlagSettings(true),
    playfulReactionsSettings: createFlagSettings(true),
    windowPushOtherAppsSettings: createFlagSettings(false),
    mouthTapeSettings: createFlagSettings(true),
    excludedAppsSettings: createExcludedAppsSettings(),
    windows: false,
    relationsSwitch: createFlagSettings(true),
    sourceProvider: makeSourceProvider(),
    voiceStatus: makeVoiceStatus(),
    lipsync: createLipsyncSettings(),
    vad: createVadSettings(),
    readingsSettings: createReadingsSettings(),
    onGainPreview: vi.fn(),
    onGainPreviewEnd: vi.fn(),
    onRelationPreview: vi.fn(),
    agentSettings: createAgentSettings({ storage: inMemoryAgentStorage() }),
    userNameSettings: createUserNameSettings({ storage: undefined }),
    themeSettings: createThemeSettings(),
    textSizeSettings: createTextSizeSettings(),
    endpointsSettings: createEndpointsSettings(),
    sttServerSettings: createSttServerSettings(),
    proactiveSettings: createProactiveSettings(),
    scheduleSettings: createScheduleSettings(),
    workflowSettings: createWorkflowSettings(),
    chatKeySettings: createChatKeySettings(),
    sttKeySettings: createSttKeySettings({ storage: inMemoryApiKeyStorage() }),
    ttsKeySettings: createTtsKeySettings({ storage: inMemoryApiKeyStorage() }),
    onEditTarget: vi.fn(),
    vrmSelection: createVrmSelection({
      available: [
        { id: "carlotta", label: "Carlotta", url: "/vrms/carlotta.vrm", source: "bundled" },
      ],
      defaultValue: "/vrms/carlotta.vrm",
    }),
    swapVrm: vi.fn(async () => {}),
    importVrm: vi.fn(async () => {}),
    removeUserVrm: vi.fn(async () => {}),
    speakerSelection: createSpeakerSelection({
      available: [{ id: "natsume", label: "Natsume", ref_url: "/references/natsume.wav" }],
      defaultValue: "natsume",
    }),
    swapSpeaker: vi.fn(async () => {}),
    refreshSpeaker: vi.fn(async () => {}),
    pickVoiceImport: vi.fn(async () => null),
    dropVoiceImport: vi.fn(async () => null),
    commitVoiceImport: vi.fn(async () => {}),
    removeVoice: vi.fn(async () => {}),
    canManageVoices: () => true,
    canReuploadVoices: () => true,
    canPasteVoiceId: () => false,
    importPreset: vi.fn(async () => null),
    importDroppedPreset: vi.fn(async () => "busy" as const),
    importBusy: { isBusy: () => false, subscribe: () => () => {} },
    exportPresetFile: vi.fn(async () => "cancelled" as const),
    exportCardPng: vi.fn(async () => "cancelled" as const),
    inspectPresetVrm: vi.fn(async () => ({ license: "allowed" as const, bytes: 0 })),
    removeCardThumbnail: vi.fn(async () => {}),
    fillerSettings: createFillerSettings(),
    ttsParamsSettings: createTtsParamsSettings(),
  };
}

/** A fake MCP host that publishes `emit`'s snapshots, and managing commands that resolve. */
export function fakePlugins(initial: PluginHostSnapshot | null = null) {
  let latest = initial;
  const listeners = new Set<(snapshot: PluginHostSnapshot) => void>();
  const host: McpHost = {
    snapshot: () => latest,
    call: vi.fn(),
    cancel: vi.fn(),
    skill: vi.fn(),
    readSnapshot: vi.fn(),
    agentPreview: vi.fn(),
    agentToken: vi.fn(),
    agentPut: vi.fn(),
    agentRemove: vi.fn(),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const manage = {
    catalog: vi.fn<McpHostManage["catalog"]>(async () => []),
    install: vi.fn<McpHostManage["install"]>(async () => {}),
    remove: vi.fn<McpHostManage["remove"]>(async () => {}),
    enable: vi.fn<McpHostManage["enable"]>(async () => {}),
    disable: vi.fn<McpHostManage["disable"]>(async () => {}),
    addLocal: vi.fn<McpHostManage["addLocal"]>(async () => null),
    retry: vi.fn<McpHostManage["retry"]>(async () => {}),
    logTail: vi.fn<McpHostManage["logTail"]>(async () => []),
    revealLog: vi.fn<McpHostManage["revealLog"]>(async () => {}),
  };
  const emit = (snapshot: PluginHostSnapshot): void => {
    latest = snapshot;
    for (const listener of listeners) listener(snapshot);
  };
  return { host, manage, emit };
}

/** Presses a Slider's control at `at` (0 to 1 of its width); a press previews, a release commits. */
export function pressSlider(input: HTMLElement, at: number) {
  const control = input.closest<HTMLElement>(".yui-slider__control")!;
  control.getBoundingClientRect = () =>
    ({ left: 0, right: 100, width: 100, top: 0, bottom: 10, height: 10, x: 0, y: 0 }) as DOMRect;
  control.setPointerCapture = () => {};
  control.hasPointerCapture = () => false;
  let last = at;
  const point = () => ({ clientX: last * 100, clientY: 5, pointerId: 1 });
  fireEvent.pointerDown(control, { button: 0, ...point() });
  return {
    moveTo(fraction: number): void {
      last = fraction;
      fireEvent.pointerMove(document, { buttons: 1, ...point() });
    },
    release(): void {
      fireEvent.pointerUp(document, point());
    },
  };
}

/** The items of the open popup; a closed popup stays mounted under a hidden positioner. */
const openOptions = () =>
  [...document.querySelectorAll<HTMLElement>('[role="option"]')].filter(
    (o) => !o.closest("[hidden]"),
  );

/** Opens a Select from its trigger and picks the option with this name; Base UI takes an item's click only after a pointer press on it. */
export async function pickOption(trigger: Element, name: string): Promise<void> {
  await act(async () => {
    fireEvent.click(trigger);
  });
  const option = openOptions().find((o) => o.textContent === name);
  if (!option) throw new Error(`no option named ${name}`);
  await act(async () => {
    fireEvent.pointerDown(option);
    fireEvent.click(option);
  });
}

/** The option names a Select's popup lists: it opens, is read, and closes again on Escape. */
export async function optionNames(trigger: Element): Promise<(string | null)[]> {
  await act(async () => {
    fireEvent.click(trigger);
  });
  const names = openOptions().map((o) => o.textContent);
  await act(async () => {
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  });
  return names;
}

export { hoverTip, keyboardFocus, shownTip } from "../../../ui/controls/tooltip/tip-test-helpers";

/** Renders a page controller's view into the document, as the panel does; `el` is the page's element. */
export function renderPage<P extends { view(): ReactNode }>(
  page: P,
): P & { el: HTMLElement; unmount(): void } {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => root.render(page.view()));
  return Object.assign(page, {
    el: host.firstElementChild as HTMLElement,
    unmount(): void {
      act(() => root.unmount());
      host.remove();
    },
  });
}

/** A WebSocket client port a test drives: `emit` delivers a state to the page, `reconnectNow` is a spy. */
export function fakeWebSocketPort(initial: WebSocketClientState = { kind: "disconnected" }) {
  let state = initial;
  const listeners = new Set<(s: WebSocketClientState) => void>();
  return {
    getState: () => state,
    onState(cb: (s: WebSocketClientState) => void) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    sendReset: () => true,
    reconnectNow: vi.fn(),
    emit(next: WebSocketClientState): void {
      state = next;
      act(() => {
        for (const cb of listeners) cb(next);
      });
    },
  };
}

/** The clipboard as the page writes to it: `writes` holds each text; `refuse` makes the next writes fail. */
export function stubClipboard() {
  const writes: string[] = [];
  let refused = false;
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        if (refused) throw new Error("denied");
        writes.push(text);
      },
    },
  });
  return {
    writes,
    refuse: () => {
      refused = true;
    },
  };
}

/** Renders a connection as its tab does: the group, then its fields in Advanced. */
export const renderConnection = (section: ConnectionSection) =>
  renderPage({
    ...section,
    view: () =>
      createElement(
        "div",
        null,
        section.card(),
        createElement(TabAdvanced, null, section.fields()),
      ),
  });

/** The connection group and its fields in Advanced over fresh stores, rendered as the tab does; `fetch` answers every request they send. */
export function buildConnection(
  o: {
    fetch?: typeof globalThis.fetch;
    webSocketClient?: WebSocketClientPanelPort;
    getEndpointDefaults?: () => EndpointOverrides | undefined;
    stores?: (s: {
      endpointsSettings: ReturnType<typeof createEndpointsSettings>;
      chatKeySettings: ReturnType<typeof createChatKeySettings>;
    }) => void;
  } = {},
) {
  const endpointsSettings = createEndpointsSettings();
  const chatKeySettings = createChatKeySettings();
  o.stores?.({ endpointsSettings, chatKeySettings });
  const fetchMock = vi.fn<typeof globalThis.fetch>(
    o.fetch ?? (async () => new Response("{}", { status: 500 })),
  );
  const onConnected = vi.fn();
  const openVoice = vi.fn();
  const onTalk = vi.fn();
  const section = createConnectionSection({
    endpointsSettings,
    chatKeySettings,
    agentSettings: createAgentSettings({ storage: inMemoryAgentStorage() }),
    getEndpointDefaults: o.getEndpointDefaults,
    getFetch: async () => fetchMock,
    getChatApiKey: async () => chatKeySettings.get().apiKey,
    webSocketClient: o.webSocketClient,
    onConnected,
    openVoice,
    onTalk,
    log: { debug() {}, info() {}, warn() {}, error() {} },
  });
  const page = renderConnection(section);
  const el = page.el;
  /** The elements matching `selector` that no closed disclosure or hidden ancestor hides. */
  const shown = (selector: string) =>
    [...el.querySelectorAll<HTMLElement>(selector)].filter(
      (node) => !node.closest("[hidden], details:not([open])"),
    );
  const text = (selector: string) => shown(selector).map((node) => node.textContent);
  const button = (name: string) => {
    const buttons = shown("button");
    expect(buttons.map((b) => b.textContent)).toContain(name);
    return buttons.find((b) => b.textContent === name) as HTMLButtonElement;
  };
  return {
    page,
    el,
    endpointsSettings,
    chatKeySettings,
    fetchMock,
    onConnected,
    openVoice,
    onTalk,
    shown,
    text,
    button,
    hand: () => el.querySelector<HTMLDetailsElement>("details.yui-tabadvanced__fold")!,
    /** Picks a card of the connect card. */
    pick: (name: string) => {
      const radios = shown('[role="radio"]');
      expect(radios.map((r) => r.textContent)).toContain(name);
      act(() => fireEvent.click(radios.find((r) => r.textContent === name)!));
    },
    click: (name: string) => act(() => button(name).click()),
    entered: () => act(() => page.entered()),
    /** Lets the page's requests and their answers run. */
    settle: async () => {
      for (let i = 0; i < 3; i++) await act(() => new Promise<void>((r) => setTimeout(r, 0)));
    },
  };
}
