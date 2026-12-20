import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../config/load";
import { CHAT_API_KEY_SECRET, STT_API_KEY_SECRET, TTS_API_KEY_SECRET } from "../../config/secrets";
import type { ConfigStore } from "../../config/store";
import { createPetConfig, wireConfigReload, wireConfigWatch } from "./wire-config";

const CFG = {
  endpoints: {
    chat_base_url: "http://from-config:8646",
    chat_instructions: "from config",
  },
  guardrails: {
    rate_limit: {
      window_ms: 60000,
      tier2_max: 5,
      addressed_chain_max: 2,
    },
  },
} as unknown as AppConfig;

function fakeKeyStore(apiKey = "") {
  return { get: () => ({ apiKey }) };
}

function emptyStores() {
  return {
    endpointsSettings: { get: () => emptyEndpointOverrides },
    sttServerSettings: { get: () => emptySttServer },
    guardrailsSettings: { get: () => emptyGuardrailOverrides },
    chatKeySettings: fakeKeyStore(),
    sttKeySettings: fakeKeyStore(),
    ttsKeySettings: fakeKeyStore(),
    pushToTalkSettings: { get: () => null },
    createStore: (opts?: { secrets?: unknown }) =>
      ({
        get: () => CFG,
        load: async () => CFG,
        secrets: opts?.secrets,
      }) as unknown as ConfigStore,
  };
}

const emptyEndpointOverrides = {
  chat_base_url: "",
  tts_base_url: "",
  tts_model: "",
  chat_model: "",
  chat_model_context_window: "",
  chat_api: "",
  tts_provider: "",
};
const emptySttServer = { stt_base_url: "", stt_model: "", stt_language: "" };
const emptyGuardrailOverrides = {
  tier2_max: 0,
  urgent_max: 0,
  addressed_chain_max: 0,
};

