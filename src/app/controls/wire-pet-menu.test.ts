// @vitest-environment jsdom
/** The pet window's Character menu wiring: an open menu follows a change of body, voice, base pace, and what Things to do can open. */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createWindowPicture } from "../../features/noticing/dispatcher/window-picture";
import { createVrmSelection } from "../../io/assets/vrm-selection";
import { createSpeakerSelection } from "../../io/voice/voices/speaker-selection";
import { createLogger } from "../../logger";
import { createBasePaceSettings } from "../../settings/active-hours/base-pace-settings";
import { createEndpointsSettings } from "../../settings/backend/endpoints-settings";
import { createScreenshotSettings } from "../../settings/capture/screenshot-settings";
import { createDecisionHealthSettings } from "../../settings/noticing/decision-health-settings";
import { createDecisionKeySettings } from "../../settings/noticing/decision-key-settings";
import { createNoticingSettings } from "../../settings/noticing/noticing-settings";
import { createNoticingTimingSettings } from "../../settings/noticing/noticing-timing-settings";
import { createFlagSettings } from "../../settings/persisted-store";
import { createExcludedAppsSettings } from "../../settings/playful/excluded-apps-settings";
import { createRestSettings } from "../../settings/rest/rest-settings";
import { createStatusLabel } from "../../ui/chips/status-label";
import { createVoiceInputStatus } from "../../ui/chips/voice-input-status";
import { wirePetMenu } from "./wire-pet-menu";

const MONITOR = { bounds: { x: 0, y: 0, width: 1440, height: 900 }, scaleFactor: 2 };
const KNOBS = {
  hysteresis_margin_px: 12,
  poll_interval_ms: 50,
  debounce_samples: 2,
  alpha_threshold: 0.1,
};
const FRAME = { x: 300, y: 517, width: 400, height: 600 };

let stage: HTMLElement;
let overlay: HTMLElement;
const teardowns: Array<() => void> = [];

