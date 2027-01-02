/** Reads the active TTS provider's synthesis parameter schema and values. */

import { useSyncExternalStore } from "react";
import { ttsProviderOf } from "../../../../../config/tts-provider";
import type { EndpointsConfig, TtsProviderName } from "../../../../../contract";
import { TTS_ADAPTERS } from "../../../../../io/voice/tts-providers/tts-adapters";
import type {
  TtsParamSchema,
  TtsParamValues,
  TtsProviderAdapter,
} from "../../../../../io/voice/tts-providers/tts-provider-adapter";
import type { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import type { TtsParamsSettingsStore } from "../../../../../settings/voice/tts-params/tts-params-settings";

export type TuningStore = Pick<
  TtsParamsSettingsStore,
  "current" | "subscribe" | "setParam" | "resetProvider"
>;

export interface Tuning {
  provider: TtsProviderName;
  adapter: TtsProviderAdapter;
  properties: Record<string, TtsParamSchema>;
  values: TtsParamValues;
  edited: boolean;
}

/** The active provider's tuning, or null while no server is set or it takes no parameters. */
export function useTuning(
  store: TuningStore,
  endpointsSettings: Pick<ReturnType<typeof createEndpointsSettings>, "subscribe">,
  getEndpoints?: () => EndpointsConfig | null,
): Tuning | null {
  const stored = useSyncExternalStore(store.subscribe, store.current);
  // One primitive snapshot: the provider and the server URL decide together what the rows show.
  const source = useSyncExternalStore(endpointsSettings.subscribe, () => {
    const endpoints = getEndpoints?.();
    return `${ttsProviderOf(endpoints ?? {})}\u0000${endpoints?.tts_base_url ?? ""}`;
  });
  const [provider, baseUrl] = source.split("\u0000") as [TtsProviderName, string];
  if (baseUrl === "") return null;
  const adapter = TTS_ADAPTERS[provider];
  const properties = adapter.paramsSpec.properties;
  if (Object.keys(properties).length === 0) return null;
  const values = adapter.effectiveParams(stored[provider]);
  const edited = Object.entries(properties).some(
    ([name, schema]) => values[name] !== schema.default,
  );
  return { provider, adapter, properties, values, edited };
}
