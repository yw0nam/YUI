/** Shared STT upload: mic constraints, 16 kHz WAV encoding, resampling, and the transcription request. */

import { joinUrl } from "../../config/server-url";
import type { EndpointsConfig } from "../../contract";
import { createLogger } from "../../logger";
import { createDeadlineSignal, untilAborted } from "../http/deadline";

const log = createLogger("transcribe");

// The constraints @ricky0123/vad-web asks getUserMedia for by default.
export const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { channelCount: 1, echoCancellation: true, autoGainControl: true, noiseSuppression: true },
};

// Deadline so a hung STT request settles instead of silently discarding the captured utterance forever.
// 10 s: a captured utterance is a few seconds of audio, so a transcription still pending past it is hung.
export const STT_REQUEST_TIMEOUT_MS = 10_000;

/** Stops every track of a mic stream. */
export function releaseTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

/** Encode Float32Array PCM (16 kHz, mono) to a WAV Blob. */
export function encodeWav(samples: Float32Array): Blob {
  const sampleRate = 16000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = samples.length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  return new Blob([buffer], { type: "audio/wav" });
}

/** Resample mono samples to 16 kHz with linear interpolation; 16 kHz or lower passes through. */
export function downsampleTo16k(samples: Float32Array, sourceRate: number): Float32Array {
  const targetRate = 16000;
  if (sourceRate <= targetRate) return samples;
  const ratio = sourceRate / targetRate;
  const length = Math.floor(samples.length / ratio);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const pos = i * ratio;
    const low = Math.floor(pos);
    const high = Math.min(low + 1, samples.length - 1);
    const frac = pos - low;
    out[i] = samples[low] * (1 - frac) + samples[high] * frac;
  }
  return out;
}

export interface TranscribeOptions {
  config: EndpointsConfig;
  fetch?: typeof fetch;
  /** Resolves the STT server key (Bearer) per request. Omitted/empty → no auth header. */
  getApiKey?: () => Promise<string | undefined>;
}

export type TranscribeResult = { ok: true; text: string } | { ok: false; detail: string };

/** Uploads one WAV and returns the transcript text or the failure detail; never rejects. */
export async function transcribe(wav: Blob, options: TranscribeOptions): Promise<TranscribeResult> {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const form = new FormData();
  form.append("file", wav, "audio.wav");

  const deadline = createDeadlineSignal(STT_REQUEST_TIMEOUT_MS, "STT request timed out");
  try {
    // Bearer only — never set Content-Type here: FormData needs the browser-set multipart boundary.
    const key = (await options.getApiKey?.())?.trim() || undefined;
    const cfg = options.config;
    if (cfg.stt_model) form.append("model", cfg.stt_model);
    const language = cfg.stt_language?.trim().toLowerCase();
    if (language && language !== "auto") form.append("language", language);
    const res = await fetchImpl(joinUrl(cfg.stt_base_url, "/audio/transcriptions"), {
      method: "POST",
      body: form,
      headers: key ? { Authorization: `Bearer ${key}` } : undefined,
      signal: deadline.signal,
    });
    if (!res.ok) {
      log.warn("stt_request_failed", { status: res.status });
      return { ok: false, detail: `HTTP ${res.status}` };
    }
    const data = (await untilAborted(res.json(), deadline.signal)) as { text: string };
    return { ok: true, text: data.text };
  } catch (err) {
    // The Tauri transport rejects with its own cancel error; the deadline's reason names the timeout.
    const cause = deadline.signal.aborted ? deadline.signal.reason : err;
    log.warn("stt_error", { error: String(cause) });
    return {
      ok: false,
      detail: cause instanceof Error ? cause.message : "STT request failed",
    };
  } finally {
    deadline.clear();
  }
}
