/** Qwen3-TTS Base on vLLM-Omni. Uploaded references are local to the serving endpoint. */

import { trimTrailingSlashes } from "../../../config/server-url";
import { voiceIdFromName } from "../../assets/safe-id";
import { listQwenVoices, uploadQwenVoice } from "../voices/qwen-voices";
import {
  deleteVoice,
  type UpsertVoiceOptions,
  type VoicesRequestOptions,
} from "../voices/tts-voices";
import {
  type SpeechRequest,
  type TtsParamsSpec,
  type TtsParamValues,
  TtsProviderAdapter,
} from "./tts-provider-adapter";

export class Qwen3TtsAdapter extends TtsProviderAdapter {
  readonly displayName = "Qwen3-TTS";
  readonly defaultUrl = "http://localhost:8091";
  readonly defaultModel = "Qwen/Qwen3-TTS-12Hz-0.6B-Base";
  readonly keepsVoiceId = true;
  readonly requiresConsentId = true;
  readonly importIdFromName = (name: string) => voiceIdFromName(name.toLowerCase());
  readonly paramsSpec: TtsParamsSpec = {
    type: "object",
    properties: { speed: { type: "number", minimum: 0.25, maximum: 4, default: 1 } },
  };

  voiceIdEndpoint(baseUrl: string | undefined) {
    if (!baseUrl || !URL.canParse(baseUrl)) return undefined;
    const url = new URL(baseUrl);
    return trimTrailingSlashes(`${url.origin}${url.pathname}`);
  }

  takesPastedVoiceId() {
    return false;
  }

  protected buildRequest(
    input: string,
    _direction: Record<string, unknown> | undefined,
    parts: { model?: string; voice?: string; params: TtsParamValues },
  ): SpeechRequest {
    return {
      path: "/v1/audio/speech",
      body: {
        input,
        model: parts.model,
        voice: parts.voice,
        task_type: "Base",
        response_format: "wav",
        speed: parts.params.speed,
      },
    };
  }

  listVoices = (opts: VoicesRequestOptions) => listQwenVoices(opts);
  upsertVoice = (opts: UpsertVoiceOptions) => uploadQwenVoice(opts);
  removeVoice = (opts: VoicesRequestOptions & { id: string }) => deleteVoice(opts);
}
