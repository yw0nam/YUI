// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WindowKind } from "../../io/bridge/core/bridge-core";
import { createSettingsBridge } from "../../io/bridge/settings-bridge";
import {
  broadcastSyncStores,
  createSettingsStores,
  reloadSyncStores,
  type SyncedStore,
} from "../../settings/settings-stores";
import { createVoiceInputStatus } from "../../ui/chips/voice-input-status";
import { getLocale, setLocale } from "../../ui/i18n";
import { createConversationStores } from "../settings/conversation-stores";
import { wireCrossWindowSync, wireDevtoolsSync, wireSettingsWindowSync } from "./wire-cross-window";

const noopLog = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never;

type TauriEvent = { event: string; id: number; payload: unknown };
type TauriHandler = (event: TauriEvent) => void;

// The Tauri event bus is the only fake: real bridges, stores, locale and wiring run on top.
const tauri = vi.hoisted(() => {
  const frames: Array<{ name: string; payload: unknown }> = [];
  const listeners = new Map<string, Set<TauriHandler>>();
  const emit = vi.fn<typeof import("@tauri-apps/api/event").emit>();
  const listen = vi.fn<typeof import("@tauri-apps/api/event").listen>();
  return { frames, listeners, emit, listen };
});
vi.mock("@tauri-apps/api/event", () => ({ emit: tauri.emit, listen: tauri.listen }));

const cleanups: Array<() => void> = [];

const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

const framesNamed = (name: string): Array<{ name: string; payload: unknown }> =>
  tauri.frames.filter((frame) => frame.name === name);

const envelopeOf = (frame: { name: string; payload: unknown }) =>
  frame.payload as { __preset: string; __src: string; __kind: string; payload: unknown };

const kindsNamed = (name: string): string[] =>
  framesNamed(name).map((frame) => envelopeOf(frame).__kind);

async function makeBridge(
  windowKind: WindowKind,
): Promise<ReturnType<typeof createSettingsBridge>> {
  const bridge = createSettingsBridge(undefined, { windowKind });
  cleanups.push(() => bridge.dispose());
  await bridge.listening();
  return bridge;
}