beforeEach(() => {
  vi.stubEnv("VITE_YUI_CHAT_KEY", "");
  vi.stubEnv("VITE_YUI_STT_KEY", "");
  vi.stubEnv("VITE_YUI_TTS_KEY", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("createPetConfig", () => {
  it("merges the bundled config with the settings overrides at call time", () => {
    let endpointOverrides = emptyEndpointOverrides;
    let guardrailOverrides = emptyGuardrailOverrides;
    const pet = createPetConfig({
      ...emptyStores(),
      endpointsSettings: { get: () => endpointOverrides },
      guardrailsSettings: { get: () => guardrailOverrides },
      log: { warn: vi.fn() },
    });

    expect(pet.getEndpoints().chat_base_url).toBe("http://from-config:8646");
    expect(pet.getGuardrails().rate_limit.tier2_max).toBe(5);

    endpointOverrides = { ...emptyEndpointOverrides, chat_base_url: "http://override:9000" };
    guardrailOverrides = { ...emptyGuardrailOverrides, tier2_max: 42 };
    expect(pet.getEndpoints().chat_base_url).toBe("http://override:9000");
    expect(pet.getGuardrails().rate_limit.tier2_max).toBe(42);
  });

  it("layers the device-wide STT server over the bundled endpoints at call time", () => {
    let sttServer = emptySttServer;
    const pet = createPetConfig({
      ...emptyStores(),
      sttServerSettings: { get: () => sttServer },
      log: { warn: vi.fn() },
    });

    expect(pet.getEndpoints().stt_base_url).toBeUndefined();

    sttServer = { stt_base_url: "http://stt:5517/v1", stt_model: "m", stt_language: "ja" };
    expect(pet.getEndpoints()).toMatchObject({
      stt_base_url: "http://stt:5517/v1",
      stt_model: "m",
      stt_language: "ja",
    });
  });

  it("resolves each secret from its own key store", async () => {
    const pet = createPetConfig({
      ...emptyStores(),
      chatKeySettings: fakeKeyStore("sk-chat"),
      sttKeySettings: fakeKeyStore("sk-stt"),
      ttsKeySettings: fakeKeyStore("sk-tts"),
      log: { warn: vi.fn() },
    });

    await expect(pet.config.secrets.get(CHAT_API_KEY_SECRET)).resolves.toBe("sk-chat");
    await expect(pet.config.secrets.get(STT_API_KEY_SECRET)).resolves.toBe("sk-stt");
    await expect(pet.config.secrets.get(TTS_API_KEY_SECRET)).resolves.toBe("sk-tts");
  });

  it("falls through to undefined when a key store override is empty", async () => {
    const pet = createPetConfig({ ...emptyStores(), log: { warn: vi.fn() } });

    await expect(pet.config.secrets.get(CHAT_API_KEY_SECRET)).resolves.toBeUndefined();
  });

  it("warns once per key only when the store override and the build-time fallback are both empty", () => {
    const warn = vi.fn();
    createPetConfig({ ...emptyStores(), log: { warn } });

    expect(warn.mock.calls.map((c) => c[0])).toEqual([
      "chat_key_missing",
      "stt_key_missing",
      "tts_key_missing",
    ]);
  });

  it("stays quiet for a key that has a store override or a build-time fallback", () => {
    const warn = vi.fn();
    vi.stubEnv("VITE_YUI_STT_KEY", "fb-stt");
    createPetConfig({
      ...emptyStores(),
      chatKeySettings: fakeKeyStore("sk-chat"),
      log: { warn },
    });

    expect(warn).toHaveBeenCalledExactlyOnceWith("tts_key_missing", { env: "VITE_YUI_TTS_KEY" });
  });
});

const RELOAD_CFG = {
  endpoints: { chat_api: "sse", chat_instructions: "hi" },
  guardrails: { attachments: { max_count: 2, max_mb: 8 } },
  hotkeys: { summon_global: "Alt+Space", push_to_talk: "Alt+Shift+Space" },
  avatar: {
    framing: { zoom: 1 },
    gaze: { on: true },
    attention: { composing_roll_deg: 5 },
    hit_test: { alpha_threshold: 0.4 },
    available: [],
    vrm_url: "/vrms/x.vrm",
    tap: { touch_emotion_hold_ms: 4000 },
    liveliness: { blink_median_s: 2.7 },
  },
  motions: {
    idle: {
      vrma_path: "/motions/idle.vrma",
      variants: ["/motions/a.vrma", "/motions/b.vrma"],
      closeness_variants: {
        closer: ["/motions/idle.vrma", "/motions/b.vrma", "/motions/c.vrma"],
      },
    },
  },
  emotionRegistry: { emotions: [] },
} as unknown as AppConfig;

describe("wireConfigReload", () => {
  function reloadDeps() {
    const calls: string[] = [];
    const unsubscribe = vi.fn();
    const listeners: Array<(cfg: AppConfig, changed: ReadonlySet<string>) => void> = [];
    const deps = {
      config: {
        subscribe: vi.fn((listener: (cfg: AppConfig, changed: ReadonlySet<string>) => void) => {
          listeners.push(listener);
          return unsubscribe;
        }),
      },
      renderer: {
        setEmotionRegistry: vi.fn(() => void calls.push("setEmotionRegistry")),
        setFraming: vi.fn(() => void calls.push("setFraming")),
        setGaze: vi.fn(() => void calls.push("setGaze")),
        setAttention: vi.fn(() => void calls.push("setAttention")),
        setHitTestThreshold: vi.fn(() => void calls.push("setHitTestThreshold")),
        setFaceHoldMs: vi.fn(() => void calls.push("setFaceHoldMs")),
      },
      surfaces: { setAttachmentLimits: vi.fn(() => void calls.push("setAttachmentLimits")) },
      ambient: { setConfig: vi.fn((_knobs: unknown) => void calls.push("ambient.setConfig")) },
      getGuardrails: vi.fn(() => ({ tier2_max: 9 })),
      getPushToTalk: (): string => "Alt+Shift+Space",
      configured: {
        guardrails: { setConfig: vi.fn(() => void calls.push("guardrails.setConfig")) },
        summonHotkey: { apply: vi.fn(() => void calls.push("summonHotkey.apply")) },
        pushToTalk: { apply: vi.fn(() => void calls.push("pushToTalk.apply")) },
        vocabulary: { onConfigChange: vi.fn(() => void calls.push("vocabulary.onConfigChange")) },
      },
      vrm: {
        vrmSelection: {
          setManifest: vi.fn(() => void calls.push("setManifest")),
          getActive: () => ({ url: "/vrms/active.vrm" }),
        },
        loadVrmSerialized: vi.fn(async () => {
          calls.push("loadVrmSerialized");
          return {};
        }),
      },
      log: { error: vi.fn() },
    };
    const returned = wireConfigReload(deps as never);
    return { deps, calls, listeners, unsubscribe, returned };
  }

  it("returns the config subscription's own disposer", () => {
    const { unsubscribe, returned, deps } = reloadDeps();
    expect(returned).toBe(unsubscribe);
    expect(deps.config.subscribe).toHaveBeenCalledExactlyOnceWith(expect.any(Function));
  });

  it("each changed section triggers only its own calls", () => {
    const cases: Array<[string, string[]]> = [
      ["emotionRegistry", ["setEmotionRegistry", "vocabulary.onConfigChange"]],
      ["motions", ["vocabulary.onConfigChange"]],
      ["guardrails", ["guardrails.setConfig", "setAttachmentLimits", "vocabulary.onConfigChange"]],
      ["hotkeys", ["summonHotkey.apply", "pushToTalk.apply", "vocabulary.onConfigChange"]],
      ["endpoints", ["vocabulary.onConfigChange"]],
      [
        "avatar",
        [
          "vocabulary.onConfigChange",
          "setFaceHoldMs",
          "setFraming",
          "setGaze",
          "setAttention",
          "ambient.setConfig",
          "setHitTestThreshold",
          "setManifest",
          "loadVrmSerialized",
        ],
      ],
    ];
    for (const [section, expected] of cases) {
      const { deps, calls, listeners } = reloadDeps();
      listeners[0]!(RELOAD_CFG, new Set([section]));
      expect(calls).toEqual(expected);
      if (section === "avatar") {
        expect(deps.ambient.setConfig).toHaveBeenCalledOnce();
        expect(deps.ambient.setConfig.mock.calls[0]?.[0]).toBe(RELOAD_CFG.avatar.liveliness);
        expect(deps.renderer.setAttention).toHaveBeenCalledExactlyOnceWith(
          RELOAD_CFG.avatar.attention,
        );
      }
    }
  });

  it("a hotkeys reload applies the stored push-to-talk shortcut over the bundled one", () => {
    const cfg = {
      ...CFG,
      hotkeys: { summon_global: "Alt+Space", push_to_talk: "Alt+Shift+Space" },
    } as unknown as AppConfig;
    const pet = createPetConfig({
      ...emptyStores(),
      createStore: (opts?: { secrets?: unknown }) =>
        ({
          get: () => cfg,
          load: async () => cfg,
          secrets: opts?.secrets,
        }) as unknown as ConfigStore,
      pushToTalkSettings: { get: () => "Ctrl+Shift+K" },
      log: { warn: vi.fn() },
    });
    const { deps, listeners } = reloadDeps();
    deps.getPushToTalk = pet.getPushToTalk;

    listeners[0]!(RELOAD_CFG, new Set(["hotkeys"]));

    expect(deps.configured.pushToTalk.apply).toHaveBeenCalledExactlyOnceWith("Ctrl+Shift+K");
  });

  it("sections with no reload wiring reach only the vocabulary", () => {
    const { calls, listeners } = reloadDeps();
    listeners[0]!(RELOAD_CFG, new Set(["screen"]));
    expect(calls).toEqual(["vocabulary.onConfigChange"]);
  });

  it("logs vrm_hot_swap_failed when the serialized avatar load rejects", async () => {
    const { deps, listeners } = reloadDeps();
    deps.vrm.loadVrmSerialized.mockRejectedValue(new Error("boom"));

    listeners[0]!(RELOAD_CFG, new Set(["avatar"]));
    await Promise.resolve();
    await Promise.resolve();

    expect(deps.log.error).toHaveBeenCalledWith("vrm_hot_swap_failed", { error: "Error: boom" });
  });
});

describe("wireConfigWatch", () => {
  function watchDeps() {
    const registered: Array<() => void> = [];
    const config = {
      onError: vi.fn((_listener: (err: unknown) => void) => vi.fn()),
      start: vi.fn(),
      stop: vi.fn(),
    };
    const log = { error: vi.fn() };
    const watch = wireConfigWatch({
      config: config as never,
      log: log as never,
      register: (teardown: () => void) => {
        registered.push(teardown);
      },
    });
    return { config, log, watch, registered };
  }

  it("logs reload errors as kept_previous", () => {
    const { config, log } = watchDeps();
    const onError = config.onError.mock.calls[0]![0];

    onError(new Error("bad json"));

    expect(log.error).toHaveBeenCalledWith("config_reload_failed", {
      kept_previous: true,
      error: "Error: bad json",
    });
  });

  it("does not register the onError unsubscriber", () => {
    const { registered } = watchDeps();

    expect(registered).toEqual([]);
  });

  it("startDev starts the poller, publishes __yuiConfig, and registers config.stop", () => {
    const { config, watch, registered } = watchDeps();

    watch.startDev();

    expect(config.start).toHaveBeenCalledOnce();
    expect((globalThis as Record<string, unknown>).__yuiConfig).toBe(config);
    expect(registered).toHaveLength(1);
    registered[0]!();
    expect(config.stop).toHaveBeenCalledOnce();
    delete (globalThis as Record<string, unknown>).__yuiConfig;
  });
});
