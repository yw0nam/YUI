/** OpenAI: the hosted /v1/audio speech endpoint and its built-in voices. */

import type { VoiceSchema } from "../../../contract";
import { checkServer, type ServerCheck, type ServerFailure } from "../../chat/models/server-check";
import type { VoiceEntry } from "../voices/tts-voices";
import {
  type SpeechRequest,
  type TtsParamsSpec,
  type TtsParamValues,
  TtsProviderAdapter,
  type TtsSynthCallOptions,
} from "./tts-provider-adapter";

/** OpenAI's built-in voices; `tts-1` models speak only some of them. */
const OPENAI_VOICES = [
  "alloy",
  "ash",
  "ballad",
  "coral",
  "echo",
  "fable",
  "nova",
  "onyx",
  "sage",
  "shimmer",
  "verse",
  "marin",
  "cedar",
];

export class OpenAiAdapter extends TtsProviderAdapter {
  readonly displayName = "OpenAI";
  readonly defaultUrl = "https://api.openai.com";
  readonly defaultModel = "gpt-4o-mini-tts";
  readonly paramsSpec: TtsParamsSpec = {
    type: "object",
    properties: {
      speed: { type: "number", minimum: 0.5, maximum: 2, default: 1 },
    },
  };

  protected voiceSchema({ model }: { model?: string }): VoiceSchema | null {
    if (model !== undefined && /^tts-1(-|$)/.test(model)) return null;
    return {
      type: "object",
      properties: {
        instructions: {
          type: "string",
          description:
            "How the line is spoken, sent as the speech request's instructions. The words to speak never go here.",
          maxLength: 200,
        },
      },
      required: ["instructions"],
      additionalProperties: false,
    };
  }

  protected buildRequest(
    input: string,
    call: TtsSynthCallOptions | undefined,
    parts: { model?: string; voice?: string; params: TtsParamValues },
  ): SpeechRequest {
    const instructions = [call?.emotion_text, call?.caption].filter(Boolean).join(" ");
    return {
      path: "/v1/audio/speech",
      body: {
        input,
        response_format: "wav",
        ...(parts.model !== undefined ? { model: parts.model } : {}),
        ...(parts.voice !== undefined ? { voice: parts.voice } : {}),
        ...("speed" in parts.params ? { speed: parts.params.speed } : {}),
        ...(instructions ? { instructions } : {}),
      },
    };
  }

  async listVoices(): Promise<{ kind: "ok"; voices: VoiceEntry[] } | ServerFailure> {
    return { kind: "ok", voices: OPENAI_VOICES.map((id) => ({ id })) };
  }

  checkHealth(server: {
    baseUrl: string;
    apiKey: string | undefined;
    fetch: typeof fetch;
  }): Promise<ServerCheck> {
    // The TTS URL carries no /v1; the speech path adds it.
    return checkServer({
      baseUrl: `${server.baseUrl.replace(/\/+$/, "")}/v1`,
      apiKey: server.apiKey,
      fetch: server.fetch,
    });
  }
}
