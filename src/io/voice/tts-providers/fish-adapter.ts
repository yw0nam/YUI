/** Fish Audio: the /model voice API and the /v1/tts speech endpoint. */

import type { ServerFailure } from "../../chat/models/server-check";
import { deleteFishVoice, listFishVoices, upsertFishVoice } from "../voices/fish-voices";
import type { UpsertVoiceOptions, VoiceEntry, VoicesRequestOptions } from "../voices/tts-voices";
import {
  type SpeechRequest,
  TtsProviderAdapter,
  type TtsSynthCallOptions,
} from "./tts-provider-adapter";

export class FishAdapter extends TtsProviderAdapter {
  readonly displayName = "Fish Audio";
  readonly defaultUrl = "https://api.fish.audio";
  readonly defaultModel = "s2.1-pro-free";
  readonly takesAnyVoiceId = true;

  protected buildRequest(
    input: string,
    call: TtsSynthCallOptions | undefined,
    parts: { model?: string; voice?: string },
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
