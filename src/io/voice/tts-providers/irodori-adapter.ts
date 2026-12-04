/** Irodori: a local server's /v1/audio speech endpoint and its reference voices. */

import type { ServerFailure } from "../../chat/models/server-check";
import {
  deleteVoice,
  listVoices,
  type UpsertVoiceOptions,
  upsertVoice,
  type VoiceEntry,
  type VoicesRequestOptions,
} from "../voices/tts-voices";
import {
  type SpeechRequest,
  type TtsParamsSpec,
  type TtsParamValues,
  TtsProviderAdapter,
  type TtsSynthCallOptions,
} from "./tts-provider-adapter";

export class IrodoriAdapter extends TtsProviderAdapter {
  readonly displayName = "Irodori";
  readonly defaultUrl = "http://localhost:8088";
  readonly defaultModel = "irodori-tts";
  readonly paramsSpec: TtsParamsSpec = {
    type: "object",
    properties: {
      speed: { type: "number", minimum: 0.5, maximum: 2, default: 1 },
      num_steps: { type: "integer", minimum: 1, default: 40 },
    },
  };
  readonly keepsVoiceId = true;

  protected buildRequest(
    input: string,
    call: TtsSynthCallOptions | undefined,
    parts: { model?: string; voice?: string; params: TtsParamValues },
  ): SpeechRequest {
    const irodori = {
      ...("num_steps" in parts.params ? { num_steps: parts.params.num_steps } : {}),
      ...(call?.caption ? { caption: call.caption } : {}),
    };
    return {
      path: "/v1/audio/speech",
      body: {
        input: call?.emotion_text ? `${call.emotion_text} ${input}` : input,
        response_format: "wav",
        ...(parts.model !== undefined ? { model: parts.model } : {}),
        ...(parts.voice !== undefined ? { voice: parts.voice } : {}),
        ...("speed" in parts.params ? { speed: parts.params.speed } : {}),
        ...(Object.keys(irodori).length > 0 ? { irodori } : {}),
      },
    };
  }

  async listVoices(
    conn: VoicesRequestOptions,
  ): Promise<{ kind: "ok"; voices: VoiceEntry[] } | ServerFailure> {
    const result = await listVoices(conn);
    return result.kind === "ok" ? { kind: "ok", voices: result.ids.map((id) => ({ id })) } : result;
  }

  // Arrow fields: a caller passes these on as values, so they stay bound.
  upsertVoice = (opts: UpsertVoiceOptions) => upsertVoice(opts);
  removeVoice = (opts: VoicesRequestOptions & { id: string }) => deleteVoice(opts);
}
