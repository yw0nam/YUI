// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GuardrailsConfig } from "../../config/validators/guardrails";
import { createGuardrails } from "../../dispatcher/core/guardrails";
import type { BridgeTransport, WindowKind } from "../../io/bridge/core/bridge-core";
import { createSettingsBridge } from "../../io/bridge/settings-bridge";
import {
  createGuardrailsSettings,
  mergeGuardrails,
} from "../../settings/backend/guardrails-settings";
import { createFlagSettings } from "../../settings/persisted-store";
import {
  createSettingsStores,
  reloadSyncStores,
  type SettingsStores,
  type SyncedStore,
} from "../../settings/settings-stores";
import { getLocale, setLocale, subscribe as subscribeLocale } from "../../ui/i18n";
import {
  createSettingsBroadcast,
  wireGuardrailsOverrides,
  wireSettingsReload,
  wireWindowSync,
} from "./wire-window-sync";

const noopLog = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never;

const cleanups: Array<() => void> = [];

beforeEach(() => {
  localStorage.clear();
  setLocale("en");
});

afterEach(() => {
  for (const fn of cleanups.splice(0).reverse()) fn();
  setLocale("en");
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

interface FakeTransport {
  transport: BridgeTransport;
  sent: Array<{ name: string; payload: unknown }>;
}

// In-memory pub/sub shared by real bridges, so envelopes cross windows for real.
function createFakeTransport(): FakeTransport {
  const listeners = new Map<string, Set<(p: unknown) => void>>();
  const sent: Array<{ name: string; payload: unknown }> = [];
  return {
    sent,
    transport: {
      emit(name, payload) {
        sent.push({ name, payload });
        for (const cb of [...(listeners.get(name) ?? [])]) cb(payload);
      },
      listen(name, cb) {
        let set = listeners.get(name);
        if (!set) {
          set = new Set();
          listeners.set(name, set);
        }
        set.add(cb);
        return () => set!.delete(cb);
      },
    },
  };
}

function realBridge(
  transport: BridgeTransport,
  windowKind: WindowKind,
): ReturnType<typeof createSettingsBridge> {
  const bridge = createSettingsBridge(transport, { windowKind });
  cleanups.push(() => bridge.dispose());
  return bridge;
}

const kindsOf = (sent: FakeTransport["sent"], channel: string): string[] =>
  sent
    .filter((frame) => frame.name === channel)
    .map((frame) => (frame.payload as { __kind: string }).__kind);

const settingsChangedKinds = (sent: FakeTransport["sent"]): string[] =>
  kindsOf(sent, "yui://settings-changed");

// Real settings stores wrapped so each reload records its key in order.
function makeRealBag(order: string[] = []): SettingsStores {
  const bag = createSettingsStores();
  for (const key of Object.keys(bag) as Array<keyof SettingsStores>) {
    const store = bag[key];
    cleanups.push(() => store.dispose());
    const original = store.reloadFromStorage.bind(store);
    vi.spyOn(store, "reloadFromStorage").mockImplementation(() => {
      order.push(key);
      original();
    });
  }
  return bag;
}

const reloadOrderOf = (bag: SettingsStores): string[] => {
  const labels = new Map<object, string>();
  for (const key of Object.keys(bag) as Array<keyof SettingsStores>) {
    labels.set(bag[key], key);
  }
  return reloadSyncStores(bag).map((store) => labels.get(store)!);
};

// A deps-port store whose reload notifies its subscribers, like a real store whose storage changed.
function makeNotifyingStore(label: string, order: string[] = []) {
  const subscribers = new Set<() => void>();
  let notified = 0;
  const store: SyncedStore = {
    subscribe: vi.fn((cb: () => void) => {
      subscribers.add(cb);
      return () => {
        subscribers.delete(cb);
      };
    }),
    reloadFromStorage: vi.fn(() => {
      order.push(label);
      for (const cb of [...subscribers]) {
        notified++;
        cb();
      }
    }),
  };
  return { store, subscribers, notified: () => notified };
}

describe("createSettingsBroadcast", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  const setupBroadcast = (syncedStores: SyncedStore[] = []) => {
    const emitSettingsChanged = vi.fn();
    const broadcast = createSettingsBroadcast({
      bridge: { emitSettingsChanged },
      syncedStores,
    });
    cleanups.push(broadcast.dispose);
    return { ...broadcast, emitSettingsChanged };
  };

  it("debounces bursts into a single cross-window emit", () => {
    const { broadcastSettings, emitSettingsChanged } = setupBroadcast();
    broadcastSettings();
    broadcastSettings();
    broadcastSettings();
    expect(emitSettingsChanged).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(emitSettingsChanged).toHaveBeenCalledTimes(1);
  });

  it("loop-guards: broadcasts fired during a remote apply are suppressed", () => {
    const { broadcastSettings, runApplyingRemote, emitSettingsChanged } = setupBroadcast();
    runApplyingRemote(() => broadcastSettings());
    vi.advanceTimersByTime(200);
    expect(emitSettingsChanged).not.toHaveBeenCalled();
  });

  it("subscribes every synced store to the broadcast", () => {
    const first = createFlagSettings(false);
    const second = createFlagSettings(false);
    const { emitSettingsChanged } = setupBroadcast([first, second]);

    first.setEnabled(true);
    vi.advanceTimersByTime(200);
    expect(emitSettingsChanged).toHaveBeenCalledTimes(1);
    emitSettingsChanged.mockClear();

    second.setEnabled(true);
    vi.advanceTimersByTime(200);
    expect(emitSettingsChanged).toHaveBeenCalledTimes(1);
  });

  it("dispose unsubscribes every store and locale subscription", () => {
    const store = createFlagSettings(false);
    const { dispose, emitSettingsChanged } = setupBroadcast([store]);

    dispose();
    store.setEnabled(true);
    setLocale("ja");
    vi.advanceTimersByTime(200);

    expect(emitSettingsChanged).not.toHaveBeenCalled();
  });

  // Teardown commits (dirty endpoint/key fields) land inside the debounce window.
  it("dispose flushes a pending broadcast instead of dropping it", () => {
    const { broadcastSettings, dispose, emitSettingsChanged } = setupBroadcast();

    broadcastSettings();
    dispose();

    expect(emitSettingsChanged).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(200);
    expect(emitSettingsChanged).toHaveBeenCalledTimes(1);
  });

  // Callers hold broadcastSettings past dispose (VRM/speaker selections), so a late notify
  // must not re-arm a timer that emits on an already-disposed bridge.
  it("ignores a broadcast requested after dispose", () => {
    const { broadcastSettings, dispose, emitSettingsChanged } = setupBroadcast();

    dispose();
    broadcastSettings();
    vi.advanceTimersByTime(200);

    expect(emitSettingsChanged).not.toHaveBeenCalled();
  });
});

describe("wireSettingsReload", () => {
  const setup = (vrmUrls: { before: string; after: string }) => {
    let hook = (): void => {};
    const speakerSelection = { reloadFromStorage: vi.fn() };
    const loadVrmSerialized = vi.fn(() => Promise.resolve({} as never));
    let url = vrmUrls.before;
    const vrmSelection = {
      getActive: () => ({ url }) as never,
      reloadFromStorage: vi.fn(() => {
        url = vrmUrls.after;
      }),
    };
    wireSettingsReload({
      onRemoteChange: (cb) => (hook = cb),
      vrmSelection,
      loadVrmSerialized,
      speakerSelection,
      log: noopLog,
    });
    return { fire: () => hook(), speakerSelection, loadVrmSerialized };
  };

  it("reloads the speaker selection on a remote change", () => {
    const s = setup({ before: "a.vrm", after: "a.vrm" });
    s.fire();
    expect(s.speakerSelection.reloadFromStorage).toHaveBeenCalledTimes(1);
  });

  it("hot-swaps the VRM only when its url actually changed", () => {
    const unchanged = setup({ before: "a.vrm", after: "a.vrm" });
    unchanged.fire();
    expect(unchanged.loadVrmSerialized).not.toHaveBeenCalled();

    const changed = setup({ before: "a.vrm", after: "b.vrm" });
    changed.fire();
    expect(changed.loadVrmSerialized).toHaveBeenCalledWith("b.vrm");
  });
});

describe("wireWindowSync", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  const makeLog = () => ({ info: vi.fn(), warn: () => {}, error: () => {}, debug: () => {} });

  const sourcesLogged = (log: ReturnType<typeof makeLog>): string[] =>
    log.info.mock.calls
      .filter(([event]) => event === "settings_change_received")
      .map(([, fields]) => (fields as { source: string }).source);

  it("logs each remote change against the window kind that sent it", () => {
    const { transport } = createFakeTransport();
    const bag = makeRealBag();
    const log = makeLog();
    const sync = wireWindowSync({
      stores: bag,
      windowKind: "pet",
      bridge: realBridge(transport, "pet"),
      log,
    });
    cleanups.push(sync.dispose);

    const settings = realBridge(transport, "settings");
    const devtools = realBridge(transport, "devtools");
    settings.emitSettingsChanged();
    devtools.emitSettingsChanged();

    expect(sourcesLogged(log)).toEqual(["settings", "devtools"]);
  });

  it("reloads the registry set, then the extra reload stores, then the display language", () => {
    const order: string[] = [];
    const bag = makeRealBag(order);
    const { transport } = createFakeTransport();
    const extraReload = [
      { reloadFromStorage: () => order.push("extra-reload-1") },
      { reloadFromStorage: () => order.push("extra-reload-2") },
    ];
    const broadcastSubscribers = new Set<() => void>();
    const extraBroadcast: SyncedStore[] = [
      {
        subscribe: (cb) => {
          broadcastSubscribers.add(cb);
          return () => {
            broadcastSubscribers.delete(cb);
          };
        },
        reloadFromStorage: () => order.push("extra-broadcast"),
      },
    ];
    const localeChanges: string[] = [];
    const offLocale = subscribeLocale(() => {
      localeChanges.push("locale");
      order.push("locale");
    });
    cleanups.push(offLocale);
    localStorage.setItem("yui.locale", JSON.stringify("ja"));
    const sync = wireWindowSync({
      stores: bag,
      windowKind: "settings",
      bridge: realBridge(transport, "settings"),
      extraReload,
      extraBroadcast,
      log: noopLog,
    });
    cleanups.push(sync.dispose);

    sync.reload();

    expect(order).toEqual([...reloadOrderOf(bag), "extra-reload-1", "extra-reload-2", "locale"]);
    expect(broadcastSubscribers.size).toBe(1);
    expect(localeChanges).toEqual(["locale"]);
    expect(order).not.toContain("extra-broadcast");
  });

  it("suppresses an extra broadcast store's rebroadcast during a remote reload", async () => {
    const { transport, sent } = createFakeTransport();
    const bag = makeRealBag();
    const extra = makeNotifyingStore("extra-broadcast");
    const sync = wireWindowSync({
      stores: bag,
      windowKind: "devtools",
      bridge: realBridge(transport, "devtools"),
      extraReload: [extra.store],
      extraBroadcast: [extra.store],
      log: noopLog,
    });
    cleanups.push(sync.dispose);

    const sender = realBridge(transport, "settings");
    sender.emitSettingsChanged();
    vi.advanceTimersByTime(201);

    expect(extra.subscribers.size).toBe(1);
    expect(extra.notified()).toBe(1);
    expect(settingsChangedKinds(sent)).toEqual(["settings"]);
  });

  it("uses the bridge it is given instead of creating one", async () => {
    const { transport } = createFakeTransport();
    const given = realBridge(transport, "settings");
    const bag = makeRealBag();
    const sync = wireWindowSync({
      stores: bag,
      windowKind: "devtools",
      bridge: given,
      log: noopLog,
    });
    cleanups.push(sync.dispose);

    expect(sync.bridge).toBe(given);
    const hook = vi.fn();
    const probe = vi.fn();
    sync.onRemoteChange(hook);
    given.onSettingsChanged(probe);
    const sender = realBridge(transport, "devtools");
    sender.emitSettingsChanged();
    expect(hook).toHaveBeenCalledTimes(1);
    expect(probe).toHaveBeenCalledTimes(1);

    sync.dispose();
    sender.emitSettingsChanged();

    expect(hook).toHaveBeenCalledTimes(1);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it("runs the reload and every remote hook under the loop guard", async () => {
    const order: string[] = [];
    const bag = makeRealBag(order);
    const { transport, sent } = createFakeTransport();
    const extra = makeNotifyingStore("notify", order);
    const hook = vi.fn(() => order.push("hook"));
    const sync = wireWindowSync({
      stores: bag,
      windowKind: "devtools",
      bridge: realBridge(transport, "devtools"),
      extraReload: [extra.store],
      extraBroadcast: [extra.store],
      log: noopLog,
    });
    cleanups.push(sync.dispose);
    sync.onRemoteChange(hook);

    const sender = realBridge(transport, "settings");
    sender.emitSettingsChanged();
    vi.advanceTimersByTime(201);

    expect(hook).toHaveBeenCalledTimes(1);
    expect(extra.notified()).toBe(1);
    expect(order).toEqual([...reloadOrderOf(bag), "notify", "hook"]);
    expect(settingsChangedKinds(sent)).toEqual(["settings"]);
  });

  it("runs a storage-event-driven reload under the same loop guard as the bridge path", () => {
    const order: string[] = [];
    const bag = makeRealBag(order);
    const { transport, sent } = createFakeTransport();
    const extra = makeNotifyingStore("extra", order);
    const sync = wireWindowSync({
      stores: bag,
      windowKind: "devtools",
      bridge: realBridge(transport, "devtools"),
      extraReload: [extra.store],
      extraBroadcast: [extra.store],
      log: noopLog,
    });
    cleanups.push(sync.dispose);
    const hook = vi.fn();
    sync.onRemoteChange(hook);
    localStorage.setItem("yui.locale", JSON.stringify("ja"));

    window.dispatchEvent(new Event("storage"));
    vi.advanceTimersByTime(201);

    // Scope is pinned to what the storage path reloads: the registry and extra reload
    // stores only — no display-language reload, no onRemoteChange hooks.
    expect(order).toEqual([...reloadOrderOf(bag), "extra"]);
    expect(extra.notified()).toBe(1);
    expect(getLocale()).toBe("en");
    expect(hook).not.toHaveBeenCalled();
    expect(settingsChangedKinds(sent)).toEqual([]);
  });

  it("runs a hook registered after construction on the next remote change", async () => {
    const { transport } = createFakeTransport();
    const bag = makeRealBag();
    const sync = wireWindowSync({
      stores: bag,
      windowKind: "devtools",
      bridge: realBridge(transport, "devtools"),
      log: noopLog,
    });
    cleanups.push(sync.dispose);
    const sender = realBridge(transport, "settings");

    sender.emitSettingsChanged();
    const late = vi.fn();
    sync.onRemoteChange(late);
    sender.emitSettingsChanged();

    expect(late).toHaveBeenCalledTimes(1);
  });

  it("disposes once and flushes a pending broadcast before the bridge closes", async () => {
    const { transport, sent } = createFakeTransport();
    const bag = makeRealBag();
    const bridge = realBridge(transport, "devtools");
    const sync = wireWindowSync({
      stores: bag,
      windowKind: "devtools",
      bridge,
      log: noopLog,
    });
    cleanups.push(sync.dispose);
    const probe = vi.fn();
    bridge.onSettingsChanged(probe);

    bag.climbSettings.setEnabled(!bag.climbSettings.get().enabled);
    sync.dispose();
    sync.dispose();

    expect(settingsChangedKinds(sent)).toEqual(["devtools"]);
    const sender = realBridge(transport, "settings");
    const reloadSpy = vi.spyOn(bag.climbSettings, "reloadFromStorage");
    sender.emitSettingsChanged();
    expect(probe).not.toHaveBeenCalled();
    expect(reloadSpy).not.toHaveBeenCalled();
  });
});

describe("wireGuardrailsOverrides", () => {
  const inMemoryStorage = () => {
    let value: {
      tier2_max: number;
      urgent_max: number;
      addressed_chain_max: number;
    } | null = null;
    return {
      load: () => (value ? { ...value } : null),
      save: (s: { tier2_max: number; urgent_max: number; addressed_chain_max: number }) => {
        value = { ...s };
      },
    };
  };

  function baseConfig(): GuardrailsConfig {
    return {
      debounce_ms: {
        os_event_watcher: 0,
        user_input_source: 0,
        screen_watcher: 0,
      },
      rate_limit: {
        window_ms: 3_600_000,
        tier2_max: 2,
        urgent_max: 120,
        addressed_chain_max: 2,
      },
      attachments: { max_count: 6, max_image_bytes: 5_242_880 },
    };
  }

  const fire = (guardrails: ReturnType<typeof createGuardrails>): boolean => {
    const env = {
      source: "os_event_watcher" as const,
      event_name: "proactive.head_pat",
      ts: 1_717_000_000_000,
    };
    if (!guardrails.arrive(env).pass || !guardrails.canSpend(env)) return false;
    guardrails.spend(env);
    return true;
  };

  function setup() {
    const config = baseConfig();
    const store = createGuardrailsSettings({ storage: inMemoryStorage() });
    const getGuardrails = (): GuardrailsConfig => mergeGuardrails(config, store.get());
    const guardrails = createGuardrails(getGuardrails(), { now: () => 1_717_000_000_000 });
    const dispose = wireGuardrailsOverrides({ guardrails, store, getGuardrails });
    return { guardrails, store, dispose };
  }

  it("re-caps the live limiter when a cap is edited", () => {
    const { guardrails, store, dispose } = setup();
    expect(fire(guardrails)).toBe(true);
    expect(fire(guardrails)).toBe(true);
    expect(fire(guardrails)).toBe(false);

    store.set({ tier2_max: 4 });
    expect(fire(guardrails)).toBe(true);
    dispose();
  });

  it("keeps the rolling counters when a cap is edited", () => {
    const { guardrails, store, dispose } = setup();
    // Two slots consumed under the config default of 2.
    expect(fire(guardrails)).toBe(true);
    expect(fire(guardrails)).toBe(true);

    // Raising the cap to 4 leaves exactly two slots — a counter reset would refill all four.
    store.set({ tier2_max: 4 });
    expect(fire(guardrails)).toBe(true);
    expect(fire(guardrails)).toBe(true);
    expect(fire(guardrails)).toBe(false);
    dispose();
  });

  it("stops applying edits after dispose", () => {
    const { guardrails, store, dispose } = setup();
    dispose();
    store.set({ tier2_max: 4 });
    expect(fire(guardrails)).toBe(true);
    expect(fire(guardrails)).toBe(true);
    expect(fire(guardrails)).toBe(false);
  });
});
