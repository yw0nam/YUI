/** OpenAI: the hosted /v1/audio speech endpoint and its built-in voices. */

import type { VoiceSchema } from "../../../contract";
import { checkServer, type ServerCheck, type ServerFailure } from "../../chat/models/server-check";
import type { VoiceEntry, VoicesRequestOptions } from "../voices/tts-voices";
import {
  type ManualVoiceScope,
  type SpeechRequest,
  type TtsParamsSpec,
  type TtsParamValues,
  TtsProviderAdapter,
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

  manualVoiceScope(baseUrl: string | undefined): ManualVoiceScope | undefined {
    if (!baseUrl) return undefined;
    try {
      const url = new URL(baseUrl);
      if (url.origin === this.defaultUrl) return undefined;
      return {
        url: url.href.replace(/\/+$/, ""),
        legacyVoiceId: (stored, configured) =>
          OPENAI_VOICES.find((id) => id === stored) ??
          OPENAI_VOICES.find((id) => id === configured) ??
          OPENAI_VOICES[0],
      };
    } catch {
      return undefined;
    }
  }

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
    voice: Record<string, unknown> | undefined,
    parts: { model?: string; voice?: string; params: TtsParamValues },
  ): SpeechRequest {
    const instructions = typeof voice?.instructions === "string" ? voice.instructions : undefined;
    return {
      path: "/v1/audio/speech",
      body: {
        input,
        response_format: "wav",
        ...(parts.model !== undefined ? { model: parts.model } : {}),
        ...(parts.voice !== undefined ? { voice: parts.voice } : {}),
        ...("speed" in parts.params ? { speed: parts.params.speed } : {}),
        ...(instructions?.trim() ? { instructions } : {}),
      },
    };
  }

  async listVoices({
    baseUrl,
  }: VoicesRequestOptions): Promise<{ kind: "ok"; voices: VoiceEntry[] } | ServerFailure> {
    const voices = this.manualVoiceScope(baseUrl) ? [] : OPENAI_VOICES.map((id) => ({ id }));
    return { kind: "ok", voices };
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
