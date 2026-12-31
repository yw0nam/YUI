/** Style-Bert-VITS2 FastAPI reads its speech parameters from the POST query. */

import { trimTrailingSlashes } from "../../../config/server-url";
import type { EmotionId, VoiceSchema } from "../../../contract";
import type { ServerFailure } from "../../http/server-check";
import { listStyleBertVits2Voices } from "../voices/style-bert-vits2-voices";
import type { VoiceEntry, VoicesRequestOptions } from "../voices/tts-voices";
import {
  type SpeechRequest,
  type TtsParamsSpec,
  type TtsParamValues,
  TtsProviderAdapter,
} from "./tts-provider-adapter";

export class StyleBertVits2Adapter extends TtsProviderAdapter {
  readonly displayName = "Style-Bert-VITS2";
  readonly defaultUrl = "http://localhost:5000";
  readonly defaultModel = "jvnv-F1-jp";
  readonly voicesByModel = true;
  readonly paramsSpec: TtsParamsSpec = {
    type: "object",
    properties: {
      style_weight: { type: "number", minimum: 0, maximum: 20, default: 1 },
      length: { type: "number", minimum: 0.1, maximum: 2, default: 1 },
    },
  };
  protected readonly emotionVoices: Record<EmotionId, Record<string, unknown> | null> = {
    neutral: { style: "Neutral" },
    happy: { style: "Happy" },
    angry: { style: "Angry" },
    sad: { style: "Sad" },
    relaxed: null,
    surprised: { style: "Surprise" },
    thinking: null,
    curious: null,
    sleepy: null,
    embarrassed: null,
  };

  voiceIdEndpoint(baseUrl: string | undefined) {
    if (!baseUrl || !URL.canParse(baseUrl)) return undefined;
    const url = new URL(baseUrl);
    return trimTrailingSlashes(`${url.origin}${url.pathname}`);
  }

  takesPastedVoiceId() {
    return false;
  }

  async listVoices(
    opts: VoicesRequestOptions,
  ): Promise<{ kind: "ok"; voices: VoiceEntry[]; voiceSchema?: VoiceSchema } | ServerFailure> {
    const listed = await listStyleBertVits2Voices(opts, opts.model || this.defaultModel);
    if (listed.kind !== "ok") return listed;
    if (listed.styles.length === 0) return { kind: "ok", voices: listed.voices };
    return {
      kind: "ok",
      voices: listed.voices,
      voiceSchema: {
        type: "object",
        properties: {
          style: {
            type: "string",
            enum: listed.styles,
            description:
              "Voice style supported by the active Style-Bert-VITS2 model; never put the words to speak here",
          },
        },
        required: ["style"],
        additionalProperties: false,
      },
    };
  }

  protected buildRequest(
    input: string,
    direction: Record<string, unknown> | undefined,
    parts: { model?: string; voice?: string; params: TtsParamValues },
  ): SpeechRequest {
    const query = new URLSearchParams({
      text: input,
      model_name: parts.model || this.defaultModel,
    });
    if (parts.voice) query.set("speaker_name", parts.voice);
    if (typeof direction?.style === "string") query.set("style", direction.style);
    for (const [name, value] of Object.entries(this.effectiveParams(parts.params))) {
      query.set(name, String(value));
    }
    return { path: `/voice?${query}` };
  }
}
