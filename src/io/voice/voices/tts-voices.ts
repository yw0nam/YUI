/** Irodori's `/v1/audio/voices` API — lists, uploads, and deletes reference voices. */

import { joinUrl } from "../../../config/server-url";
import { createLogger, type Logger } from "../../../logger";
import { createDeadlineSignal, untilAborted } from "../../http/deadline";
import type { ServerFailure } from "../../http/server-check";
import { fetchReferenceClip } from "./reference-clip";

export const VOICES_REQUEST_TIMEOUT_MS = 10_000;
/** One budget for the clip read, the POST and the PUT fallback; the server may embed the clip before answering. */
export const VOICE_UPLOAD_TIMEOUT_MS = 30_000;

/** One listed voice — the server-side voice id plus its visible label when the list carries one. */
export interface VoiceEntry {
  id: string;
  label?: string;
}

export interface VoicesRequestOptions {
  baseUrl: string;
  model?: string;
  fetch?: typeof fetch;
  /** Resolves the TTS server key (Bearer) per request. Omitted/empty → no auth header. */
  getApiKey?: () => Promise<string | undefined>;
  logger?: Logger;
}

export async function authHeaders(
  getApiKey: (() => Promise<string | undefined>) | undefined,
): Promise<Record<string, string>> {
  const key = (await getApiKey?.())?.trim() || undefined;
  return key ? { Authorization: `Bearer ${key}` } : {};
}

export function httpFailure(status: number): ServerFailure {
  return status === 401 || status === 403 ? { kind: "refused" } : { kind: "http", status };
}

/** A thrown list read: the deadline fired, a 2xx body failed to read, or no response came. */
export function thrownFailure(deadline: AbortSignal, responded: boolean): ServerFailure {
  if (deadline.aborted) return { kind: "timeout" };
  return responded ? { kind: "malformed" } : { kind: "unreachable" };
}

/** Unwinds a non-ok list page from the fetch shell to its failure result. */
class VoiceListHttpFailure extends Error {
  failure: ServerFailure;
  constructor(failure: ServerFailure) {
    super("voice list http failure");
    this.failure = failure;
  }
}

/**
 * One voice-list operation on one deadline: pages are fetched with auth headers and read to JSON
 * under the signal; a non-ok page resolves to its failure kind, a throw to its thrown failure kind.
 */
export async function runVoiceList<R extends { kind: "ok" }>(
  opts: VoicesRequestOptions,
  timeoutMessage: string,
  log: Logger,
  read: (fetchPage: (url: string) => Promise<unknown>) => Promise<R>,
): Promise<R | ServerFailure> {
  const fetchImpl = opts.fetch ?? globalThis.fetch;
  const deadline = createDeadlineSignal(VOICES_REQUEST_TIMEOUT_MS, timeoutMessage);
  let responded = false;
  try {
    const fetchPage = async (url: string): Promise<unknown> => {
      const res = await untilAborted(
        fetchImpl(url, { headers: await authHeaders(opts.getApiKey), signal: deadline.signal }),
        deadline.signal,
      );
      responded = true;
      if (!res.ok) {
        log.warn("voice_list_failed", { status: res.status });
        throw new VoiceListHttpFailure(httpFailure(res.status));
      }
      return untilAborted(res.json(), deadline.signal);
    };
    return await read(fetchPage);
  } catch (err) {
    if (err instanceof VoiceListHttpFailure) return err.failure;
    log.warn("voice_list_failed", { error: String(err) });
    return thrownFailure(deadline.signal, responded);
  } finally {
    deadline.clear();
  }
}

/** Reads the message from an OpenAI-style error response. */
export async function voiceErrorMessage(res: Response, signal: AbortSignal): Promise<string> {
  try {
    const body = (await untilAborted(res.json(), signal)) as { error?: { message?: unknown } };
    const message = body?.error?.message;
    return typeof message === "string" && message.trim() ? message : "";
  } catch {
    return "";
  }
}

async function errorDetail(res: Response, signal: AbortSignal): Promise<string> {
  const message = await voiceErrorMessage(res, signal);
  return message ? `: ${message}` : "";
}

export class VoiceUploadError extends Error {
  readonly serverMessage: string;

  constructor(status: number, serverMessage: string) {
    super(`Voice upload failed (HTTP ${status})${serverMessage ? `: ${serverMessage}` : ""}`);
    this.serverMessage = serverMessage;
  }
}

/**
 * GETs {baseUrl}/v1/audio/voices and returns the server's voice ids — the TTS server is the
 * source of truth for the speaker list, and its ids are opaque strings (non-ASCII included).
 * A failed request resolves to its failure kind, so the caller can tell it from a server that
 * genuinely lists no voices, which resolves to an ok empty list.
 */
