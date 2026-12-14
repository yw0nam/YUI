/** OpenAI-compatible speech servers: POST /v1/audio/speech with voice ids pasted per URL. */

import { joinUrl, trimTrailingSlashes } from "../../../config/server-url";
import type { VoiceSchema } from "../../../contract";
import { checkServer, type ServerCheck } from "../../chat/models/server-check";
import type { VoiceEntry } from "../voices/tts-voices";
import {
  type SpeechRequest,
  type TtsParamsSpec,
  type TtsParamValues,
  TtsProviderAdapter,
} from "./tts-provider-adapter";

export class OpenAiAdapter extends TtsProviderAdapter {
  readonly displayName = "OpenAI-compatible";
  readonly defaultUrl = "";
  readonly defaultModel = "tts-1";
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

  voiceIdEndpoint(baseUrl: string | undefined): string | undefined {
    if (!baseUrl) return undefined;
    let url: URL;
    try {
      url = new URL(baseUrl);
    } catch {
      return undefined;
    }
    return trimTrailingSlashes(`${url.origin}${url.pathname}`);
  }

  async listVoices(): Promise<{ kind: "ok"; voices: VoiceEntry[] }> {
    return { kind: "ok", voices: [] };
  }

  checkHealth(server: {
    baseUrl: string;
    apiKey: string | undefined;
    fetch: typeof fetch;
  }): Promise<ServerCheck> {
    // The TTS URL carries no /v1; the speech path adds it.
    return checkServer({
      baseUrl: joinUrl(server.baseUrl, "v1"),
      apiKey: server.apiKey,
      fetch: server.fetch,
    });
  }
}