beforeEach(() => {
  tauri.frames.length = 0;
  tauri.listeners.clear();
  tauri.emit.mockImplementation(async (name, payload) => {
    tauri.frames.push({ name, payload });
    for (const cb of [...(tauri.listeners.get(name) ?? [])]) {
      cb({ event: name, id: 0, payload });
    }
  });
  tauri.listen.mockImplementation(async (name, handler) => {
    let set = tauri.listeners.get(name);
    if (!set) {
      set = new Set();
      tauri.listeners.set(name, set);
    }
    const cb = handler as unknown as TauriHandler;
    set.add(cb);
    return () => {
      set!.delete(cb);
    };
  });
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  localStorage.clear();
  setLocale("en");
});

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) fn();
  await settle();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setLocale("en");
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("wireCrossWindowSync", () => {
  const makeDeps = () => {
    const renderer = { setMouthOpen: vi.fn(), stopMouth: vi.fn() };
    const voiceInputStatus = createVoiceInputStatus();
    const log = { info: vi.fn(), warn: () => {}, error: () => {}, debug: () => {} };
    const stores = createSettingsStores();
    const conversation = createConversationStores();
    cleanups.push(() => {
      for (const store of Object.values(stores)) store.dispose();
      for (const store of Object.values(conversation)) store.dispose();
    });
    return { renderer, voiceInputStatus, log, stores, conversation };
  };

  it.each([
    true,
    false,
  ])("every pet opens mouth preview while only main opens voice (bound: %s)", async (bound) => {
    const deps = makeDeps();
    const wired = wireCrossWindowSync({ ...deps, bound });
    cleanups.push(wired.dispose);
    await wired.bridge.listening();
    const sibling = await makeBridge("settings");

    sibling.emitMouthPreview(0.5);
    await settle();
    expect(deps.renderer.setMouthOpen).toHaveBeenCalledWith(0.5);
    sibling.emitMouthPreview(null);
    await settle();
    expect(deps.renderer.stopMouth).toHaveBeenCalledOnce();

    sibling.emitVoiceSet(true);
    await settle();
    expect(deps.voiceInputStatus.get().state).toBe(bound ? "idle" : "listening");

    const reloadSpy = vi.spyOn(deps.stores.climbSettings, "reloadFromStorage");
    sibling.emitSettingsChanged();
    await settle();
    expect(reloadSpy).toHaveBeenCalledOnce();
    reloadSpy.mockRestore();
  });

  it("wires storage sync to reload exactly the stores classified for reload", () => {
    const deps = makeDeps();
    const allStores = [
      ...Object.values(deps.stores),
      ...Object.values(deps.conversation),
    ] as SyncedStore[];
    const reloadSpies = allStores.map((store) => vi.spyOn(store, "reloadFromStorage"));
    const wired = wireCrossWindowSync(deps as never);
    cleanups.push(wired.dispose);

    window.dispatchEvent(new Event("storage"));

    const reloadedStores = new Set(
      allStores.filter((_store, index) => reloadSpies[index]!.mock.calls.length > 0),
    );
    const expectedStores = new Set([
      ...reloadSyncStores(deps.stores),
      ...Object.values(deps.conversation),
    ]);
    expect(reloadedStores.size).toBe(expectedStores.size);
    expect(reloadedStores).toEqual(expectedStores);
    for (const spy of reloadSpies) spy.mockRestore();
  });

  it("subscribes the settings broadcast set plus the conversation transcript, signal history, relations, Mood, Together and letters", () => {
    const deps = makeDeps();
    const allStores = [
      ...Object.values(deps.stores),
      ...Object.values(deps.conversation),
    ] as SyncedStore[];
    const subscribeSpies = allStores.map((store) => vi.spyOn(store, "subscribe"));
    const wired = wireCrossWindowSync(deps as never);
    cleanups.push(wired.dispose);

    const subscribedStores = new Set(
      allStores.filter((_store, index) => subscribeSpies[index]!.mock.calls.length > 0),
    );
    const expectedStores = new Set([
      ...broadcastSyncStores(deps.stores),
      deps.conversation.chatHistoryStore,
      deps.conversation.signalHistoryStore,
      deps.conversation.relationsStore,
      deps.conversation.moodStore,
      deps.conversation.togetherStore,
      deps.conversation.lettersStore,
    ]);
    expect(subscribedStores.size).toBe(expectedStores.size);
    expect(subscribedStores).toEqual(expectedStores);

    for (const spy of subscribeSpies) spy.mockRestore();
  });

  it("routes mouth preview to the renderer", async () => {
    const deps = makeDeps();
    const wired = wireCrossWindowSync(deps as never);
    cleanups.push(wired.dispose);
    await wired.bridge.listening();
    const sibling = await makeBridge("settings");

    sibling.emitMouthPreview(0.5);
    await settle();
    expect(deps.renderer.setMouthOpen).toHaveBeenCalledWith(0.5);
    sibling.emitMouthPreview(null);
    await settle();
    expect(deps.renderer.stopMouth).toHaveBeenCalledOnce();
  });

  it("routes the voice toggle to voiceInputStatus and logs it", async () => {
    const deps = makeDeps();
    const wired = wireCrossWindowSync(deps as never);
    cleanups.push(wired.dispose);
    await wired.bridge.listening();
    const sibling = await makeBridge("settings");

    sibling.emitVoiceSet(true);
    await settle();
    expect(deps.voiceInputStatus.get().state).toBe("listening");
    expect(deps.log.info).toHaveBeenCalledWith(
      "voice_toggle_received",
      expect.objectContaining({ on: true }),
    );

    sibling.emitVoiceSet(false);
    await settle();
    expect(deps.voiceInputStatus.get().state).toBe("idle");
  });

  it("publishes voice status changes through the bridge", async () => {
    const deps = makeDeps();
    const wired = wireCrossWindowSync(deps as never);
    cleanups.push(wired.dispose);
    await wired.bridge.listening();
    const sibling = await makeBridge("settings");
    const states: unknown[] = [];
    sibling.onVoiceState((snapshot) => states.push(snapshot));
    await sibling.listening();
    await settle();

    deps.voiceInputStatus.set("listening");
    await settle();

    expect(states).toEqual([{ state: "listening" }]);
  });

  it("dispose tears down storage sync and the bridge", async () => {
    const deps = makeDeps();
    const wired = wireCrossWindowSync(deps as never);
    cleanups.push(wired.dispose);
    await wired.bridge.listening();
    const sibling = await makeBridge("settings");

    const reloadSpy = vi.spyOn(deps.stores.climbSettings, "reloadFromStorage");
    window.dispatchEvent(new Event("storage"));
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    reloadSpy.mockClear();

    const probe = vi.fn();
    wired.bridge.onSettingsChanged(probe);
    await wired.bridge.listening();
    sibling.emitSettingsChanged();
    await settle();
    expect(probe).toHaveBeenCalledTimes(1);

    wired.dispose();
    reloadSpy.mockClear();
    window.dispatchEvent(new Event("storage"));
    expect(reloadSpy).not.toHaveBeenCalled();
    sibling.emitSettingsChanged();
    await settle();
    expect(probe).toHaveBeenCalledTimes(1);
    expect(reloadSpy).not.toHaveBeenCalled();
    sibling.emitMouthPreview(0.5);
    await settle();
    expect(deps.renderer.setMouthOpen).not.toHaveBeenCalled();
  });

  it("creates the bridge as the pet window", async () => {
    const deps = makeDeps();
    const wired = wireCrossWindowSync(deps as never);
    cleanups.push(wired.dispose);
    await wired.bridge.listening();

    deps.voiceInputStatus.set("listening");
    await settle();

    const frame = framesNamed("yui://voice-state")[0]!;
    expect(envelopeOf(frame)).toMatchObject({
      __kind: "pet",
      payload: { state: "listening" },
    });
  });
});

