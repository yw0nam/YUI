/** The pet window's config store — bundled configs, runtime key overrides, and the live merges. */

import type { Tier1Engine } from "../../ambient/liveliness/tier1";
import { CHAT_API_KEY_SECRET, STT_API_KEY_SECRET, TTS_API_KEY_SECRET } from "../../config/secrets";
import type { ConfigStore } from "../../config/store";
import { createConfigStore } from "../../config/store";
import type { GuardrailsConfig } from "../../config/validators/guardrails";
import type { EndpointsConfig } from "../../contract";
import { createSettingsSecretProvider } from "../../io/chat/secret-provider";
import type { Logger } from "../../logger";
import type { Renderer } from "../../renderer";
import { mergeEndpoints } from "../../settings/backend/endpoints-settings";
import { mergeGuardrails } from "../../settings/backend/guardrails-settings";
import { mergeSttServer } from "../../settings/backend/stt-server-settings";
import type { SettingsStores } from "../../settings/settings-stores";
import { mergePushToTalk } from "../../settings/voice/push-to-talk-settings";
import type { Surfaces } from "../../ui/surfaces/surfaces";
import type { ConfiguredBootstrapHandles } from "../bootstrap-configured";
import { devKeyFallback } from "./dev-key-fallback";
import type { wireVrmSelection } from "./wire-avatar";

export function createPetConfig(deps: {
  endpointsSettings: Pick<SettingsStores["endpointsSettings"], "get">;
  sttServerSettings: Pick<SettingsStores["sttServerSettings"], "get">;
  guardrailsSettings: Pick<SettingsStores["guardrailsSettings"], "get">;
  chatKeySettings: Pick<SettingsStores["chatKeySettings"], "get">;
  sttKeySettings: Pick<SettingsStores["sttKeySettings"], "get">;
  ttsKeySettings: Pick<SettingsStores["ttsKeySettings"], "get">;
  pushToTalkSettings: Pick<SettingsStores["pushToTalkSettings"], "get">;
  log: Pick<Logger, "warn">;
  createStore?: typeof createConfigStore;
}): {
  config: ReturnType<typeof createConfigStore>;
  getEndpoints(): EndpointsConfig;
  getGuardrails(): GuardrailsConfig;
  getPushToTalk(): string;
} {
  const devKeys = devKeyFallback();
  const config = (deps.createStore ?? createConfigStore)({
    secrets: createSettingsSecretProvider({
      stores: {
        [CHAT_API_KEY_SECRET]: deps.chatKeySettings,
        [STT_API_KEY_SECRET]: deps.sttKeySettings,
        [TTS_API_KEY_SECRET]: deps.ttsKeySettings,
      },
      fallback: devKeys,
    }),
  });
  // No runtime override + no build-time key → the call looks like a silent 401 → warn early. Never log the key itself.
  if (import.meta.env.DEV && !deps.chatKeySettings.get().apiKey && !devKeys[CHAT_API_KEY_SECRET]) {
    deps.log.warn("chat_key_missing", { env: "VITE_YUI_CHAT_KEY" });
  }
  if (import.meta.env.DEV && !deps.sttKeySettings.get().apiKey && !devKeys[STT_API_KEY_SECRET]) {
    deps.log.warn("stt_key_missing", { env: "VITE_YUI_STT_KEY" });
  }
  if (import.meta.env.DEV && !deps.ttsKeySettings.get().apiKey && !devKeys[TTS_API_KEY_SECRET]) {
    deps.log.warn("tts_key_missing", { env: "VITE_YUI_TTS_KEY" });
  }
  return {
    config,
    // Effective endpoints with overrides layered on config.endpoints. Evaluated at call time (hot-reload friendly).
    getEndpoints: () =>
      mergeSttServer(
        mergeEndpoints(config.get().endpoints, deps.endpointsSettings.get()),
        deps.sttServerSettings.get(),
      ),
    // Effective guardrails with the edited caps layered on config.guardrails. Evaluated at call time.
    getGuardrails: () => mergeGuardrails(config.get().guardrails, deps.guardrailsSettings.get()),
    // Effective push-to-talk shortcut: a stored value overrides the bundled hotkeys.push_to_talk.
    getPushToTalk: () =>
      mergePushToTalk(config.get().hotkeys.push_to_talk, deps.pushToTalkSettings.get()),
  };
}

