/** One TTS provider: the shared synth HTTP call, plus the provider's own request, voices and health. */

import type { ServerCheck, ServerFailure } from "../../chat/models/server-check";
import { createDeadlineSignal, untilAborted } from "../deadline";
import type { UpsertVoiceOptions, VoiceEntry, VoicesRequestOptions } from "../voices/tts-voices";

/** Per-call synthesis direction that is not part of the spoken text. */
export interface TtsSynthCallOptions {
  /** Voice tag from the cue (emoji for Irodori). */
  emotion_text?: string;
  /** Natural-language voice direction. */
  caption?: string;
}

/** The provider-shaped wire request: URL path under the base URL, extra headers, JSON body. */
export interface SpeechRequest {
  path: string;
  headers?: Record<string, string>;
  body: Record<string, unknown>;
}

/** `VoicesRequestOptions` plus the model and voice of one synthesis. */
export type TtsSynthesisTarget = VoicesRequestOptions & { model?: string; voice?: string };

export interface ManualVoiceScope {
  url: string;
  legacyVoiceId: (stored: string | null, configured?: string) => string;
}

/** The TTS request got no answer: the fetch rejected, or the deadline fired before a response. */
export class TtsUnreachableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TtsUnreachableError";
  }
}

// 30 s: synths queued behind other windows' requests on a shared TTS server answer within it.
export const TTS_SYNTH_TIMEOUT_MS = 30_000;

export abstract class TtsProviderAdapter {
  abstract readonly displayName: string;
  abstract readonly defaultUrl: string;
  abstract readonly defaultModel: string;
  /** true: an upload keeps the caller's voice id. */
  readonly keepsVoiceId: boolean = false;
  /** true: the provider speaks any voice id, not just listed ones. */
  readonly takesAnyVoiceId: boolean = false;

  protected abstract buildRequest(
    input: string,
    call: TtsSynthCallOptions | undefined,
    parts: { model?: string; voice?: string },
  ): SpeechRequest;

  async synthesize(
    target: TtsSynthesisTarget,
    input: string,
    signal?: AbortSignal,
    call?: TtsSynthCallOptions,
  ): Promise<ArrayBuffer> {
    const fetchImpl = target.fetch ?? globalThis.fetch;
    const request = this.buildRequest(input, call, { model: target.model, voice: target.voice });
    const url = `${target.baseUrl.replace(/\/+$/, "")}${request.path}`;
    const key = (await target.getApiKey?.())?.trim() || undefined;
    const deadline = createDeadlineSignal(TTS_SYNTH_TIMEOUT_MS, "TTS request timed out");
    const requestSignal = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;

    try {
      const res = await untilAborted(
        fetchImpl(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...request.headers,
            ...(key ? { Authorization: `Bearer ${key}` } : {}),
          },
          body: JSON.stringify(request.body),
          signal: requestSignal,
        }),
        requestSignal,
      ).catch((err: unknown) => {
        if (signal?.aborted) throw err;
        throw new TtsUnreachableError(String(err));
      });

      if (!res.ok) {
        let detail = "";
        try {
          const j = (await untilAborted(res.json(), requestSignal)) as {
            error?: { message?: string };
          };
          if (j?.error?.message) detail = `: ${j.error.message}`;
        } catch {
          /* non-JSON body */
        }
        throw new Error(`TTS request failed (HTTP ${res.status})${detail}`);
      }

      return await untilAborted(res.arrayBuffer(), requestSignal);
    } finally {
      deadline.clear();
    }
  }

  abstract listVoices(
    conn: VoicesRequestOptions,
  ): Promise<{ kind: "ok"; voices: VoiceEntry[] } | ServerFailure>;
  /** A catalog of manually entered voice IDs is stored under this key for the endpoint. */
  manualVoiceScope?(baseUrl: string | undefined): ManualVoiceScope | undefined;
  /** Absent: the provider takes no uploaded voices. */
  upsertVoice?(opts: UpsertVoiceOptions): Promise<string | undefined>;
  removeVoice?(opts: VoicesRequestOptions & { id: string }): Promise<void>;
  /** Present on a provider whose voice list says nothing about the server; absent, the caller's voice list refresh is the check. */
  checkHealth?(server: {
    baseUrl: string;
    apiKey: string | undefined;
    fetch: typeof fetch;
  }): Promise<ServerCheck>;
}