export async function listVoices(
  opts: VoicesRequestOptions,
): Promise<{ kind: "ok"; ids: string[] } | ServerFailure> {
  const log = opts.logger ?? createLogger("tts-voices");
  return runVoiceList(opts, "TTS voice list timed out", log, async (fetchPage) => {
    const body = (await fetchPage(joinUrl(opts.baseUrl, "/v1/audio/voices"))) as {
      data?: Array<{ id?: unknown }>;
    };
    const ids = (body.data ?? [])
      .map((v) => v.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
    return { kind: "ok", ids };
  });
}

/** The server validates the uploaded filename's extension, so it follows the imported clip. */
export function clipExtensionOf(refUrl: string): string {
  const path = refUrl.split(/[?#]/)[0];
  const ext = /\.([A-Za-z0-9]+)$/.exec(path)?.[1];
  if (!ext) throw new Error(`reference clip has no file extension: ${refUrl}`);
  return ext.toLowerCase();
}

export interface UpsertVoiceOptions extends VoicesRequestOptions {
  id: string;
  /** The name typed in the import naming row — Fish's model title; Irodori ignores it. */
  name?: string;
  /** The operator's recording ID, for adapters that require consent during upload. */
  consent?: string;
  refText?: string;
  /** asset:// URL of the reference clip (e.g. "asset://localhost/app-data/references/myvoice/clip.wav"). */
  refUrl: string;
}

/**
 * Create-or-replace: POSTs the clip, and on 409 (the id already exists) PUTs over it. Callers
 * therefore never branch on whether the server already knows the voice.
 */
export async function upsertVoice(opts: UpsertVoiceOptions): Promise<string | undefined> {
  const log = opts.logger ?? createLogger("tts-voices");
  if (!opts.refUrl) {
    throw new Error("upsertVoice requires a reference clip");
  }
  const deadline = createDeadlineSignal(VOICE_UPLOAD_TIMEOUT_MS, "TTS voice upload timed out");
  try {
    const fetchImpl = opts.fetch ?? globalThis.fetch;
    const filename = `${opts.id}.${clipExtensionOf(opts.refUrl)}`;
    const blob = await untilAborted(
      fetchReferenceClip(opts.refUrl, { fetch: fetchImpl, signal: deadline.signal }),
      deadline.signal,
    );
    const headers = await authHeaders(opts.getApiKey);
    const voicesUrl = joinUrl(opts.baseUrl, "/v1/audio/voices");

    const createForm = new FormData();
    createForm.append("file", blob, filename);
    createForm.append("voice_id", opts.id);
    let res = await untilAborted(
      fetchImpl(voicesUrl, { method: "POST", body: createForm, headers, signal: deadline.signal }),
      deadline.signal,
    );

    if (res.status === 409) {
      // voice_id travels in the path — PUT's body takes only the clip.
      const replaceForm = new FormData();
      replaceForm.append("file", blob, filename);
      res = await untilAborted(
        fetchImpl(`${voicesUrl}/${encodeURIComponent(opts.id)}`, {
          method: "PUT",
          body: replaceForm,
          headers,
          signal: deadline.signal,
        }),
        deadline.signal,
      );
    }

    if (!res.ok) {
      throw new Error(
        `TTS voice upload failed (HTTP ${res.status})${await errorDetail(res, deadline.signal)}`,
      );
    }
    log.info("voice_uploaded", { id: opts.id });
  } finally {
    deadline.clear();
  }
  // The server keeps the caller's id — there is no server-assigned one to adopt.
  return undefined;
}

export async function deleteVoice(opts: VoicesRequestOptions & { id: string }): Promise<void> {
  const log = opts.logger ?? createLogger("tts-voices");
  const fetchImpl = opts.fetch ?? globalThis.fetch;
  const deadline = createDeadlineSignal(VOICES_REQUEST_TIMEOUT_MS, "TTS voice delete timed out");
  try {
    const res = await untilAborted(
      fetchImpl(joinUrl(opts.baseUrl, `/v1/audio/voices/${encodeURIComponent(opts.id)}`), {
        method: "DELETE",
        headers: await authHeaders(opts.getApiKey),
        signal: deadline.signal,
      }),
      deadline.signal,
    );
    const detail = res.ok ? "" : await errorDetail(res, deadline.signal);
    if (!res.ok && (res.status !== 404 || !detail)) {
      throw new Error(`TTS voice delete failed (HTTP ${res.status})${detail}`);
    }
    log.info("voice_deleted", { id: opts.id });
  } finally {
    deadline.clear();
  }
}
