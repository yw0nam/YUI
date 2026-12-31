/**
 * Backend caller — B1–B5 call sequence.
 *
 * Sends tier2 events to backend judgment. Backend side of the firing≠judgment boundary:
 * Speech decision is based solely on whether speech_text is empty (no separate flag: silence = empty speech_text).
 *
 *  B1 package_context — Assemble InputContext (user_text + env.timestamp + env.timezone).
 *  B2 POST — io/chat-client.streamChat(config, req, { fetch, apiKey }). SSE owned by chat-client
 *     — not parsed directly here. In-flight abort via AbortSignal. idle-gap watchdog
 *     (PRE_SPEECH_TIMEOUT_MS while the last event wasn't speech, SPEECH_IDLE_TIMEOUT_MS once it
 *     was, resetting on each event) aborts stalled calls — normal turns with long thinking/tool
 *     rounds/streaming are not killed.
 *  B3 parse — chat-client's `completed` event already assembled ControlEnvelope.
 *     No completed received → parse_error.
 *  B4 speech gate — speak only when speech_text is not empty. Empty text = silence,
 *     no separate flag. emotion/motion rendered regardless of silence.
 *  B5 dispatch_to_renderer — when per-beat cue streamed, TTS pipeline applies
 *     emotion/motion audio-timed (express→turnOutput.cue), otherwise at completed, and only for an
 *     envelope that carries one of the two channels: renderer.applyDirective(envelope).
 *     speech_text→turnOutput.speak + tool_status→turnFeed (flowed to TTS/UI in app/turn/wire-dispatcher.ts).
 *
 * Silent drop classification: parse_error(WARN) / network_drop(WARN) / network_stall(WARN, idle timeout).
 */

import { type ClientContext, type EndpointsConfig, isWebSocketApi } from "../../contract";
import {
  type ChatHistoryEntry,
  selectSendSuffix,
} from "../../io/chat/conversation/chat-history-store";
import type { OverheardBlock } from "../../io/chat/conversation/overheard/overheard-reader";
import { type ChatRequest, streamChat } from "../../io/chat/stream/chat-client";
import { buildCCMessages } from "../../io/chat/stream/chat-completions";
import { frameClientContext } from "../../io/chat/stream/client-context-frame";
import type { ClientToolRegistry } from "../../io/chat/tools/client-tools";
import type { Logger } from "../../logger";
import { createLogger } from "../../logger";
import type { ContextWordingOverrides } from "../../settings/backend/context-wording-settings";
import { isFocusTurn, isInstantReplyTurn, isSignalsEvent, sendIdOf } from "../core/classify";
import type { Turn } from "../turn/turn";
import { renderClientContext } from "./client-context-text";
import { buildContext, type ContextProviders, userTextOf } from "./context-builder";
import { buildTurnInput, encodeInput } from "./request-input";
import { createReplySettler, type SettleDeps } from "./settle-reply";
import { refuseOversizedSkill, requestTurnSize } from "./skill-size";
import { type AttemptResult, createStreamAttempt, type StreamAttemptDeps } from "./stream-attempt";
import type { TurnErrorDetail, TurnOutcome } from "./turn-outcome";
import { recordSentTurn } from "./turn-recording";
import { createWebSocketCall, type WebSocketCallDeps } from "./websocket-call";

const baseLog = createLogger("backend-caller");

/**
 * Whether a chat turn has an address to reach. `""` means not configured — a turn settles
 * `not_configured` and the onboarding hint points the user at the settings panel.
 */
export function isChatConfigured(cfg: Pick<EndpointsConfig, "chat_base_url">): boolean {
  return Boolean(cfg.chat_base_url);
}

export type { TurnErrorDetail, TurnFailure, TurnOutcome } from "./turn-outcome";

/** Adds the streaming path's own deps to the sets the WebSocket path and the reply settle declare, so each field is declared once. */
interface BackendCallerDeps extends WebSocketCallDeps, SettleDeps, StreamAttemptDeps {
  /** The current session's transcript replays onto every request. */
  transcript?: NonNullable<WebSocketCallDeps["transcript"]> & {
    entriesAfterLastBoundary(): ChatHistoryEntry[];
  };
  /** Chat backend auth key resolution (SecretProvider). Unauthenticated placeholder if absent. */
  getApiKey: () => Promise<string | undefined>;
  /** Transport fetch selection (selectFetch). Tauri=cors-fetch, dev=undefined. */
  getFetch: () => Promise<typeof globalThis.fetch | undefined>;
  /** The per-turn context reads. */
  contextProviders?: Omit<ContextProviders, "onScreenshotError">;
  /** Marks a turn's overheard lines heard — called only when that turn ends ok. */
  commitOverheard?: (blocks: OverheardBlock[]) => void;
  /** Current agent setting snapshot; its reasoning effort is reflected in the request when present. */
  getAgentSettings?: () => import("../../settings/backend/agent-settings").AgentSettings;
  /** The assembled card for this turn; null sends config.chat_instructions alone. */
  getCardText?: () => { system: string; postHistory: string } | null;
  /** Per-line wording overrides for `client_context`, resolved once per turn. */
  getContextWording?: () => ContextWordingOverrides;
  /** Client-declared tool registry, resolved per turn so vocabulary edits land on the next call. */
  clientTools: () => ClientToolRegistry;
  /** The user typed or spoke, so the WebSocket turns still outstanding are stopped with the speech. */
  onWebSocketTurnCut?: () => void;
  /** Structured logging (defaults to backend_caller namespace logger if absent). */
  logger?: Logger;
  /** Chat stream transport. Defaults to the real streamChat; injected in tests to script a turn. */
  stream?: typeof streamChat;
}

