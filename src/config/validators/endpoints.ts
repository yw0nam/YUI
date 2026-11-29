/** Validates endpoint URLs and models; an empty value leaves the feature off. */
import type { EndpointsConfig, TtsProviderName } from "../../contract";
import { TTS_PROVIDERS } from "../tts-provider";
import { assertValid, ConfigError, isObject } from "./shared";

const VOICE_LOCALES = ["en", "ja", "ko"] as const;

/** Collects tts_default_voices — exactly the three app languages, each a non-blank voice id + label. */
function defaultVoices(
  issues: string[],
  v: unknown,
): NonNullable<EndpointsConfig["tts_default_voices"]> {
  const out = {
    en: { id: "", name: "" },
    ja: { id: "", name: "" },
    ko: { id: "", name: "" },
  };
  if (!isObject(v)) {
    issues.push(`tts_default_voices must be an object (got: ${JSON.stringify(v)})`);
    return out;
  }
  for (const key of Object.keys(v)) {
    if (!(VOICE_LOCALES as readonly string[]).includes(key)) {
      issues.push(
        `tts_default_voices key must be one of ${VOICE_LOCALES.join(", ")} (got: "${key}")`,
      );
    }
  }
  for (const loc of VOICE_LOCALES) {
    const entry = v[loc];
    if (!isObject(entry)) {
      issues.push(`tts_default_voices.${loc} must be an object (got: ${JSON.stringify(entry)})`);
      continue;
    }
    for (const field of ["id", "name"] as const) {
      const s = entry[field];
      if (typeof s === "string" && s.trim()) out[loc][field] = s;
      else {
        issues.push(
          `tts_default_voices.${loc}.${field} must be a non-blank string (got: ${JSON.stringify(s)})`,
        );
      }
    }
  }
  return out;
}

/** A missing or empty key means the feature is off. */
function unset(v: unknown): boolean {
  return v === undefined || v === "";
}

