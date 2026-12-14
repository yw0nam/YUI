/**
 * Responses API stream — `client.responses.create({ stream: true })` mapped onto ChatStreamEvent.
 *
 * Client-declared tools: the registry (`tools`) is declared on every request of the turn in the
 *   flat Responses function shape. A function_call naming a registered tool is executed once, when
 *   its complete arguments are first known (added / arguments.done / output_item.done, whichever
 *   comes first); a call naming an unregistered tool runs on the backend — observed, never answered.
 *   The round trip is decided by the shared driver (tool-round-trips.ts): a tool that answers a
 *   question always is answered, a cue-only (oneWay) tool only when the response said nothing.
 *   Bounded by MAX_TOOL_ROUND_TRIPS. The follow-up request keeps the turn's original
 *   previous_response_id and re-sends the input items, the response's spoken text as an assistant
 *   message, the response's reasoning output items ahead of its calls, and each call with its
 *   output, so it never depends on the server having kept the tool-calling response.
 *
 * Express cues match the exact generate_express tool name.
 *
 * express args shape: the spec streams args via response.function_call_arguments.done,
 *   but some backends instead ship the complete `arguments` JSON inside the
 *   function_call item of response.output_item.added/done. Both paths are parsed;
 *   whichever arrives first for a given call wins. A backend may emit one generate_express
 *   per expressive beat — every distinct call emits its own express event, deduped
 *   per call (by function-call item id, falling back to output_index).
 *
 * Event → ChatStreamEvent mapping:
 *  - response.output_text.delta → speech_delta (accumulated into speech_text).
 *  - response.output_text.done  → speech_done.
 *  - response.reasoning_summary_text.delta / response.reasoning_text.delta → reasoning
 *    (the chip's text as it streams; never spoken, never stored).
 *  - response.reasoning_summary_part.added → the "\n\n" break between summary parts
 *    (the first part adds nothing).
 *  - response.output_item.added (function_call):
 *      · isExpressTool(name) or registered → if item.arguments present and call not yet handled,
 *        JSON.parse → express cue (express) and execute (registered).
 *      · else → tool_status running.
 *  - response.function_call_arguments.done:
 *      · isExpressTool(name) or registered → if call not yet handled, JSON.parse(arguments) as
 *        above (FLAT: emotion_id?/motion_id?/voice?). parse failure → error event
 *        (does NOT throw / abort the loop, does NOT mark the call handled).
 *      · native tool → no event here (completion handled at output_item.done).
 *  - response.output_item.done (function_call):
 *      · isExpressTool(name) or registered → if call not yet handled and item.arguments present,
 *        parse and act as above (covers backends with no function_call_arguments.* events).
 *      · else → tool_status done.
 *  - response.output_item.done (reasoning): kept as delivered for the round trip replay, ahead of
 *    the calls.
 *  - response.completed → usage, then round_end: either the follow-up request goes out or the
 *    completed event carries the assembled ControlEnvelope. Calls that got no round trip ride on it
 *    as toolOutputs. Normalization happens in the driver: emotion_id→emotion{id},
 *    motion_id→motion{id}, voice→voice. Silence is an empty speech_text; no client-side speak gate.
 *    An in-band error only blocks the round trip.
 *  - error → in_band_error.
 *  - response.failed / response.incomplete → in_band_error (terminal, not liveness).
 *  - any other event → keepalive (wire liveness only; resets the caller's idle watchdog).
 *
 * ⚠ function_call items are ABSENT from response.completed's final output[] →
 *   generate_express/tool state must be captured mid-stream and remembered until completed.
 *
 * Event shapes: openai@6.42 d.ts.
 */

import type OpenAI from "openai";
import type {
  FunctionTool,
  ResponseCreateParamsStreaming,
  ResponseInputItem,
} from "openai/resources/responses/responses";

import type { EndpointsConfig } from "../../../contract";
import type { ClientToolRegistry } from "../tools/client-tools";
import type { ChatRequest, ChatStreamEvent } from "./chat-client";
import { ownsCall } from "./client-tool-run";
import { responseToolOutput } from "./tool-results/responses";
import { runToolRoundTrips } from "./tool-round-trips";

