/** Irodori: a local server's /v1/audio speech endpoint and its reference voices. */

import type { VoiceSchema } from "../../../contract";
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
} from "./tts-provider-adapter";

/** Irodori's 39 voice tags and what each does to the line, in the server's order. */
const IRODORI_TAGS: Record<string, string> = {
  "👂": "Whisper, sounds close to the ear",
  "😮‍💨": "Breath, sigh, sleeping breath",
  "⏸️": "Pause, silence",
  "🤭": "Chuckle, giggle, suppressed laugh",
  "🥵": "Panting, moan, groan",
  "📢": "Echo, reverb",
  "😏": "Teasing, playfully sweet / coaxing",
  "🥺": "Trembling voice, timidly / uncertainly",
  "🌬️": "Shortness of breath, heavy breathing",
  "😮": "Gasp",
  "👅": "Licking sound, chewing sound, wet sound",
  "💋": "Lip smack / lip noise",
  "🫶": "Gently, tenderly",
  "😭": "Sobbing, crying, sorrowfully / sadly",
  "😱": "Scream, shout, shriek",
  "😪": "Sleepily, sluggishly / languidly",
  "⏩": "Fast-speaking, rapid-fire, hurriedly",
  "📞": "Over the phone, through a speaker",
  "🐢": "Slowly",
  "🥤": "Gulp, swallowing sound",
  "🤧": "Coughing, sniffling, sneeze, clearing throat",
  "😒": "Tutting, clicking tongue",
  "😰": "Panicked, agitated, nervous, stuttering",
  "😆": "Joyfully, happily",
  "😠": "Angry, displeased, sulking",
  "😲": "Surprise, awe / exclamation",
  "🥱": "Yawn",
  "😖": "Painfully, agonizingly",
  "😟": "Anxiously, worriedly",
  "🫣": "Shyly, bashfully",
  "🙄": "Exasperatedly, rolling eyes",
  "😊": "Cheerfully, gladly",
  "👌": "Backchanneling, sound of agreement",
  "🙏": "Pleadingly, begging",
  "🥴": "Drunkenly",
  "🎵": "Humming",
  "🤐": "Muffled (mouth covered)",
  "😌": "Relieved, contentedly",
  "🤔": "Questioning voice, wondering",
};

const TAG_MEANINGS = Object.entries(IRODORI_TAGS)
  .map(([emoji, meaning]) => `${emoji} = ${meaning}`)
  .join("; ");

const TAGS_DESCRIPTION = `Emoji voice tags joined ahead of the text: ${TAG_MEANINGS}. A repeat intensifies. The words to speak never go here.`;

const IRODORI_VOICE_SCHEMA: VoiceSchema = {
  type: "object",
  properties: {
    tags: {
      type: "array",
      description: TAGS_DESCRIPTION,
      items: { type: "string", enum: Object.keys(IRODORI_TAGS) },
      maxItems: 4,
    },
    caption: {
      type: "string",
      description:
        "How the line is spoken, sent as irodori.caption. The words to speak never go here.",
      maxLength: 200,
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

  protected voiceSchema(): VoiceSchema {
    return IRODORI_VOICE_SCHEMA;
  }

  protected buildRequest(
    input: string,
    voice: Record<string, unknown> | undefined,
    parts: { model?: string; voice?: string; params: TtsParamValues },
  ): SpeechRequest {
    const tags = Array.isArray(voice?.tags) ? (voice.tags as string[]) : [];
    const caption = typeof voice?.caption === "string" ? voice.caption : undefined;
    const irodori = {
      ...("num_steps" in parts.params ? { num_steps: parts.params.num_steps } : {}),
      ...(caption?.trim() ? { caption } : {}),
    };
    return {
      path: "/v1/audio/speech",
      body: {
        input: tags.length > 0 ? `${tags.join("")} ${input}` : input,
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
