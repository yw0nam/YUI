/** One TTS provider: the shared synth HTTP call, plus the provider's own request, voices and health. */

import { joinUrl } from "../../../config/server-url";
import type { EmotionId, VoiceSchema } from "../../../contract";
import { shortHash, voiceIdFromName } from "../../assets/safe-id";
import { createDeadlineSignal, untilAborted } from "../../http/deadline";
import type { ServerCheck, ServerFailure } from "../../http/server-check";
import type { UpsertVoiceOptions, VoiceEntry, VoicesRequestOptions } from "../voices/tts-voices";
import { validVoice } from "./voice-schema";

/** Per-call synthesis direction that is not part of the spoken text. */
export interface TtsSynthCallOptions {
  /** Voice direction in the provider's schema; the request carries it only when it fits. */
  voice?: Record<string, unknown>;
  /** The voice schema id the backend validated this voice against. */
  voice_spec_id?: string;
}

/** The provider's path (including any query), extra headers and optional JSON body. */
export interface SpeechRequest {
  path: string;
  headers?: Record<string, string>;
  body?: Record<string, unknown>;
}

/** One tunable synthesis parameter. */
export interface TtsParamSchema {
  type: "number" | "integer";
  minimum: number;
  /** Absent: no upper bound. */
  maximum?: number;
  default: number;
}

/** A provider's tunable parameters, a flat JSON Schema object. */
export interface TtsParamsSpec {
  type: "object";
  properties: Record<string, TtsParamSchema>;
}

export type TtsParamValues = Record<string, number>;

/** `VoicesRequestOptions` plus the voice and parameters of one synthesis. */
export type TtsSynthesisTarget = VoicesRequestOptions & {
  voice?: string;
  params?: TtsParamValues;
  /** The selected model's voice schema as last fetched from the server. */
  serverVoiceSchema?: VoiceSchema;
};

/** The TTS request got no answer: the fetch rejected, or the deadline fired before a response. */
export class TtsUnreachableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TtsUnreachableError";
  }
}

// 30 s: synths queued behind other windows' requests on a shared TTS server answer within it.
export const TTS_SYNTH_TIMEOUT_MS = 30_000;

/** A stored value the parameter's spec admits. */
function isParamValue(value: unknown, schema: TtsParamSchema): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= schema.minimum &&
    (schema.maximum === undefined || value <= schema.maximum) &&
    (schema.type !== "integer" || Number.isInteger(value))
  );
}

export abstract class TtsProviderAdapter {
  abstract readonly displayName: string;
  abstract readonly defaultUrl: string;
  abstract readonly defaultModel: string;
  /** The parameters this provider's speech request takes. */
  readonly paramsSpec: TtsParamsSpec = { type: "object", properties: {} };
  /** true: an upload keeps the caller's voice id. */
  readonly keepsVoiceId: boolean = false;
  readonly requiresConsentId: boolean = false;
  /** The voice list depends on the selected model even when the endpoint stays the same. */
  readonly voicesByModel: boolean = false;
  /** This provider's voice for each emotion a filler line can carry; null: none. */
  protected readonly emotionVoices: Readonly<
    Record<EmotionId, Record<string, unknown> | null>
  > | null = null;
  readonly importIdFromName = voiceIdFromName;
  get canReuploadVoice(): boolean {
    return this.keepsVoiceId && !this.requiresConsentId;
  }
  /** The endpoint whose own pasted voice IDs and pick apply at this URL; undefined when every URL shares them. */
  voiceIdEndpoint(_baseUrl: string | undefined): string | undefined {
    return undefined;
  }
  /** Whether the Voice tab offers the paste-a-voice-id field at this URL. */
  takesPastedVoiceId(baseUrl: string | undefined): boolean {
    return this.voiceIdEndpoint(baseUrl) !== undefined;
  }

  protected abstract buildRequest(
    input: string,
    voice: Record<string, unknown> | undefined,
    parts: { model?: string; voice?: string; params: TtsParamValues },
  ): SpeechRequest;

  /** The voice direction this provider and model declare; absent when they take none. */
  protected voiceSchema(snapshot: {
    model?: string;
    serverVoiceSchema?: VoiceSchema;
  }): VoiceSchema | null {
    return snapshot.serverVoiceSchema ?? null;
  }

  /** The published voice schema plus the id a backend echoes back with a voice. */
  voiceSpec(snapshot: {
    model?: string;
    serverVoiceSchema?: VoiceSchema;
  }): { schema: VoiceSchema; id: string } | null {
    const schema = this.voiceSchema(snapshot);
    if (schema === null) return null;
    return { schema, id: shortHash(`${this.displayName}\n${JSON.stringify(schema)}`) };
  }

  /** The stored values a request carries: each one the spec admits, or the parameter's default. */
  effectiveParams(stored: unknown): TtsParamValues {
    const saved =
      typeof stored === "object" && stored !== null && !Array.isArray(stored)
        ? (stored as Record<string, unknown>)
        : {};
    const values: TtsParamValues = {};
    for (const [name, schema] of Object.entries(this.paramsSpec.properties)) {
      const value = saved[name];
      values[name] = isParamValue(value, schema) ? value : schema.default;
    }
    return values;
  }

  /** The call's voice when its id and shape fit the live spec; otherwise undefined. */
  private acceptedVoice(
    model: string | undefined,
    serverVoiceSchema: VoiceSchema | undefined,
    call: TtsSynthCallOptions | undefined,
  ): Record<string, unknown> | undefined {
    if (call?.voice === undefined) return undefined;
    const spec = this.voiceSpec({ model, serverVoiceSchema });
    if (spec === null) return undefined;
    if (call.voice_spec_id !== undefined && call.voice_spec_id !== spec.id) return undefined;
    return validVoice(spec.schema, call.voice);
  }

  /** The voice this emotion carries for a filler line, if this provider's model accepts it. */
  voiceForEmotion(
    emotion: EmotionId,
    snapshot: { model?: string; serverVoiceSchema?: VoiceSchema },
  ): Record<string, unknown> | undefined {
    const voice = this.emotionVoices?.[emotion];
    if (voice === undefined || voice === null) return undefined;
    return this.acceptedVoice(snapshot.model, snapshot.serverVoiceSchema, { voice });
  }

  async synthesize(
    target: TtsSynthesisTarget,
    input: string,
    signal?: AbortSignal,
    call?: TtsSynthCallOptions,
  ): Promise<ArrayBuffer> {
    const fetchImpl = target.fetch ?? globalThis.fetch;
    const voice = this.acceptedVoice(target.model, target.serverVoiceSchema, call);
    const request = this.buildRequest(input, voice, {
      model: target.model,
      voice: target.voice,
      params: target.params ?? {},
    });
    const url = joinUrl(target.baseUrl, request.path);
    const key = (await target.getApiKey?.())?.trim() || undefined;
    const deadline = createDeadlineSignal(TTS_SYNTH_TIMEOUT_MS, "TTS request timed out");
    const requestSignal = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;

    try {
      const res = await untilAborted(
        fetchImpl(url, {
          method: "POST",
          headers: {
            ...(request.body !== undefined ? { "Content-Type": "application/json" } : {}),
            ...request.headers,
            ...(key ? { Authorization: `Bearer ${key}` } : {}),
          },
          ...(request.body !== undefined ? { body: JSON.stringify(request.body) } : {}),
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
  ): Promise<{ kind: "ok"; voices: VoiceEntry[]; voiceSchema?: VoiceSchema } | ServerFailure>;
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
