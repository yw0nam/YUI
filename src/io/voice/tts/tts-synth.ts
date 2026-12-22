/** Single-sentence input → the provider's TTS endpoint → wav ArrayBuffer. */

import { ttsProviderOf } from "../../../config/tts-provider";
import type { EndpointsConfig, VoiceSchema } from "../../../contract";
import { ttsAdapterOf } from "../tts-providers/tts-adapters";
import type {
  TtsProviderAdapter,
  TtsSynthCallOptions,
} from "../tts-providers/tts-provider-adapter";
import { isNoVoice } from "../voices/speaker-selection";

/** Resolves the live provider and model's server-discovered voice schema for one synth. */
export type ServerVoiceSchemaReader = (
  eps: EndpointsConfig,
  adapter: TtsProviderAdapter,
) => VoiceSchema | undefined;

export type TtsSynth = (
  input: string,
  signal?: AbortSignal,
  opts?: TtsSynthCallOptions,
) => Promise<ArrayBuffer>;

/** What the voice pipeline needs from the TTS path, so it never reads endpoints itself. */
interface TtsProvider {
  synth: TtsSynth;
  /** Everything that changes the rendered audio, as one comparable string. */
  paramsKey(): string;
  /** Whether there is enough live config to synthesize right now. */
  isReady(): boolean;
}

interface TtsProviderDeps {
  getEndpoints: () => EndpointsConfig;
  /** The speaker picked in the panel — its id is the server-side voice id. */
  getActiveSpeaker: () => { id: string };
  /** The character's stored values by provider; omitted, every default. */
  getTtsParams?: () => Record<string, Record<string, number>>;
  /** Resolves the TTS server key (Bearer) per request. Omitted/empty → no auth header. */
  getApiKey?: () => Promise<string | undefined>;
  /** Environment fetch override (Tauri CORS-bypass) — resolved fresh per call. */
  selectFetch: () => Promise<typeof fetch | undefined>;
  /** The window's server-discovered voice schema for the live provider and model. */
  getServerVoiceSchema: ServerVoiceSchemaReader;
}

export function createTtsProvider(deps: TtsProviderDeps): TtsProvider {
  return {
    synth: async (input, signal, call) => {
      const eps = deps.getEndpoints();
      const adapter = ttsAdapterOf(eps);
      const params = adapter.effectiveParams(deps.getTtsParams?.()[ttsProviderOf(eps)]);
      const fetchImpl = await deps.selectFetch();
      const serverVoiceSchema = deps.getServerVoiceSchema(eps, adapter);
      return adapter.synthesize(
        {
          baseUrl: eps.tts_base_url,
          fetch: fetchImpl,
          model: eps.tts_model,
          voice: deps.getActiveSpeaker().id,
          params,
          getApiKey: deps.getApiKey,
          serverVoiceSchema,
        },
        input,
        signal,
        call,
      );
    },
    paramsKey: () => {
      const eps = deps.getEndpoints();
      const provider = ttsProviderOf(eps);
      const params = ttsAdapterOf(eps).effectiveParams(deps.getTtsParams?.()[provider]);
      return [
        provider,
        eps.tts_base_url,
        eps.tts_model,
        deps.getActiveSpeaker().id,
        JSON.stringify(params),
      ].join("::");
    },
    isReady: () => {
      const eps = deps.getEndpoints();
      return Boolean(eps.tts_base_url) && !isNoVoice(deps.getActiveSpeaker().id);
    },
  };
}
