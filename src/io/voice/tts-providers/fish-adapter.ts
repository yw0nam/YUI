/** Fish Audio: the /model voice API and the /v1/tts speech endpoint. */

import type { EmotionId, VoiceSchema } from "../../../contract";
import type { ServerFailure } from "../../http/server-check";
import { deleteFishVoice, listFishVoices, upsertFishVoice } from "../voices/fish-voices";
import type { UpsertVoiceOptions, VoiceEntry, VoicesRequestOptions } from "../voices/tts-voices";
import {
  type SpeechRequest,
  type TtsParamsSpec,
  type TtsParamValues,
  TtsProviderAdapter,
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
  /** Any library voice id is accepted. */
  takesPastedVoiceId(): boolean {
    return true;
  }

  protected readonly emotionVoices: Record<EmotionId, Record<string, unknown>> = {
    neutral: { direction: "matter-of-fact" },
    happy: { direction: "happy" },
    angry: { direction: "angry" },
    sad: { direction: "sad" },
    relaxed: { direction: "relaxed" },
    surprised: { direction: "surprised" },
    thinking: { direction: "thoughtful" },
    curious: { direction: "curious" },
    sleepy: { direction: "sleepy" },
    embarrassed: { direction: "sheepish" },
  };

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
    voice: Record<string, unknown> | undefined,
    parts: { model?: string; voice?: string; params: TtsParamValues },
  ): SpeechRequest {
    // S2 inline direction: one bracket pair ahead of the sentence; inner brackets would split it.
    const direction =
      typeof voice?.direction === "string" ? voice.direction.replace(/[[\]]/g, "").trim() : "";
    return {
      path: "/v1/tts",
      headers: parts.model !== undefined ? { model: parts.model } : undefined,
      body: {
        text: direction !== "" ? `[${direction}] ${input}` : input,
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
