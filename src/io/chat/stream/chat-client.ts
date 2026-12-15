/**
 * Chat client — thin ADAPTER over the official `openai` SDK.
 *
 * `streamChat` builds the SDK client and maps the Chat Completions stream (chat-completions-stream.ts)
 * onto `ChatStreamEvent`.
 *
 * Transport: Tauri webview gets CORS bypass + SSE streaming via the fetch injected by tauri-plugin-cors-fetch
 *   (plugin-http cannot stream SSE). `selectFetch()` chooses fetch per environment and injects it into
 *   `StreamChatOptions.fetch` for the SDK. dev/browser use global fetch.
 */

import OpenAI from "openai";

import type {
  ControlEnvelope,
  EndpointsConfig,
  ExpressArgs,
  ToolStatus,
  Usage,
} from "../../../contract";
import { isTauri } from "../../../tauri-env";
import type { ClientToolRegistry } from "../tools/client-tools";
import type { CCMessage } from "./chat-completions";
import { streamChatCompletions } from "./chat-completions-stream";

/** Incremental events streamed to client during parsing. */
export type ChatStreamEvent =
  | { type: "speech_delta"; text: string }
  | { type: "speech_done"; text: string }
  /** The backend's reasoning text as it streams; never spoken, never stored. */
  | { type: "reasoning"; delta: string }
  | { type: "express"; args: ExpressArgs }
  | { type: "tool_status"; status: ToolStatus }
  | { type: "usage"; usage: Usage }
  | { type: "completed"; envelope: ControlEnvelope }
  | { type: "error"; message: string; status?: number }
  /** any wire activity we don't otherwise consume — resets the caller's idle watchdog without ending "thinking". */
  | { type: "keepalive" };

/**
 * Creates a client via `new OpenAI(opts)`. The real SDK is an ES class requiring `new`,
 * but some test mocks (arrow-wrapped factories) cannot be called as constructors → only
 * for "not a constructor" fallback to plain call. Normal path (real SDK) always uses `new`.
 */
function makeClient(opts: ConstructorParameters<typeof OpenAI>[0]): OpenAI {
  try {
    return new OpenAI(opts);
  } catch (err) {
    if (err instanceof TypeError && /is not a constructor/.test(err.message)) {
      return (OpenAI as unknown as (o: typeof opts) => OpenAI)(opts);
    }
    throw err;
  }
}

export interface ChatRequest {
  /** Top-level reasoning_effort. Omitted if unset. */
  reasoning_effort?: "none" | "minimal" | "low" | "medium";
  /** Mid-flight abort. */
  signal?: AbortSignal;
  /** The turn this request belongs to; handed to every client tool call it runs. */
  turnId?: string;
  /** Pre-assembled messages (chat-completions.buildCCMessages). */
  messages?: CCMessage[];
}

export interface StreamChatOptions {
  /**
   * Backend auth key (Bearer). SecretProvider resolves and caller passes it.
   * Unset defaults to unauthenticated local placeholder — backends enforcing keys return 401.
   */
  apiKey?: string;
  /** Transport fetch override. Tauri uses cors-fetch's fetchCORS, dev/browser undefined (global fetch). */
  fetch?: typeof globalThis.fetch;
  /** Client-declared tools; an empty registry declares none and makes no round trip. */
  tools: ClientToolRegistry;
}

/**
 * Selects fetch per environment. Tauri webview uses `fetchCORS` injected by tauri-plugin-cors-fetch
 * (CORS bypass + SSE streaming). Browser/vitest undefined → global fetch.
 */
export async function selectFetch(): Promise<typeof globalThis.fetch | undefined> {
  const g = globalThis as { fetchCORS?: unknown };
  if (isTauri()) {
    if (typeof g.fetchCORS === "function") return g.fetchCORS as typeof globalThis.fetch;
  }
  return undefined;
}

/** Builds the SDK client and streams one turn over Chat Completions. */
export async function* streamChat(
  config: EndpointsConfig,
  request: ChatRequest,
  opts: StreamChatOptions,
): AsyncGenerator<ChatStreamEvent> {
  // Abort immediately without hang if signal already aborted.
  if (request.signal?.aborted) return;

  // The SDK appends /chat/completions after baseURL, so baseURL is the API root (e.g., .../v1).
  // Unset apiKey defaults to unauthenticated placeholder.
  const clientOpts: ConstructorParameters<typeof OpenAI>[0] = {
    baseURL: config.chat_base_url,
    apiKey: opts.apiKey ?? "yui-local-placeholder",
    dangerouslyAllowBrowser: true,
  };
  if (opts.fetch != null) {
    clientOpts.fetch = opts.fetch;
  }
  const client = makeClient(clientOpts);

  yield* streamChatCompletions(client, config, request, opts.tools);
}