export function validateEndpoints(file: string, raw: unknown): EndpointsConfig {
  const issues: string[] = [];
  if (!isObject(raw)) {
    throw new ConfigError(file, ["not an object"]);
  }
  const httpUrl = (k: string): string => {
    const v = raw[k];
    if (typeof v === "string" && /^https?:\/\//.test(v)) {
      try {
        new URL(v);
        return v;
      } catch {
        // 파서가 못 읽는 URL은 요청 시점에 터지므로 설정 시점에 거른다.
      }
    }
    issues.push(`${k} must be an http(s) URL (got: ${JSON.stringify(v)})`);
    return "";
  };
  // 서비스 URL은 선택 — 미설정이면 해당 기능 off. 값이 있으면 http(s)여야 함.
  const optHttpUrl = (k: string): string => (unset(raw[k]) ? "" : httpUrl(k));
  const chat_base_url = optHttpUrl("chat_base_url");
  const stt_base_url = optHttpUrl("stt_base_url");
  const tts_base_url = optHttpUrl("tts_base_url");
  // chat_model: optional. If present, must be a non-empty string (model ID is config's concern).
  const chat_model = raw.chat_model;
  if (chat_model !== undefined && (typeof chat_model !== "string" || chat_model.trim() === "")) {
    issues.push(`chat_model must be a non-blank string (got: ${JSON.stringify(chat_model)})`);
  }
  // chat_instructions: optional. If present, must be a string (Responses `instructions` nudge, config's concern).
  const chat_instructions = raw.chat_instructions;
  if (chat_instructions !== undefined && typeof chat_instructions !== "string") {
    issues.push(`chat_instructions must be a string (got: ${JSON.stringify(chat_instructions)})`);
  }
  // chat_api: optional enum. When set, only a CHAT_APIS value is allowed; omitted when unset (upstream default).
  const rawChatApi = raw.chat_api;
  const isChatApi = (v: unknown): v is NonNullable<EndpointsConfig["chat_api"]> =>
    v === "responses" || v === "chat_completions" || v === "push";
  if (rawChatApi !== undefined && !isChatApi(rawChatApi)) {
    issues.push(
      `chat_api must be one of "responses" | "chat_completions" | "push" (got: ${JSON.stringify(rawChatApi)})`,
    );
  }
  const chat_api: EndpointsConfig["chat_api"] = isChatApi(rawChatApi) ? rawChatApi : undefined;
  // tts_provider: optional enum, irodori when unset (resolved by ttsProviderOf).
  const rawTtsProvider = raw.tts_provider;
  const isTtsProvider = (v: unknown): v is TtsProviderName =>
    (TTS_PROVIDERS as readonly unknown[]).includes(v);
  if (rawTtsProvider !== undefined && !isTtsProvider(rawTtsProvider)) {
    issues.push(
      `tts_provider must be one of ${TTS_PROVIDERS.map((p) => `"${p}"`).join(" | ")} (got: ${JSON.stringify(rawTtsProvider)})`,
    );
  }
  const tts_provider = isTtsProvider(rawTtsProvider) ? rawTtsProvider : undefined;
  // stt_model / stt_language / tts_model / tts_speaker: optional. The service default applies when unset.
  const optStr = (
    k: "stt_model" | "stt_language" | "tts_model" | "tts_speaker",
  ): string | undefined => {
    const v = raw[k];
    if (v !== undefined && (typeof v !== "string" || v.trim() === "")) {
      issues.push(`${k} must be a non-blank string (got: ${JSON.stringify(v)})`);
      return undefined;
    }
    return typeof v === "string" ? v : undefined;
  };
  const tts_model = optStr("tts_model");
  const tts_speaker = optStr("tts_speaker");
  const stt_model = optStr("stt_model");
  const stt_language = optStr("stt_language");
  const tts_default_voices =
    raw.tts_default_voices === undefined
      ? undefined
      : defaultVoices(issues, raw.tts_default_voices);
  // tts_max_inflight: optional, integer ≥ 1.
  const tts_max_inflight = raw.tts_max_inflight;
  if (
    tts_max_inflight !== undefined &&
    (typeof tts_max_inflight !== "number" ||
      !Number.isInteger(tts_max_inflight) ||
      tts_max_inflight < 1)
  ) {
    issues.push(
      `tts_max_inflight must be an integer >= 1 (got: ${JSON.stringify(tts_max_inflight)})`,
    );
  }

  // ── context window ───────────────────────────────────────────────────────────
  // chat_model_context_window: optional, finite number > 0. undefined when unset.
  const chat_model_context_window = raw.chat_model_context_window;
  if (
    chat_model_context_window !== undefined &&
    (typeof chat_model_context_window !== "number" ||
      !Number.isFinite(chat_model_context_window) ||
      chat_model_context_window <= 0)
  ) {
    issues.push(
      `chat_model_context_window must be a finite number > 0 (got: ${JSON.stringify(chat_model_context_window)})`,
    );
  }

  assertValid(file, issues);
  return {
    chat_base_url,
    ...(typeof chat_instructions === "string" ? { chat_instructions } : {}),
    ...(typeof chat_model === "string" ? { chat_model } : {}),
    ...(chat_api !== undefined ? { chat_api } : {}),
    stt_base_url,
    ...(stt_model !== undefined ? { stt_model } : {}),
    ...(stt_language !== undefined ? { stt_language } : {}),
    tts_base_url,
    ...(tts_provider !== undefined ? { tts_provider } : {}),
    ...(tts_model !== undefined ? { tts_model } : {}),
    ...(tts_speaker !== undefined ? { tts_speaker } : {}),
    ...(tts_default_voices !== undefined ? { tts_default_voices } : {}),
    ...(typeof tts_max_inflight === "number" ? { tts_max_inflight } : {}),
    ...(typeof chat_model_context_window === "number" ? { chat_model_context_window } : {}),
  };
}