beforeEach(() => {
  document.body.innerHTML = "";
  stage = document.body.appendChild(document.createElement("div"));
  overlay = document.body.appendChild(document.createElement("div"));
  (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
});

afterEach(() => {
  for (const teardown of teardowns.splice(0)) teardown();
  delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  vi.useRealTimers();
});

function observable(value: boolean) {
  const listeners = new Set<(value: boolean) => void>();
  return {
    get: () => value,
    set(next: boolean) {
      value = next;
      for (const cb of listeners) cb(next);
    },
    subscribe(cb: (value: boolean) => void) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
  };
}

function wired() {
  const vrmSelection = createVrmSelection({
    available: [
      { id: "yui", label: "Yui", url: "/vrms/yui.vrm", source: "bundled" },
      { id: "aria", label: "Aria", url: "/vrms/aria.vrm", source: "bundled" },
    ],
    defaultValue: "/vrms/yui.vrm",
  });
  const speakerSelection = createSpeakerSelection({
    available: [
      { id: "natsume", label: "Natsume", ref_url: "/references/natsume.wav" },
      { id: "ayase", label: "Ayase", ref_url: "/references/ayase.wav" },
    ],
    defaultValue: "natsume",
  });
  const basePaceSettings = createBasePaceSettings();
  const restSettings = createRestSettings();
  const endpointsSettings = createEndpointsSettings();
  const unifiedChatSwitch = createFlagSettings(false);
  const keys = createDecisionKeySettings();
  const noticingSettings = createNoticingSettings({ keys });
  const screenshotSettings = createScreenshotSettings();
  const pictures = createWindowPicture({
    capture: async () => ({ ok: false, reason: "window_capture_failed" }),
    now: () => Date.now(),
    pictureIntervalMs: () => 180_000,
    log: createLogger("test"),
  });
  const statusLabel = createStatusLabel({
    mount: overlay,
    voice: createVoiceInputStatus(),
    settings: screenshotSettings,
  });
  teardowns.push(() => statusLabel.dispose());
  const busy = observable(false);
  const unified = observable(false);
  const emitted: Array<{ type: string; id?: string; state?: Record<string, unknown> }> = [];
  let letterRows: Array<{ read_at: number | null }> = [];
  const letterListeners = new Set<() => void>();
  const letters = {
    open: () => letterRows,
    subscribe: (cb: () => void) => {
      letterListeners.add(cb);
      return () => void letterListeners.delete(cb);
    },
    set(rows: Array<{ read_at: number | null }>) {
      letterRows = rows;
      for (const cb of letterListeners) cb();
    },
  };
  const openLetters = vi.fn();
  let receive: ((message: never) => void) | null = null;
  const bridge = {
    emitCharacterMenu: (message: { type: string; id?: string; state?: Record<string, unknown> }) =>
      void emitted.push(message),
    onCharacterMenu: (callback: (message: never) => void) => {
      receive = callback;
      return () => {
        receive = null;
      };
    },
  };
  const locomotion = {
    hold: vi.fn(),
    abortTravel: vi.fn(async () => {}),
    frame: {
      frameWindow: () => ({
        frame: async () => FRAME,
        moveTo: vi.fn(async () => {}),
        setFrame: vi.fn(async () => {}),
      }),
      listMonitors: async () => [
        { ...MONITOR, workArea: { x: 0, y: 25, width: 1440, height: 875 } },
      ],
    },
  };
  wirePetMenu({
    register: (teardown: () => void) => void teardowns.push(teardown),
    stage,
    surfaces: {
      el: overlay,
      isInputOpen: () => false,
      summonInput: vi.fn(),
      dismissInput: vi.fn(),
      popover: { isBusy: busy.get, onBusyChange: busy.subscribe },
    },
    unifiedShown: { get: unified.get, subscribe: unified.subscribe },
    host: {
      boundId: null,
      name: () => "Yui",
      petWindows: { close: vi.fn() },
      threadsWindow: null,
      emitThreadsOpenRequest: vi.fn(),
      announceSessionReset: vi.fn(),
    },
    renderer: {
      getTapPoints: () => ({
        head: { x: 200, y: 150 },
        chest: { x: 200, y: 260 },
        hips: null,
        charHpx: 400,
      }),
      getSilhouetteBounds: () => ({ left: 120, top: 90, right: 280, bottom: 600 }),
    },
    locomotion: locomotion as never,
    config: {
      get: () => ({ avatar: { hit_test: KNOBS }, endpoints: { chat_api: "chat_completions" } }),
    } as never,
    bridge: bridge as never,
    activeHours: { rest: () => null, subscribeRest: () => () => {} },
    relationShift: { shown: () => null, subscribeShown: () => () => {} },
    settings: {
      restSettings,
      basePaceSettings,
      unifiedChatSwitch,
      endpointsSettings,
      noticingSettings,
      noticingTimingSettings: createNoticingTimingSettings(),
      decisionHealthSettings: createDecisionHealthSettings(),
      decisionKeySettings: keys,
      excludedAppsSettings: createExcludedAppsSettings(),
      screenshotSettings,
    },
    noticing: {
      takesOver: () => false,
      get lastPicture() {
        return pictures.lastPicture;
      },
      subscribeLastPicture: pictures.subscribe,
    },
    agentConnected: { get: () => true, subscribe: () => () => {} },
    frontApp: () => undefined,
    subscribeFrontApp: () => () => {},
    statusLabel,
    stepAside: vi.fn(),
    clickThrough: { get: () => ({ enabled: false }), setEnabled: vi.fn() },
    voiceInputStatus: { get: () => ({ state: "idle" }), set: vi.fn() },
    openSettings: vi.fn(),
    vrm: { vrmSelection, swapVrm: vi.fn(async () => {}) },
    speaker: { speakerSelection, swapSpeaker: vi.fn(async () => {}) },
    conversation: { sessionDiagnostics: {} as never, chatHistoryStore: {} as never },
    webSocketClient: undefined,
    threads: null,
    letters,
    openLetters,
    stopTurn: vi.fn(),
    clearLocalAccess: vi.fn(),
    playful: {
      handleResisted: vi.fn(),
      getResistibleActions: () => [],
      quitTake: {
        request: vi.fn(async () => {}),
        putBack: vi.fn(),
        hover: vi.fn(),
        drop: vi.fn(),
        hold: () => undefined,
        holding: () => ({ kind: null }),
        subscribe: () => () => {},
        dispose: vi.fn(),
      },
    },
    notice: { show: vi.fn(), clear: vi.fn() },
  } as never);
  const openMenu = async () => {
    stage.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(emitted.some((m) => m.type === "open")).toBe(true));
    const open = emitted.find((m) => m.type === "open")!;
    receive?.({ type: "shown", id: open.id } as never);
    return open.id!;
  };
  return {
    emitted,
    vrmSelection,
    speakerSelection,
    basePaceSettings,
    noticingSettings,
    pictures,
    statusLabel,
    busy,
    unified,
    letters,
    openLetters,
    receive: (message: never) => receive?.(message),
    openMenu,
  };
}

