/**
 * tool-round-trips.ts — the one driver both request transports run their tool round trips on.
 *
 * A transport maps its own wire onto WireRoundEvents (openRound) and encodes the executed calls back
 * onto the next request (appendRoundTrip). What a call does, when speech from consecutive responses
 * is joined, and when the turn continues or completes is decided here, once.
 */

import type { ControlEnvelope, ExpressArgs } from "../../../contract";
import type { ClientToolRegistry, ClientToolResult } from "../tools/client-tools";
import type { ChatRequest, ChatStreamEvent, ToolOutputItem } from "./chat-client";
import { runClientCall, shouldAnswer } from "./client-tool-run";
import {
  boundarySeparator,
  errorEventOf,
  MAX_TOOL_ROUND_TRIPS,
  normalizeExpressIntoEnvelope,
} from "./stream-helpers";

export interface ExecutedCall<W> {
  readonly callId: string;
  readonly name: string;
  readonly argsJson: string;
  readonly wire: W;
  readonly result: ClientToolResult;
  readonly oneWay: boolean;
}

export type WireRoundEvent<W> =
  | Extract<
      ChatStreamEvent,
      { type: "speech_delta" | "speech_done" | "reasoning" | "tool_status" | "usage" | "keepalive" }
    >
  | {
      type: "client_call";
      name: string;
      argsJson: string;
      callId?: string;
      dedupeKey?: string;
      wire: W;
    }
  | { type: "in_band_error"; message: string }
  | { type: "round_end"; responseId: string; emitTurnSpeechDone?: true };

export interface RoundContext {
  readonly index: number;
  readonly signal?: AbortSignal;
  read<T>(frames: AsyncIterable<T>): AsyncIterable<T>;
}

export interface StreamWireAdapter<W> {
  openRound(context: RoundContext): AsyncGenerator<WireRoundEvent<W>, void, unknown>;
  appendRoundTrip(round: {
    readonly roundText: string;
    readonly executed: readonly ExecutedCall<W>[];
  }): void;
  unansweredOutputs?(executed: readonly ExecutedCall<W>[]): ToolOutputItem[] | undefined;
}

/**
 * Runs a turn: reads each round through the adapter, executes every client call as its event
 * arrives, and answers the model while it keeps asking (bounded by MAX_TOOL_ROUND_TRIPS). Speech
 * from consecutive rounds is joined at the boundary, and an aborted request ends silently.
 */
export async function* runToolRoundTrips<W>(
  tools: ClientToolRegistry,
  request: Pick<ChatRequest, "signal" | "turnId">,
  makeAdapter: () => StreamWireAdapter<W>,
): AsyncGenerator<ChatStreamEvent, void, unknown> {
  if (request.signal?.aborted) return;

  let speech_text = "";
  let express: ExpressArgs | undefined;
  // Monotonic across the turn: a synthesized call id must stay unique in the whole turn.
  let seq = 0;

  const read = async function* <T>(frames: AsyncIterable<T>): AsyncIterable<T> {
    for await (const frame of frames) {
      if (request.signal?.aborted) return;
      yield frame;
    }
  };

  const adapter = makeAdapter();

  for (let trips = 0; ; ) {
    let roundText = "";
    const executed: ExecutedCall<W>[] = [];
    const handled = new Set<string>();
    let failed = false;
    let continueRoundTrip = false;

    const ctx: RoundContext = { index: trips, signal: request.signal, read };

    try {
      for await (const event of adapter.openRound(ctx)) {
        if (request.signal?.aborted) return;

        switch (event.type) {
          case "speech_delta": {
            if (event.text !== "" && roundText === "") {
              const sep = boundarySeparator(speech_text, event.text);
              if (sep !== "") {
                speech_text += sep;
                yield { type: "speech_delta", text: sep };
              }
            }
            speech_text += event.text;
            roundText += event.text;
            yield event;
            break;
          }

          case "speech_done":
          case "reasoning":
          case "tool_status":
          case "usage":
          case "keepalive": {
            yield event;
            break;
          }

          case "client_call": {
            if (event.dedupeKey !== undefined && handled.has(event.dedupeKey)) break;
            const callId = event.callId ?? `call_${seq++}`;
            const outcome = yield* runClientCall(
              tools,
              event.name,
              event.argsJson,
              request.signal,
              callId,
              request.turnId,
            );
            if (!outcome) break;
            // Marked handled even when the arguments did not parse: a later event does not retry.
            if (event.dedupeKey !== undefined) handled.add(event.dedupeKey);
            if (outcome.cue) express = outcome.cue;
            if (outcome.run) {
              executed.push({
                callId,
                name: event.name,
                argsJson: event.argsJson,
                wire: event.wire,
                result: outcome.run.result,
                oneWay: outcome.run.oneWay,
              });
            }
            break;
          }

          case "in_band_error": {
            // A response that errored is never answered.
            failed = true;
            yield { type: "error", message: event.message };
            break;
          }

          case "round_end": {
            if (
              !request.signal?.aborted &&
              !failed &&
              shouldAnswer(executed, roundText === "") &&
              trips < MAX_TOOL_ROUND_TRIPS
            ) {
              continueRoundTrip = true;
              break;
            }
            if (event.emitTurnSpeechDone) yield { type: "speech_done", text: speech_text };
            const envelope: ControlEnvelope = { speech_text };
            normalizeExpressIntoEnvelope(envelope, express);
            // Calls nobody answered leave the response unchainable until their outputs go with its id.
            const toolOutputs = adapter.unansweredOutputs?.(executed);
            yield {
              type: "completed",
              envelope,
              responseId: event.responseId,
              ...(toolOutputs && toolOutputs.length > 0 ? { toolOutputs } : {}),
            };
            return;
          }
        }

        // Leaving the round after its last event closes the adapter's stream without a further pull.
        if (continueRoundTrip) break;
      }
    } catch (err) {
      if (!request.signal?.aborted) yield errorEventOf(err);
      return;
    }

    // An aborted turn sends no further request.
    if (!continueRoundTrip || request.signal?.aborted) return;
    trips++;
    // Starting a fresh request: the caller's idle watchdog measures the wait from here.
    yield { type: "keepalive" };
    if (request.signal?.aborted) return;
    adapter.appendRoundTrip({ roundText, executed });
  }
}