export interface BackendCaller {
  /**
   * Execute B1–B5 for one admitted turn. In-flight aborted if externalSignal aborts.
   * Never throws — failures expressed as a TurnOutcome failure value (dispatcher branches).
   * A stream error carrying an HTTP status invokes onErrorDetail with {status, bare server
   * message}, and a WebSocket turn's error frame with {message}, before the failure outcome resolves.
   */
  call(
    turn: Turn,
    externalSignal?: AbortSignal,
    onErrorDetail?: (detail: TurnErrorDetail) => void,
  ): Promise<TurnOutcome>;
}

export function createBackendCaller(deps: BackendCallerDeps): BackendCaller {
  const log = deps.logger ?? baseLog;
  const stream = deps.stream ?? streamChat;
  const streamAttempt = createStreamAttempt(deps, log, stream);
  const webSocketCall = createWebSocketCall(deps, log);
  const replySettler = createReplySettler(deps, log);

  async function call(
    turn: Turn,
    externalSignal?: AbortSignal,
    onErrorDetail?: (detail: TurnErrorDetail) => void,
  ): Promise<TurnOutcome> {
    const env = turn.trigger;
    // WebSocket mode sends the turn on the socket and holds the call open until its first render.
    const isWebSocket = isWebSocketApi(deps.config.chat_api);
    if (externalSignal?.aborted) {
      return "superseded_by_user";
    }

    // Clean up remaining audio/speech bubble from the previous (superseded) turn — once before first delta.
    // On WebSocket nothing the backend pushes stops speech, so only a turn the user typed or spoke
    // does: it cuts the reply being spoken and the renders still to come for it. This runs before
    // buildContext, which reads the previous-turn record the cut is about to write.
    const userSpoke = userTextOf(env) !== undefined;
    if (!isWebSocket || userSpoke) deps.turnOutput?.interrupt();
    if (isWebSocket && userSpoke) deps.onWebSocketTurnCut?.();

    // The reply wait — waiting attention and the resting thinking face — runs from call entry
    // until the first response output (first speech_delta, express cue or render) or any turn exit.
    // The filler bridge (filler lines and thinking body motion) starts immediately only when a
    // filler pool is active and the turn is no instant reaction, Focus end, or signals turn.
    // call() may overlap turns, so keep state per-invocation local (never closure/module scope).
    let waitingStarted = false;
    let thinkingStarted = false;
    let thinkingDone = false;
    // Everything this call feeds the shared turn feed carries this owner, so a superseded
    // call's late frames cannot touch a newer turn's chip or cycle.
    const owner = `stream:${turn.id}`;
    const startWaiting = () => {
      if (waitingStarted || thinkingDone) return;
      waitingStarted = true;
      deps.turnOutput?.waitingStart(turn.id);
    };
    const startThinking = () => {
      if (thinkingStarted || thinkingDone) return;
      thinkingStarted = true;
      deps.turnOutput?.thinkingStart(turn.id);
    };
    const endThinking = () => {
      if (thinkingDone) return;
      thinkingDone = true;
      if (thinkingStarted) deps.turnOutput?.thinkingEnd(turn.id);
      if (waitingStarted) deps.turnOutput?.waitingEnd(turn.id);
    };

    // Session this turn belongs to — compared again before the transcript append (R2): a reset
    // landing mid-flight opens a new session, and this turn must not contribute to it.
    const startSessionToken = deps.transcript?.sessionToken();

    // Wrap entire span in try/finally — thinking end guaranteed exactly once on any exit path
    // (setup reject, early abort, stream throw, post-loop abort, streamError, empty/parse_error,
    // normal completion all covered).
    try {
      // No chat backend configured — settle before any context/network work so the UI can point
      // the user at the settings panel instead of showing a generic connection failure.
      if (!isChatConfigured(deps.config)) {
        log.warn("not_configured", { event_name: env.event_name, missing: "chat_base_url" });
        return "not_configured";
      }
      // The reply wait starts synchronously at call entry for every real call. The filler bridge
      // runs only when a filler pool is active and the reply is not an instant reaction — a
      // "thinking" bridge before an immediate reaction reads as dissonant — nor a Focus end or a
      // signals turn.
      startWaiting();
      if (
        deps.turnOutput?.hasFiller() &&
        !isInstantReplyTurn(env) &&
        !isFocusTurn(env) &&
        !isSignalsEvent(env)
      ) {
        startThinking();
      }
      // B1
      const { ctx, clientContext, overheard } = await buildContext(env, {
        ...deps.contextProviders,
        onScreenshotError: (error) => log.warn("screenshot.failed", { error: String(error) }),
      });
      // Single "now" snapshot reused for every duration computed into this turn's rendered
      // client_context, so the lines stay consistent with one another.
      const nowMs = Date.now();
      const wording = deps.getContextWording?.();
      const clientContextText = renderClientContext(clientContext, nowMs, wording);
      const turnInput = buildTurnInput(ctx, clientContextText);
      // The overheard lines are heard only once the turn that carried them ended ok.
      const done = (outcome: TurnOutcome): TurnOutcome => {
        if (outcome === "ok") deps.commitOverheard?.(overheard);
        return outcome;
      };

      if (isWebSocket) {
        return done(
          await webSocketCall.send({
            onErrorDetail,
            turn,
            env,
            clientContext,
            turnInput,
            hasAutoScreenshot: Boolean(ctx.screenshot?.data_url),
            renderContext: (cc: ClientContext) =>
              frameClientContext(renderClientContext(cc, nowMs, wording)),
            startSessionToken,
            endThinking,
            externalSignal,
          }),
        );
      }

      const cardText = deps.getCardText?.() ?? null;
      if (clientContext.skill) {
        // Measured without its images, as the WebSocket client measures its frame before they are added.
        const refused = refuseOversizedSkill(
          requestTurnSize(encodeInput(turnInput)),
          log,
          onErrorDetail,
        );
        if (refused) return refused;
      }
      log.debug("backend_call", { event_name: env.event_name, seq_id: env.seq_id });

      // B2: After resolving fetch/apiKey, streamChat. Pass externalSignal as-is (delegate abort).
      let apiKey: string | undefined;
      let fetchImpl: typeof globalThis.fetch | undefined;
      try {
        [apiKey, fetchImpl] = await Promise.all([deps.getApiKey(), deps.getFetch()]);
      } catch (err) {
        log.warn("network_drop", { stage: "setup", error: String(err) });
        return "network_drop";
      }

      if (externalSignal?.aborted) {
        return "superseded_by_user";
      }

      // Clean up in-flight fetch via AbortController. Link external signal (dispatcher's
      // supersede abort) to internal controller so always pass single signal to streamChat.
      const ac = new AbortController();
      if (externalSignal) {
        if (externalSignal.aborted) ac.abort();
        else externalSignal.addEventListener("abort", () => ac.abort(), { once: true });
      }
      const request: ChatRequest = { signal: ac.signal, turnId: String(turn.id) };

      // Apply agent settings: Default sends no effort, so the model's own default applies.
      const agent = deps.getAgentSettings?.();
      if (agent && agent.reasoning_effort !== "default")
        request.reasoning_effort = agent.reasoning_effort;

      const effectiveInstructions = cardText?.system ?? deps.config.chat_instructions;
      const sentTranscript = selectSendSuffix(
        deps.transcript?.entriesAfterLastBoundary() ?? [],
        deps.config.chat_model_context_window,
      );
      request.messages = buildCCMessages({
        ...(effectiveInstructions ? { instructions: effectiveInstructions } : {}),
        framedClientContext: turnInput.framedClientContext,
        transcript: sentTranscript,
        postHistoryInstructions: cardText?.postHistory,
        userText: turnInput.userText,
        ...(turnInput.images.length ? { imageDataUrls: turnInput.images } : {}),
      });

      const attempted: AttemptResult = await streamAttempt.run({
        turn,
        owner,
        externalSignal,
        abort: () => ac.abort(),
        request,
        // Built per attempt: a stream may keep or mutate its options object.
        streamOpts: {
          apiKey,
          fetch: fetchImpl,
          tools: deps.clientTools(),
        },
        endThinking,
      });
      if (attempted.kind === "drop") return attempted.outcome;
      if (attempted.kind === "stream_error") {
        log.warn("network_drop", {
          stage: "stream_error",
          message: attempted.message,
          status: attempted.status,
        });
        // Server answered with an HTTP error — carry its status + message to the UI surface.
        if (attempted.status !== undefined) {
          onErrorDetail?.({ status: attempted.status, message: attempted.message });
        }
        return "network_drop";
      }
      const { envelope, streamedAny, cueStreamed } = attempted;

      const spokeText = replySettler.settle({
        turnId: turn.id,
        envelope,
        streamedAny,
        cueStreamed,
        getEventName: () => env.event_name,
      });

      // Recorded only on a successful turn passing all post-stream guards.
      recordSentTurn(deps, log, {
        eventName: env.event_name,
        userText: turnInput.userText,
        turnId: String(turn.id),
        clientContext,
        startSessionToken,
        assistantText: envelope.speech_text,
        spokeText,
        sendId: sendIdOf(env),
      });

      return done("ok");
    } finally {
      endThinking();
      // A cycle this call opened or a running tool it never closed dies with it, on every exit
      // path (abort·drop·stall) — another owner's slots are left alone.
      deps.turnFeed?.ended(owner);
    }
  }

  return { call };
}