it("an open Character menu follows a change of the body, the voice and the base pace", async () => {
  const { emitted, vrmSelection, speakerSelection, basePaceSettings, openMenu } = wired();
  const id = await openMenu();
  const lastState = () =>
    emitted.filter((m) => m.type === "state" && m.id === id).at(-1)?.state as
      | { body: string; voice: string; pace: string }
      | undefined;

  vrmSelection.select("aria");
  expect(lastState()?.body).toBe("aria");

  speakerSelection.select("ayase");
  expect(lastState()?.voice).toBe("ayase");

  basePaceSettings.setPace("high");
  expect(lastState()?.pace).toBe("high");
});

it("an open Character menu follows a running turn and the Unified chat window for Things to do", async () => {
  const { emitted, busy, unified, openMenu } = wired();
  const id = await openMenu();
  const things = () =>
    emitted.filter((m) => m.type === "state" && m.id === id).map((m) => m.state?.things);

  busy.set(true);
  busy.set(false);
  unified.set(true);

  expect(things()).toEqual(["ready", "busy", "ready", null]);
});

it("redraws an open Character menu when the unread letters change and opens the letters on a Letters pick", async () => {
  const { emitted, letters, openLetters, receive, openMenu } = wired();
  const id = await openMenu();
  const lastUnread = () =>
    emitted.filter((m) => m.type === "state" && m.id === id).at(-1)?.state?.lettersUnread;

  letters.set([{ read_at: null }, { read_at: 1 }]);
  const unread = lastUnread();
  receive({ type: "action", id, action: "letters" } as never);

  expect([unread, openLetters.mock.calls.length]).toEqual([1, 1]);
});

it("shows the quiet capture icon when a picture is read and clears Last picture from the menu when the picture store forgets it", async () => {
  const { emitted, noticingSettings, pictures, statusLabel, receive } = wired();
  noticingSettings.setKey("google", "key");
  noticingSettings.setAccepted("google", true);
  noticingSettings.setEnabled(true);
  noticingSettings.setSendWindowImage(true);

  pictures.read({ app: "VS Code", title: "App.tsx", small: "data:,s", large: "data:,l" });
  const captureBtn = statusLabel.el.querySelector<HTMLButtonElement>('[data-status-btn="capture"]');
  expect(captureBtn).not.toBeNull();
  expect(captureBtn?.getAttribute("aria-expanded")).toBe("false");

  statusLabel.el.querySelector<HTMLButtonElement>('[data-status-btn="noticing"]')?.click();
  await vi.waitFor(() => expect(emitted.some((m) => m.type === "open")).toBe(true));
  const opened = emitted.find((m) => m.type === "open")!;
  expect(opened.state?.substatus).toBe("Last picture: VS Code, just now");
  receive({ type: "shown", id: opened.id } as never);

  pictures.forget();
  const updated = emitted.filter((m) => m.type === "state" && m.id === opened.id).at(-1);
  expect(updated?.state?.substatus).toBeUndefined();
});