/**
 * Per-call dedup key — one function call shares the same function-call item id across
 * added/done/arguments.done. Falls back to output_index if id is absent.
 */
function callKey(id: unknown, outputIndex: unknown): string {
  return typeof id === "string" && id.length > 0 ? id : String(outputIndex);
}

/** The registry's definitions in the flat Responses function shape. */
function toResponsesTools(tools: ClientToolRegistry): FunctionTool[] {
  return tools.definitions().map(({ function: fn }) => ({
    type: "function",
    name: fn.name,
    description: fn.description,
    parameters: fn.parameters,
    strict: false,
  }));
}

/** The turn's input as items: a string is one user message, and a role item without a type becomes `type: "message"`. */
function inputItems(input: unknown): ResponseInputItem[] {
  const items =
    typeof input === "string" ? [{ role: "user", content: input }] : (input as ResponseInputItem[]);
  return items.map((item) =>
    "role" in item && !("type" in item) ? { type: "message", ...item } : item,
  ) as ResponseInputItem[];
}

/** Encodes executed calls as Responses `function_call_output` items. */
function outputsOf(
  executed: ReadonlyArray<{
    readonly callId: string;
    readonly result: Parameters<typeof responseToolOutput>[0];
  }>,
) {
  return executed.map((e) => ({
    type: "function_call_output" as const,
    call_id: e.callId,
    output: responseToolOutput(e.result),
  }));
}

/**
 * Calls Responses API stream. Official `openai` SDK adapter.
 *
 * SDK owns transport/abort so we don't handle fetch/SSE directly. Pass request.signal to create()
 * to delegate in-flight abort to SDK, and guard once before loop entry.
 */
