/** Fish Audio: the /model voice API and the /v1/tts speech endpoint. */

import type { VoiceSchema } from "../../../contract";
import type { ServerFailure } from "../../chat/models/server-check";
import { deleteFishVoice, listFishVoices, upsertFishVoice } from "../voices/fish-voices";
import type { UpsertVoiceOptions, VoiceEntry, VoicesRequestOptions } from "../voices/tts-voices";
import {
  type SpeechRequest,
  type TtsParamsSpec,
  type TtsParamValues,
  TtsProviderAdapter,
  type TtsSynthCallOptions,
} from "./tts-provider-adapter";

export class FishAdapter extends TtsProviderAdapter {
  readonly displayName = "Fish Audio";
  readonly defaultUrl = "https://api.fish.audio";
  readonly defaultModel = "s2.1-pro-free";
  readonly paramsSpec: TtsParamsSpec = {
    type: "object",
    properties: {
      speed: { type: "number", minimum: 0.5, maximum: 2, default: 1 },
      temperature: { type: "number", minimum: 0, maximum: 1, default: 0.7 },
      top_p: { type: "number", minimum: 0, maximum: 1, default: 0.7 },
    },
  };
  readonly takesAnyVoiceId = true;

  protected voiceSchema(): VoiceSchema {
    return {
      type: "object",
      properties: {
        direction: {
          type: "string",
          description:
            "Inline direction wrapped in brackets ahead of the text. The words to speak never go here.",
          maxLength: 200,
        },
      },
      required: ["direction"],
      additionalProperties: false,
    };
  }

  protected buildRequest(
    input: string,
    call: TtsSynthCallOptions | undefined,
    parts: { model?: string; voice?: string; params: TtsParamValues },
  ): SpeechRequest {
    // S2 inline direction: each cue rides in its own bracket pair ahead of the sentence.
    const cues = [
      call?.emotion_text ? `[${call.emotion_text}]` : "",
      call?.caption ? `[${call.caption}]` : "",
    ].filter(Boolean);
    return {
      path: "/v1/tts",
      headers: parts.model !== undefined ? { model: parts.model } : undefined,
      body: {
        text: cues.length > 0 ? `${cues.join(" ")} ${input}` : input,
        ...(parts.voice ? { reference_id: parts.voice } : {}),
        format: "wav",
        ...("speed" in parts.params ? { prosody: { speed: parts.params.speed } } : {}),
        ...("temperature" in parts.params ? { temperature: parts.params.temperature } : {}),
        ...("top_p" in parts.params ? { top_p: parts.params.top_p } : {}),
      },
    };
  }

  listVoices(
    conn: VoicesRequestOptions,
  ): Promise<{ kind: "ok"; voices: VoiceEntry[] } | ServerFailure> {
    return listFishVoices(conn);
  }

  // Arrow fields: a caller passes these on as values, so they stay bound.
  upsertVoice = (opts: UpsertVoiceOptions) => upsertFishVoice(opts);
  removeVoice = (opts: VoicesRequestOptions & { id: string }) => deleteFishVoice(opts);
}
