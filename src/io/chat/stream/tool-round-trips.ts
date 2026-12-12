/**
 * tool-round-trips.ts — the one driver both request transports run their tool round trips on.
 *
 * A transport maps its own wire onto WireRoundEvents (openRound) and encodes the executed calls back
 * onto the next request (appendRoundTrip). What a call does, when speech from consecutive responses
 * is joined, and when the turn continues or completes is decided here, once.
 */

import type { ClientToolRegistry, ClientToolResult } from "../tools/client-tools";
import type { ChatRequest, ChatStreamEvent, ToolOutputItem } from "./chat-client";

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

// biome-ignore lint/correctness/useYield: stub whose body the implementation replaces
export async function* runToolRoundTrips<W>(
  _tools: ClientToolRegistry,
  _request: Pick<ChatRequest, "signal" | "turnId">,
  _makeAdapter: () => StreamWireAdapter<W>,
): AsyncGenerator<ChatStreamEvent, void, unknown> {
  return;
}
