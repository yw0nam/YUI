/** Chat Completions streaming loop with its tool round trips. */
import type OpenAI from "openai";
import type {
  ChatCompletionCreateParamsStreaming,
  ChatCompletionMessageParam,
} from "openai/resources/chat/completions";

import type { EndpointsConfig } from "../../../contract";
import type { ClientToolRegistry } from "../tools/client-tools";
import type { ChatRequest, ChatStreamEvent } from "./chat-client";
import { type CCMessage, createChunkReducer } from "./chat-completions";
import { ownsCall } from "./client-tool-run";
import { completionToolResults } from "./tool-results/chat-completions";
import { runToolRoundTrips, type WireRoundEvent } from "./tool-round-trips";

/** SDK requires model, but model-less mock/backend omit the field itself — locally relax optional. */
type CCCreateParams = Omit<ChatCompletionCreateParamsStreaming, "model"> & {
  model?: ChatCompletionCreateParamsStreaming["model"];
};

/** A call's extra per-call fields ride back on the assistant message of the follow-up request. */
type CCWire = Record<string, unknown> | undefined;

/** One released tool call on the wire: observed when the backend runs it, run locally when registered. */
function* callEventOf(
  tools: ClientToolRegistry,
  item: { id: string | undefined; name: string; argsJson: string; extras: CCWire },
): Generator<WireRoundEvent<CCWire>> {
  // A call the client did not register runs on the backend — observed, never answered.
  if (!ownsCall(tools, item.name)) {
    yield { type: "tool_status", status: { state: "done", tool_id: item.name } };
    return;
  }
  yield {
    type: "client_call",
    name: item.name,
    argsJson: item.argsJson,
    callId: item.id,
    wire: item.extras,
  };
}

/**
 * Calls Chat Completions API stream — `client.chat.completions.create({ stream: true })`.
 *
 * The caller (backend-caller) pre-assembles request.messages via chat-completions.ts
 * buildCCMessages; the registry (`tools`) supplies the tools declared on every request of the
 * turn. Stream chunks are normalized via chat-completions.createChunkReducer and each tool_call is
 * handled when the reducer releases it, on finish_reason or stream end: an express call plays its
 * cue (before any round trip), any other call shows its status, and a call naming a registered tool
 * is executed locally by the shared round-trip driver (tool-round-trips.ts).
 *
 * Round trip: the assistant tool_calls message (content: the response's spoken text, null when it
 * said none) and one role:"tool" result per call are appended to the in-turn message array and the
 * whole array is sent again. It happens whenever a tool that answers a question ran, and — for
 * cue-only (oneWay) tools, whose result says nothing — only when
 * the model stopped to wait for it: no speech in that response, whatever its finish_reason says.
 * A response that already spoke its cues is a finished turn; answering it would make the model say
 * everything again. Bounded by MAX_TOOL_ROUND_TRIPS; past that the client stops returning results
 * and closes the turn with the text it has.
 *
 * The array is copied on append, so the caller's messages are never mutated and nothing crosses
 * turn boundaries: CC has no previous_response_id and the next turn is rebuilt from the transcript.
 */
export async function* streamChatCompletions(
  client: OpenAI,
  config: EndpointsConfig,
  request: ChatRequest,
  tools: ClientToolRegistry,
): AsyncGenerator<ChatStreamEvent> {
  let messages: CCMessage[] = request.messages ?? [];
  const toolDefs = tools.definitions();
  // One id per turn: a backend that keys a session on user continues the tool loop; the transcript stays the client's.
  const user = crypto.randomUUID();

  yield* runToolRoundTrips<CCWire>(tools, request, () => ({
    async *openRound(ctx) {
      const params: CCCreateParams = {
        ...(config.chat_model ? { model: config.chat_model } : {}),
        // CCMessage (chat-completions.ts) is loose structural type, not discriminated union per role —
        // runtime shape (role/content) matches SDK's ChatCompletionMessageParam.
        messages: messages as unknown as ChatCompletionMessageParam[],
        ...(toolDefs.length
          ? { tools: toolDefs as unknown as ChatCompletionCreateParamsStreaming["tools"] }
          : {}),
        ...(request.reasoning_effort ? { reasoning_effort: request.reasoning_effort } : {}),
        user,
        stream: true,
        stream_options: { include_usage: true },
      };
      // CCCreateParams allows model omission → narrow-cast to SDK's required-model type at call site.
      const stream = await client.chat.completions.create(
        params as ChatCompletionCreateParamsStreaming,
        { signal: ctx.signal },
      );

      // Later rounds open with a blank line, as Responses separates summary parts.
      let roundReasoning = false;
      const reducer = createChunkReducer();

      for await (const chunk of ctx.read(stream)) {
        for (const item of reducer.feed(chunk)) {
          switch (item.kind) {
            case "text":
              yield { type: "speech_delta", text: item.text };
              break;
            case "reasoning":
              if (ctx.index > 0 && !roundReasoning) {
                roundReasoning = true;
                yield { type: "reasoning", delta: "\n\n" };
              }
              yield { type: "reasoning", delta: item.text };
              break;
            case "tool_call":
              yield* callEventOf(tools, item);
              break;
            case "usage":
              yield {
                type: "usage",
                usage: {
                  input_tokens: item.usage.input_tokens ?? 0,
                  output_tokens: item.usage.output_tokens ?? 0,
                  total_tokens: item.usage.total_tokens ?? 0,
                },
              };
              break;
          }
        }
      }
      // An abort ends the round before the buffer is drained: nothing the call answers is sent.
      if (ctx.signal?.aborted) return;
      // When stream ends without finish_reason (abnormal termination) drain incomplete buffer.
      for (const item of reducer.finish()) {
        if (item.kind === "tool_call") yield* callEventOf(tools, item);
      }
      if (ctx.signal?.aborted) return;
      yield { type: "round_end", responseId: "", emitTurnSpeechDone: true };
    },

    appendRoundTrip({ roundText, executed }) {
      const mapped = executed.map((e) => ({
        call: {
          ...e.wire,
          id: e.callId,
          type: "function" as const,
          function: { name: e.name, arguments: e.argsJson },
        },
        result: e.result,
        oneWay: e.oneWay,
      }));
      messages = [
        ...messages,
        {
          role: "assistant",
          content: roundText === "" ? null : roundText,
          tool_calls: mapped.map((m) => m.call),
        },
        ...completionToolResults(mapped),
      ];
    },
  }));
}
