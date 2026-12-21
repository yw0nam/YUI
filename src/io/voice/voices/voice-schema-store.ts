/** One window's voice schema snapshot for the live TTS scope. */

import { trimTrailingSlashes } from "../../../config/server-url";
import { ttsProviderOf } from "../../../config/tts-provider";
import type { EndpointsConfig, TtsProviderName, VoiceSchema } from "../../../contract";
import type { TtsProviderAdapter } from "../tts-providers/tts-provider-adapter";

export interface VoiceSchemaStore {
  get(scope: string): VoiceSchema | null;
  set(scope: string, schema: VoiceSchema | null): void;
  clear(): void;
  subscribe(listener: () => void): () => void;
}

export interface VoiceSchemaScope {
  provider: TtsProviderName;
  baseUrl?: string;
  model?: string;
  voicesByModel: boolean;
  defaultModel: string;
}

type ScopeEndpoints = Pick<EndpointsConfig, "tts_provider" | "tts_model"> & {
  tts_base_url?: string;
};
type ScopeAdapter = Pick<TtsProviderAdapter, "voicesByModel" | "defaultModel">;

export function voiceSchemaScopeKey(input: VoiceSchemaScope): string {
  const model = input.voicesByModel ? input.model || input.defaultModel : "";
  return `${input.provider}\n${trimTrailingSlashes(input.baseUrl ?? "")}\n${model}`;
}

/** The scope of the live provider, endpoint and model for the server-derived voice schema. */
export function voiceSchemaScopeOf(eps: ScopeEndpoints, adapter: ScopeAdapter): string {
  return voiceSchemaScopeKey({
    provider: ttsProviderOf(eps),
    baseUrl: eps.tts_base_url,
    model: eps.tts_model,
    voicesByModel: adapter.voicesByModel,
    defaultModel: adapter.defaultModel,
  });
}

/** The live scope's fetched schema, or undefined before it arrives or when the scope differs. */
export function readServerVoiceSchema(
  store: Pick<VoiceSchemaStore, "get">,
  eps: ScopeEndpoints,
  adapter: ScopeAdapter,
): VoiceSchema | undefined {
  return store.get(voiceSchemaScopeOf(eps, adapter)) ?? undefined;
}

export function createVoiceSchemaStore(): VoiceSchemaStore {
  let snapshot: { scope: string; schema: VoiceSchema } | null = null;
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };

  return {
    get(scope) {
      return snapshot !== null && snapshot.scope === scope ? snapshot.schema : null;
    },
    set(scope, schema) {
      if (schema === null) {
        if (snapshot === null) return;
        snapshot = null;
        notify();
        return;
      }
      if (
        snapshot !== null &&
        snapshot.scope === scope &&
        JSON.stringify(snapshot.schema) === JSON.stringify(schema)
      ) {
        return;
      }
      snapshot = { scope, schema };
      notify();
    },
    clear() {
      if (snapshot === null) return;
      snapshot = null;
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
