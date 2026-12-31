/** The quick-controls getters over the bundled config, shared by the pet and settings windows. */
import type { ConfigStore } from "../../config/store";
import { endpointDefaultsOf } from "../../settings/backend/endpoints-settings";
import { rateLimitDefaultsFromConfig } from "../../settings/backend/guardrails-settings";
import { sttServerDefaultsOf } from "../../settings/backend/stt-server-settings";
import { screenDefaultsFromConfig } from "../../settings/capture/screen-settings";

/** The quick-controls getters over the bundled config; each falls back while the config has not loaded. */
export function quickControlsConfigDefaults(config: Pick<ConfigStore, "get">) {
  const read = <T, F>(pick: (cfg: ReturnType<ConfigStore["get"]>) => T, fallback: F): T | F => {
    try {
      return pick(config.get());
    } catch {
      return fallback;
    }
  };
  return {
    getRateLimitDefaults: () => read((c) => rateLimitDefaultsFromConfig(c.guardrails), undefined),
    getScreenDefaults: () => read((c) => screenDefaultsFromConfig(c.screen), undefined),
    getPersona: () => read((c) => c.persona, undefined),
    getEndpointDefaults: () => endpointDefaultsOf(config),
    getSttServerDefaults: () => sttServerDefaultsOf(config),
    getDefaultVoices: () => read((c) => c.endpoints.tts_default_voices, undefined),
    getDefaultChatApi: () => read((c) => c.endpoints.chat_api, undefined),
    getPushToTalkDefault: () => read((c) => c.hotkeys.push_to_talk, ""),
    getFillerConfig: () => read((c) => c.filler, undefined),
  };
}
