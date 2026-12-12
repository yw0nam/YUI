/**
 * tool-round-trips.test.ts — the request transports' shared tool-round-trip driver.
 *
 * A transport hands the driver its own wire as WireRoundEvents; the driver runs each client call as
 * its event arrives, joins speech across responses, and decides when the turn continues or completes.
 */

import { describe, expect, it, vi } from "vitest";
import { type ClientTool, createClientToolRegistry } from "../tools/client-tools";
import type { ChatStreamEvent } from "./chat-client";
import { runToolRoundTrips, type WireRoundEvent } from "./tool-round-trips";

function tool(over: Partial<ClientTool> = {}): ClientTool {
  return {
    name: "lookup",
    definition: {
      type: "function",
      function: {
        name: "lookup",
        description: "dummy",
        parameters: { type: "object", properties: {}, additionalProperties: false },
      },
    },
    execute: async () => "42",
    waitMs: 2000,
    ...over,
  };
}

const registry = (...tools: ClientTool[]) => createClientToolRegistry(tools);

const call = (
  wire: number,
  extra: { callId?: string; dedupeKey?: string } = {},
): WireRoundEvent<number> => ({
  type: "client_call",
  name: "lookup",
  argsJson: "{}",
  wire,
  ...extra,
});

const roundEnd = (responseId: string): WireRoundEvent<number> => ({
  type: "round_end",
  responseId,
});

async function collect(gen: AsyncGenerator<ChatStreamEvent>): Promise<ChatStreamEvent[]> {
  const events: ChatStreamEvent[] = [];
  for await (const event of gen) events.push(event);
  return events;
}

describe("runToolRoundTrips — a client call runs as its event arrives", () => {
  it("executes the call before pulling the adapter's next event", async () => {
    const order: string[] = [];
    const lookup = tool({
      oneWay: true,
      execute: async () => {
        order.push("execute");
        return "42";
      },
    });

    const events = await collect(
      runToolRoundTrips<number>(registry(lookup), {}, () => ({
        async *openRound() {
          order.push("added");
          yield call(0, { callId: "c1" });
          order.push("next");
          yield { type: "speech_delta", text: "ok" } as const;
          yield roundEnd("resp_1");
        },
        appendRoundTrip() {},
      })),
    );

    expect(order).toEqual(["added", "execute", "next"]);
    expect(events.map((e) => e.type)).toEqual([
      "tool_status",
      "tool_status",
      "speech_delta",
      "completed",
    ]);
  });
});

describe("runToolRoundTrips — speech across rounds", () => {
  it("inserts one boundary space between rounds and keeps it out of the round text", async () => {
    const roundTexts: string[] = [];
    let round = 0;

    const events = await collect(
      runToolRoundTrips<number>(registry(tool()), {}, () => ({
        async *openRound() {
          const index = round++;
          if (index < 2) {
            yield {
              type: "speech_delta",
              text: index === 0 ? "Let me check." : "It is 42.",
            } as const;
            yield call(index, { callId: `c${index}` });
          }
          yield roundEnd(`resp_${index + 1}`);
        },
        appendRoundTrip({ roundText }) {
          roundTexts.push(roundText);
        },
      })),
    );

    expect(events.flatMap((e) => (e.type === "speech_delta" ? [e.text] : []))).toEqual([
      "Let me check.",
      " ",
      "It is 42.",
    ]);
    expect(roundTexts).toEqual(["Let me check.", "It is 42."]);
    expect(events.at(-1)).toEqual({
      type: "completed",
      envelope: { speech_text: "Let me check. It is 42." },
      responseId: "resp_3",
    });
  });
});

describe("runToolRoundTrips — call identity", () => {
  it("runs a call once per dedupe key and numbers id-less calls across the whole turn", async () => {
    const execute = vi.fn(async () => "42");
    const executedIds: string[][] = [];
    let round = 0;

    await collect(
      runToolRoundTrips<number>(registry(tool({ execute })), {}, () => ({
        async *openRound() {
          if (round === 0) {
            yield call(0, { dedupeKey: "fc_1" });
            yield call(1, { dedupeKey: "fc_1" });
            yield call(2);
          } else if (round === 1) {
            yield call(3);
          }
          round++;
          yield roundEnd("resp_n");
        },
        appendRoundTrip({ executed }) {
          executedIds.push(executed.map((e) => e.callId));
        },
      })),
    );

    expect(execute).toHaveBeenCalledTimes(3);
    expect(executedIds).toEqual([["call_0", "call_1"], ["call_2"]]);
  });
});

describe("runToolRoundTrips — in-band errors", () => {
  it("does not continue after an in-band error but still closes on the round end", async () => {
    let rounds = 0;

    const events = await collect(
      runToolRoundTrips<number>(registry(tool()), {}, () => ({
        async *openRound() {
          rounds++;
          yield call(0);
          yield { type: "in_band_error", message: "boom" } as const;
          yield roundEnd("resp_1");
        },
        appendRoundTrip() {},
      })),
    );

    expect(rounds).toBe(1);
    expect(events.map((e) => e.type)).toEqual(["tool_status", "tool_status", "error", "completed"]);
    expect(events.at(-1)).toEqual({
      type: "completed",
      envelope: { speech_text: "" },
      responseId: "resp_1",
    });
  });
});

describe("runToolRoundTrips — the round-trip cap", () => {
  it("stops after eight round trips and carries the last round's unanswered calls", async () => {
    let rounds = 0;

    const events = await collect(
      runToolRoundTrips<number>(registry(tool()), {}, () => ({
        async *openRound() {
          const n = rounds++;
          yield call(n, { callId: `c${n}` });
          yield roundEnd(`resp_${n}`);
        },
        appendRoundTrip() {},
        unansweredOutputs: (executed) =>
          executed.map((e) => ({
            type: "function_call_output",
            call_id: e.callId,
            output: "42",
          })),
      })),
    );

    expect(rounds).toBe(9);
    expect(events.filter((e) => e.type === "keepalive")).toHaveLength(8);
    expect(events.at(-1)).toEqual({
      type: "completed",
      envelope: { speech_text: "" },
      responseId: "resp_8",
      toolOutputs: [{ type: "function_call_output", call_id: "c8", output: "42" }],
    });
  });
});

describe("runToolRoundTrips — the request's signal", () => {
  it("stops mid-round without a completed event or a transition keepalive", async () => {
    const request = new AbortController();
    const execute = vi.fn(async () => {
      request.abort();
      return "42";
    });

    const events = await collect(
      runToolRoundTrips<number>(registry(tool({ execute })), { signal: request.signal }, () => ({
        async *openRound() {
          yield call(0, { callId: "c1" });
          yield roundEnd("resp_1");
        },
        appendRoundTrip() {},
      })),
    );

    expect(execute).toHaveBeenCalledOnce();
    expect(events.map((e) => e.type)).toEqual(["tool_status", "tool_status"]);
    expect(events.some((e) => e.type === "completed" || e.type === "keepalive")).toBe(false);
  });
});
