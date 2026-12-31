/** Irodori: a local server's /v1/audio speech endpoint and its reference voices. */

import type { EmotionId, VoiceSchema } from "../../../contract";
import type { ServerFailure } from "../../http/server-check";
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
} from "./tts-provider-adapter";

const IRODORI_VOICE_SCHEMA: VoiceSchema = {
  type: "object",
  properties: {
    tags: {
      type: "string",
      description:
        "Lower-case English delivery or sound descriptions, separated by commas (two or three are typical), sent in one [...] pair ahead of the text; a line with none tends to be read flatly. Examples: calm, gentle; cheerful, playful; shy, breathy; soft breathy sigh; soft breathy giggle; sharp gasp. The words to speak never go here.",
      maxLength: 200,
    },
    scope: {
      type: "string",
      description:
        "One manner for the whole line: soft (gentle and quiet, not a whisper), whisper, slow (drawn out), fast, or forceful (loud, projected). It combines with tags. The words to speak never go here.",
      enum: ["soft", "whisper", "slow", "fast", "forceful"],
    },
    style_caption: {
      type: "string",
      description:
        "How the line is spoken, in English or Japanese: emotion, pace, energy, intonation. Never who speaks (no age, gender or timbre). The words to speak never go here.",
      // The server refuses a caption over 256 tokens; 140 Korean characters are about 250.
      maxLength: 140,
    },
  },
  required: [],
  additionalProperties: false,
};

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
  protected readonly emotionVoices: Record<EmotionId, Record<string, unknown>> = {
    neutral: { tags: "neutral" },
    happy: { tags: "happy" },
    angry: { tags: "angry" },
    sad: { tags: "sad", scope: "soft" },
    relaxed: { tags: "relaxed" },
    surprised: { tags: "surprised, startled" },
    thinking: { tags: "thinking" },
    curious: { tags: "curious" },
    sleepy: { tags: "sleepy, groggy", scope: "soft" },
    embarrassed: { tags: "embarrassed", scope: "soft" },
  };

  protected voiceSchema(): VoiceSchema {
    return IRODORI_VOICE_SCHEMA;
  }

  protected buildRequest(
    input: string,
    voice: Record<string, unknown> | undefined,
    parts: { model?: string; voice?: string; params: TtsParamValues },
  ): SpeechRequest {
    const tags = typeof voice?.tags === "string" ? voice.tags.replace(/[[\]<>]/g, "").trim() : "";
    const styleCaption = typeof voice?.style_caption === "string" ? voice.style_caption : undefined;
    const tag = tags ? `[${tags}]` : "";
    const scope = voice?.scope;
    const scoped = (text: string) => (scope === undefined ? text : `<${scope}>${text}</${scope}>`);
    // The training data puts soft and whisper around the tags, and the other scopes after them.
    const tagged =
      scope === "soft" || scope === "whisper" ? scoped(tag + input) : tag + scoped(input);
    const irodori = {
      ...("num_steps" in parts.params ? { num_steps: parts.params.num_steps } : {}),
      ...(styleCaption?.trim() ? { style_caption: styleCaption } : {}),
    };
    return {
      path: "/v1/audio/speech",
      body: {
        input: tagged,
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