export async function* streamResponses(
  client: OpenAI,
  config: EndpointsConfig,
  request: ChatRequest,
  tools: ClientToolRegistry,
): AsyncGenerator<ChatStreamEvent> {
  // A response carries at most one reasoning summary at a time; a later part is a new paragraph.
  let sawSummaryPart = false;
  // instructions: request override (if non-empty takes priority) → falls back to config.chat_instructions.
  const effectiveInstructions = request.instructions?.trim()
    ? request.instructions
    : config.chat_instructions;
  const toolDefs = toResponsesTools(tools);
  // inputItems narrows the caller-encoded input to the SDK's items.
  let input = inputItems(request.input);
  // The round being read replays its reasoning items and executed calls in output order; appendRoundTrip
  // reads this through the closure, so it always names the latest round.
  let reasoningItems: Array<{ ordinal: number; item: ResponseInputItem }> = [];

  yield* runToolRoundTrips<number>(tools, request, () => ({
    async *openRound(ctx) {
      // Same call (id, or output_index if absent) appears multiple times across added/done/arguments.done
      // but is handled once. Different calls each act (per-beat cue).
      const callIds = new Map<string, string>();
      reasoningItems = [];
      let ordinal = 0;

      const params: ResponseCreateParamsStreaming = {
        // model: config-driven (EndpointsConfig.chat_model). The Responses API requires model —
        // omit if unset (for test mocks and model-less backends). Prod endpoints.json must set.
        ...(config.chat_model ? { model: config.chat_model } : {}),
        // instructions: request override takes priority, fallback to config nudge. Omit if both absent.
        ...(effectiveInstructions ? { instructions: effectiveInstructions } : {}),
        // reasoning.effort: only pass if present in request (none/minimal/low/medium all explicit).
        ...(request.reasoning_effort ? { reasoning: { effort: request.reasoning_effort } } : {}),
        ...(toolDefs.length ? { tools: toolDefs } : {}),
        input,
        previous_response_id: request.previous_response_id,
        stream: true,
      };
      const stream = await client.responses.create(params, { signal: ctx.signal });

      for await (const event of ctx.read(stream)) {
        switch (event.type) {
          case "response.output_text.delta": {
            yield { type: "speech_delta", text: event.delta };
            break;
          }

          case "response.output_text.done": {
            yield { type: "speech_done", text: event.text };
            break;
          }

          case "response.output_item.added": {
            const item = event.item;
            if (item?.type === "function_call") {
              const key = callKey(item.id, event.output_index);
              if (item.call_id) callIds.set(key, item.call_id);
              if (!ownsCall(tools, item.name)) {
                yield {
                  type: "tool_status",
                  status: { state: "running", tool_id: item.name, call_id: key },
                };
              } else if (item.arguments) {
                // Live backend embeds complete arguments directly in added/done item.
                yield {
                  type: "client_call",
                  name: item.name,
                  argsJson: item.arguments,
                  callId: callIds.get(key),
                  dedupeKey: key,
                  wire: ordinal++,
                };
              }
            }
            break;
          }

          case "response.function_call_arguments.done": {
            // native tool: completion handled at output_item.done.
            if (ownsCall(tools, event.name)) {
              const key = callKey(event.item_id, event.output_index);
              yield {
                type: "client_call",
                name: event.name,
                argsJson: event.arguments,
                callId: callIds.get(key),
                dedupeKey: key,
                wire: ordinal++,
              };
            }
            break;
          }

          case "response.output_item.done": {
            const item = event.item;
            if (item?.type === "function_call") {
              const key = callKey(item.id, event.output_index);
              if (item.call_id) callIds.set(key, item.call_id);
              if (!ownsCall(tools, item.name)) {
                yield {
                  type: "tool_status",
                  status: { state: "done", tool_id: item.name, call_id: key },
                };
              } else {
                // Backends without function_call_arguments.* events have args only in done item.
                yield {
                  type: "client_call",
                  name: item.name,
                  argsJson: item.arguments ?? "",
                  callId: callIds.get(key),
                  dedupeKey: key,
                  wire: ordinal++,
                };
              }
            } else if (item?.type === "reasoning") {
              // Reasoning models reject a function_call replayed without the reasoning item that
              // preceded it.
              reasoningItems.push({ ordinal: ordinal++, item });
            }
            break;
          }

          case "response.completed": {
            // Token usage flows as its own event only (not in ControlEnvelope). Omit emit if usage block
            // completely absent; zero-fill any missing fields.
            const rawUsage = event.response?.usage;
            if (rawUsage) {
              yield {
                type: "usage",
                usage: {
                  input_tokens: rawUsage.input_tokens ?? 0,
                  output_tokens: rawUsage.output_tokens ?? 0,
                  total_tokens: rawUsage.total_tokens ?? 0,
                },
              };
            }
            yield { type: "round_end", responseId: event.response?.id ?? "" };
            return;
          }

          case "error": {
            yield { type: "in_band_error", message: event.message };
            break;
          }

          case "response.failed":
          case "response.incomplete": {
            // Terminal without completed — an error, not liveness: a dead turn must not
            // reset the caller's idle deadline.
            yield { type: "in_band_error", message: event.response?.error?.message ?? event.type };
            break;
          }

          case "response.reasoning_summary_text.delta":
          case "response.reasoning_text.delta": {
            if (event.delta) yield { type: "reasoning", delta: event.delta };
            break;
          }

          case "response.reasoning_summary_part.added": {
            if (sawSummaryPart) yield { type: "reasoning", delta: "\n\n" };
            sawSummaryPart = true;
            break;
          }

          default:
            // Unhandled events (backend heartbeats during long work such as
            // context compaction) carry no payload we consume but prove the wire is alive.
            yield { type: "keepalive" };
            break;
        }
      }
    },

    appendRoundTrip({ roundText, executed }) {
      // Reasoning items and calls replay in the output order they arrived in this round.
      const replay = [
        ...reasoningItems,
        ...executed.map((e) => ({
          ordinal: e.wire,
          item: {
            type: "function_call" as const,
            call_id: e.callId,
            name: e.name,
            arguments: e.argsJson,
          } as ResponseInputItem,
        })),
      ]
        .sort((a, b) => a.ordinal - b.ordinal)
        .map((entry) => entry.item);
      input = [
        ...input,
        ...(roundText
          ? [{ type: "message" as const, role: "assistant" as const, content: roundText }]
          : []),
        ...replay,
        ...outputsOf(executed),
      ];
    },

    unansweredOutputs(executed) {
      // Calls nobody answered leave the response unchainable until their outputs go with its id.
      return executed.length > 0 ? outputsOf(executed) : undefined;
    },
  }));
}