/**
 * Config hot-reload → live surfaces: per-section re-apply of emotions, guardrails, hotkeys,
 * the express vocabulary, and the avatar. Returns the subscription's own disposer for the
 * composer to register.
 */
export function wireConfigReload(deps: {
  config: Pick<ConfigStore, "subscribe">;
  renderer: Pick<
    Renderer,
    | "setEmotionRegistry"
    | "setFaceHoldMs"
    | "setFraming"
    | "setGaze"
    | "setAttention"
    | "setHitTestThreshold"
  >;
  surfaces: Pick<Surfaces, "setAttachmentLimits">;
  ambient: Pick<Tier1Engine, "setConfig">;
  getGuardrails: () => GuardrailsConfig;
  getPushToTalk: () => string;
  configured: {
    guardrails: Pick<ConfiguredBootstrapHandles["guardrails"], "setConfig">;
    summonHotkey: Pick<ConfiguredBootstrapHandles["summonHotkey"], "apply">;
    pushToTalk: Pick<ConfiguredBootstrapHandles["pushToTalk"], "apply">;
    vocabulary: Pick<ConfiguredBootstrapHandles["vocabulary"], "onConfigChange">;
  };
  vrm: Pick<ReturnType<typeof wireVrmSelection>, "vrmSelection" | "loadVrmSerialized">;
  log: Pick<Logger, "error">;
}): () => void {
  return deps.config.subscribe((cfg, changed) => {
    if (changed.has("emotionRegistry")) deps.renderer.setEmotionRegistry(cfg.emotionRegistry);
    if (changed.has("guardrails")) {
      deps.configured.guardrails.setConfig(deps.getGuardrails());
      deps.surfaces.setAttachmentLimits(cfg.guardrails.attachments);
    }
    if (changed.has("hotkeys")) {
      void deps.configured.summonHotkey.apply(cfg.hotkeys.summon_global);
      void deps.configured.pushToTalk.apply(deps.getPushToTalk());
    }
    deps.configured.vocabulary.onConfigChange();
    if (!changed.has("avatar")) return;
    deps.renderer.setFaceHoldMs(cfg.avatar.tap.touch_emotion_hold_ms);
    deps.renderer.setFraming(cfg.avatar.framing);
    deps.renderer.setGaze(cfg.avatar.gaze);
    deps.renderer.setAttention(cfg.avatar.attention);
    deps.ambient.setConfig(cfg.avatar.liveliness);
    deps.renderer.setHitTestThreshold(cfg.avatar.hit_test.alpha_threshold);
    deps.vrm.vrmSelection.setManifest({
      available: cfg.avatar.available,
      defaultValue: cfg.avatar.vrm_url,
    });
    void deps.vrm
      .loadVrmSerialized(deps.vrm.vrmSelection.getActive().url)
      .catch((err) => deps.log.error("vrm_hot_swap_failed", { error: String(err) }));
  });
}

/**
 * The config store's reload-error logger plus the DEV-only polling watcher as one handle: the
 * error logger installs in every build, startDev() runs only under `import.meta.env.DEV`.
 */
export function wireConfigWatch(deps: {
  config: Pick<ConfigStore, "onError" | "start" | "stop">;
  log: Pick<Logger, "error">;
  register: (teardown: () => void) => void;
}): { startDev(): void } {
  // The onError unsubscriber is dropped: this logger lives as long as the window.
  deps.config.onError((err) =>
    deps.log.error("config_reload_failed", {
      kept_previous: true,
      error: String(err),
    }),
  );
  return {
    startDev: () => {
      // Prod never calls this; the guard lets the minifier drop the DEV handle from the bundle.
      if (!import.meta.env.DEV) return;
      deps.config.start();
      Object.assign(globalThis as Record<string, unknown>, {
        __yuiConfig: deps.config,
      });
      // HMR module re-run stacks previous store's setInterval → stop in dispose.
      deps.register(() => deps.config.stop());
    },
  };
}