describe("wireSettingsWindowSync", () => {
  const makeDeps = () => {
    const stores = createSettingsStores();
    const conversation = createConversationStores();
    const vrmSelection = { reloadFromStorage: vi.fn() };
    const speakerSelection = { reloadFromStorage: vi.fn() };
    cleanups.push(() => {
      for (const store of Object.values(stores)) store.dispose();
      for (const store of Object.values(conversation)) store.dispose();
    });
    return { stores, conversation, vrmSelection, speakerSelection, log: noopLog };
  };

  it("subscribes the settings broadcast set plus the conversation transcript, signal history, relations, Mood, Together and letters", () => {
    const deps = makeDeps();
    const allStores = [
      ...Object.values(deps.stores),
      ...Object.values(deps.conversation),
    ] as SyncedStore[];
    const subscribeSpies = allStores.map((store) => vi.spyOn(store, "subscribe"));

    const sync = wireSettingsWindowSync(deps);
    cleanups.push(sync.dispose);

    const subscribedStores = new Set(
      allStores.filter((_store, index) => subscribeSpies[index]!.mock.calls.length > 0),
    );
    const expectedStores = new Set([
      ...broadcastSyncStores(deps.stores),
      deps.conversation.chatHistoryStore,
      deps.conversation.signalHistoryStore,
      deps.conversation.relationsStore,
      deps.conversation.moodStore,
      deps.conversation.togetherStore,
      deps.conversation.lettersStore,
    ]);
    expect(subscribedStores.size).toBe(expectedStores.size);
    expect(subscribedStores).toEqual(expectedStores);

    for (const spy of subscribeSpies) spy.mockRestore();
  });

  it("resyncs the vrm and speaker selections alongside the reload set", () => {
    const deps = makeDeps();
    const allStores = [
      ...Object.values(deps.stores),
      ...Object.values(deps.conversation),
    ] as SyncedStore[];
    const reloadSpies = allStores.map((store) => vi.spyOn(store, "reloadFromStorage"));
    const sync = wireSettingsWindowSync(deps);
    cleanups.push(sync.dispose);

    window.dispatchEvent(new Event("storage"));

    const reloadedStores = new Set(
      allStores.filter((_store, index) => reloadSpies[index]!.mock.calls.length > 0),
    );
    const expectedStores = new Set([
      ...reloadSyncStores(deps.stores),
      ...Object.values(deps.conversation),
    ]);
    expect(reloadedStores.size).toBe(expectedStores.size);
    expect(reloadedStores).toEqual(expectedStores);
    expect(deps.vrmSelection.reloadFromStorage).toHaveBeenCalledOnce();
    expect(deps.speakerSelection.reloadFromStorage).toHaveBeenCalledOnce();
    for (const spy of reloadSpies) spy.mockRestore();
  });

  it("creates the bridge as the settings window", async () => {
    const deps = makeDeps();
    const sync = wireSettingsWindowSync(deps);
    cleanups.push(sync.dispose);
    await sync.bridge.listening();

    vi.useFakeTimers();
    sync.broadcastSettings();
    vi.advanceTimersByTime(200);
    await settle();

    const frame = framesNamed("yui://settings-changed")[0]!;
    expect(envelopeOf(frame)).toMatchObject({ __kind: "settings" });
  });
});

