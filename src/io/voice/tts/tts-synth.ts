/** Single-sentence input → the provider's TTS endpoint → wav ArrayBuffer. */

import { ttsProviderOf } from "../../../config/tts-provider";
import type { EndpointsConfig } from "../../../contract";
import { ttsAdapterOf } from "../tts-providers/tts-adapters";
import type { TtsSynthCallOptions } from "../tts-providers/tts-provider-adapter";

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
  /** Resolves the TTS server key (Bearer) per request. Omitted/empty → no auth header. */
  getApiKey?: () => Promise<string | undefined>;
  /** Environment fetch override (Tauri CORS-bypass) — resolved fresh per call. */
  selectFetch: () => Promise<typeof fetch | undefined>;
}

export function createTtsProvider(deps: TtsProviderDeps): TtsProvider {
  return {
    synth: async (input, signal, call) => {
      const eps = deps.getEndpoints();
      const voice = deps.getActiveSpeaker().id;
      const fetchImpl = await deps.selectFetch();
      return ttsAdapterOf(eps).synthesize(
        {
          baseUrl: eps.tts_base_url,
          fetch: fetchImpl,
          model: eps.tts_model,
          voice,
          getApiKey: deps.getApiKey,
        },
        input,
        signal,
        call,
      );
    },
    paramsKey: () => {
      const eps = deps.getEndpoints();
      return [ttsProviderOf(eps), eps.tts_base_url, eps.tts_model, deps.getActiveSpeaker().id].join(
        "::",
      );
    },
    isReady: () => {
      const eps = deps.getEndpoints();
      return Boolean(eps.tts_base_url && deps.getActiveSpeaker().id);
    },
  };
}
