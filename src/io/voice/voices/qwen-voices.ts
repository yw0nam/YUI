/** vLLM-Omni's Base voice registry. Only uploaded references can speak on this checkpoint. */

import { joinUrl } from "../../../config/server-url";
import { createLogger } from "../../../logger";
import { createDeadlineSignal, untilAborted } from "../../http/deadline";
import { fetchReferenceClip } from "./reference-clip";
import {
  authHeaders,
  clipExtensionOf,
  runVoiceList,
  type UpsertVoiceOptions,
  VOICE_UPLOAD_TIMEOUT_MS,
  type VoicesRequestOptions,
  VoiceUploadError,
  voiceErrorMessage,
} from "./tts-voices";

export function listQwenVoices(opts: VoicesRequestOptions) {
  return runVoiceList(
    opts,
    "Qwen voice list timed out",
    opts.logger ?? createLogger("qwen-voices"),
    async (fetchPage) => {
      const body = (await fetchPage(joinUrl(opts.baseUrl, "/v1/audio/voices"))) as {
        uploaded_voices: { id: string; name: string }[];
      };
      return {
        kind: "ok" as const,
        voices: body.uploaded_voices.map(({ id, name }) => {
          if (typeof id !== "string" || !id || typeof name !== "string")
            throw new Error("Invalid uploaded voice");
          return { id, label: name };
        }),
      };
    },
  );
}

export async function uploadQwenVoice(opts: UpsertVoiceOptions) {
  const { consent } = opts;
  if (!consent?.trim()) throw new Error("A consent recording ID is required");
  const deadline = createDeadlineSignal(VOICE_UPLOAD_TIMEOUT_MS, "Qwen voice upload timed out");
  try {
    const signal = deadline.signal;
    const clip = await untilAborted(
      fetchReferenceClip(opts.refUrl, { fetch: opts.fetch, signal }),
      signal,
    );
    const form = new FormData();
    form.append("audio_sample", clip, `voice.${clipExtensionOf(opts.refUrl)}`);
    form.append("name", opts.id);
    form.append("consent", consent);
    if (opts.refText?.trim()) form.append("ref_text", opts.refText.trim());
    const res = await untilAborted(
      (opts.fetch ?? globalThis.fetch)(joinUrl(opts.baseUrl, "/v1/audio/voices"), {
        method: "POST",
        headers: await authHeaders(opts.getApiKey),
        body: form,
        signal,
      }),
      signal,
    );
    if (!res.ok) throw new VoiceUploadError(res.status, await voiceErrorMessage(res, signal));
    const body = await untilAborted(res.json(), signal);
    if (body?.success !== true || body.voice?.id !== opts.id)
      throw new Error("Unexpected Qwen voice registration response");
    return opts.id;
  } finally {
    deadline.clear();
  }
}