describe("wireDevtoolsSync", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  const makeBags = () => {
    const bag = createSettingsStores();
    const conversation = createConversationStores();
    cleanups.push(() => {
      for (const store of Object.values(bag)) store.dispose();
      for (const store of Object.values(conversation)) store.dispose();
    });
    return { bag, conversation };
  };

  it("subscribes the settings broadcast set plus the conversation transcript, signal history, relations, Mood, Together and letters", () => {
    const { bag, conversation } = makeBags();
    const allStores = [...Object.values(bag), ...Object.values(conversation)] as SyncedStore[];
    const subscribeSpies = allStores.map((store) => vi.spyOn(store, "subscribe"));

    const sync = wireDevtoolsSync({ stores: bag, conversation, log: noopLog });
    cleanups.push(sync.dispose);

    const subscribedStores = new Set(
      allStores.filter((_store, index) => subscribeSpies[index]!.mock.calls.length > 0),
    );
    const expectedStores = new Set([
      ...broadcastSyncStores(bag),
      conversation.chatHistoryStore,
      conversation.signalHistoryStore,
      conversation.relationsStore,
      conversation.moodStore,
      conversation.togetherStore,
      conversation.lettersStore,
    ]);
    expect(subscribedStores.size).toBe(expectedStores.size);
    expect(subscribedStores).toEqual(expectedStores);

    for (const spy of subscribeSpies) spy.mockRestore();
  });

  it("wires storage sync to reload exactly the stores classified for reload", () => {
    const { bag, conversation } = makeBags();
    const allStores = [...Object.values(bag), ...Object.values(conversation)] as SyncedStore[];
    const reloadSpies = allStores.map((store) => vi.spyOn(store, "reloadFromStorage"));

    const sync = wireDevtoolsSync({ stores: bag, conversation, log: noopLog });
    cleanups.push(sync.dispose);

    window.dispatchEvent(new Event("storage"));

    const reloadedStores = new Set(
      allStores.filter((_store, index) => reloadSpies[index]!.mock.calls.length > 0),
    );
    const expectedStores = new Set([...reloadSyncStores(bag), ...Object.values(conversation)]);
    expect(reloadedStores.size).toBe(expectedStores.size);
    expect(reloadedStores).toEqual(expectedStores);
    for (const spy of reloadSpies) spy.mockRestore();
  });

  it("runs a storage-event-driven reload under the loop guard without rebroadcasting", async () => {
    const { bag, conversation } = makeBags();
    // chatHistoryStore is the conversation store that broadcasts: its reload notifies, and the
    // storage path must not let that notification re-emit a settings change.
    const historyStore: SyncedStore = conversation.chatHistoryStore;
    let retainedSubscriber: (() => void) | undefined;
    const subscribeSpy = vi.spyOn(historyStore, "subscribe").mockImplementation((callback) => {
      retainedSubscriber = callback;
      return vi.fn();
    });
    const reloadSpy = vi.spyOn(historyStore, "reloadFromStorage").mockImplementation(() => {
      retainedSubscriber!();
    });

    const sync = wireDevtoolsSync({ stores: bag, conversation, log: noopLog });
    cleanups.push(sync.dispose);
    await sync.bridge.listening();

    window.dispatchEvent(new Event("storage"));
    vi.advanceTimersByTime(201);
    await settle();

    expect(reloadSpy).toHaveBeenCalledOnce();
    expect(framesNamed("yui://settings-changed")).toEqual([]);
    subscribeSpy.mockRestore();
    reloadSpy.mockRestore();
  });

  it("reloads every sync store without rebroadcasting a remote change", async () => {
    const { bag, conversation } = makeBags();
    const reloadStores = [...reloadSyncStores(bag), ...Object.values(conversation)];
    const historyStore: SyncedStore = conversation.chatHistoryStore;
    let retainedSubscriber: (() => void) | undefined;
    const subscribeSpy = vi.spyOn(historyStore, "subscribe").mockImplementation((callback) => {
      retainedSubscriber = callback;
      return vi.fn();
    });
    const reloadSpies = reloadStores.map((store) => vi.spyOn(store, "reloadFromStorage"));
    const historyReloadIndex = reloadStores.indexOf(historyStore);
    reloadSpies[historyReloadIndex]!.mockImplementation(() => retainedSubscriber!());
    const sync = wireDevtoolsSync({ stores: bag, conversation, log: noopLog });
    cleanups.push(sync.dispose);
    await sync.bridge.listening();
    const sibling = await makeBridge("settings");

    localStorage.setItem("yui.locale", JSON.stringify("ja"));
    sibling.emitSettingsChanged();
    vi.advanceTimersByTime(201);
    await settle();

    for (const spy of reloadSpies) expect(spy).toHaveBeenCalledOnce();
    expect(getLocale()).toBe("ja");
    expect(kindsNamed("yui://settings-changed")).toEqual(["settings"]);
    subscribeSpy.mockRestore();
    for (const spy of reloadSpies) spy.mockRestore();
  });

  it("disposes once and flushes a pending broadcast before the bridge closes", async () => {
    const { bag, conversation } = makeBags();
    const sync = wireDevtoolsSync({ stores: bag, conversation, log: noopLog });
    cleanups.push(sync.dispose);
    const probe = vi.fn();
    sync.bridge.onSettingsChanged(probe);
    await sync.bridge.listening();
    bag.climbSettings.setEnabled(!bag.climbSettings.get().enabled);

    sync.dispose();
    sync.dispose();
    await settle();

    expect(kindsNamed("yui://settings-changed")).toEqual(["devtools"]);
    const sibling = await makeBridge("settings");
    const reloadSpy = vi.spyOn(bag.climbSettings, "reloadFromStorage");
    sibling.emitSettingsChanged();
    await settle();
    expect(probe).not.toHaveBeenCalled();
    expect(reloadSpy).not.toHaveBeenCalled();
  });
});
