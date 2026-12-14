/**
 * chat-client-responses-tools.test.ts — streamChat's Responses branch with client-declared tools.
 *
 * A registry (StreamChatOptions.tools) is declared on the Responses request in the flat function
 * shape, a function_call naming a registered tool is executed once however many events carry its
 * arguments, and the results go back in a follow-up request that re-sends the original input items
 * (never chaining on the tool-calling response). Mock the `openai` module, not the wire.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { EndpointsConfig } from "../../../contract";
import { type ClientTool, createClientToolRegistry } from "../tools/client-tools";
import { stubYuiRunPorts } from "../tools/run/yui-run-test-ports";
import { createYuiRunTool } from "../tools/run/yui-run-tool";
import type { ChatRequest, ChatStreamEvent } from "./chat-client";
import { streamChatForTest as streamChat } from "./test-helpers";

const createMock = vi.fn();
vi.mock("openai", () => ({
  default: vi.fn(() => ({ responses: { create: createMock } })),
}));

afterEach(() => createMock.mockReset());

async function* streamOf(events: any[]): AsyncGenerator<any> {
  for (const ev of events) yield ev;
}

async function collect(gen: AsyncGenerator<ChatStreamEvent>): Promise<ChatStreamEvent[]> {
  const out: ChatStreamEvent[] = [];
  for await (const ev of gen) out.push(ev);
  return out;
}

const CONFIG: EndpointsConfig = {
  chat_base_url: "http://localhost:8643/v1",
  chat_model: "test-model",
  chat_api: "responses",
  stt_base_url: "http://localhost:5517",
  tts_base_url: "http://localhost:8092",
};

const INPUT = [{ role: "user", content: "hi" }];

/** What INPUT leaves as: a role item typed as a message. */
const SENT = [{ type: "message", role: "user", content: "hi" }];

const req = (over: Partial<ChatRequest> = {}): ChatRequest => ({ input: INPUT, ...over });

// ── event fixtures (Responses stream shapes) ─────────────────────────────────

const ARGS = '{"emotion_id":"happy"}';

const added = (name: string, id: string, index = 0): any => ({
  type: "response.output_item.added",
  output_index: index,
  item: { type: "function_call", id, name, call_id: `call_${id}`, arguments: "" },
});

const argsDone = (name: string, id: string, args = ARGS, index = 0): any => ({
  type: "response.function_call_arguments.done",
  item_id: id,
  output_index: index,
  name,
  arguments: args,
});

const itemDone = (name: string, id: string, args = ARGS, index = 0): any => ({
  type: "response.output_item.done",
  output_index: index,
  item: { type: "function_call", id, name, call_id: `call_${id}`, arguments: args },
});

/** The three events one call arrives on, as a vLLM-style server streams them. */
const call = (name: string, id: string, args = ARGS): any[] => [
  added(name, id),
  argsDone(name, id, args),
  itemDone(name, id, args),
];

const text = (delta: string): any => ({ type: "response.output_text.delta", delta });

const done = (id: string): any => ({
  type: "response.completed",
  response: { id, usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 } },
});

// ── registry fixtures ────────────────────────────────────────────────────────

const toolStub = (name: string, execute = vi.fn(async () => "ok")): ClientTool => ({
  name,
  definition: {
    type: "function",
    function: {
      name,
      description: `stub ${name}`,
      parameters: {
        type: "object",
        properties: { emotion_id: { type: "string" } },
        additionalProperties: false,
      },
    },
  },
  execute,
  waitMs: 2000,
});

const oneWayStub = (name: string): ClientTool => ({ ...toolStub(name), oneWay: true });

const optsFor = (...tools: ClientTool[]) => ({ tools: createClientToolRegistry(tools) });

describe("streamChat — Responses client tool declaration", () => {
  it("declares each registry tool in the flat Responses function shape", async () => {
    createMock.mockResolvedValueOnce(streamOf([done("resp_1")]));

    await collect(streamChat(CONFIG, req(), optsFor(oneWayStub("generate_express"))));

    expect(createMock.mock.calls[0][0].tools).toEqual([
      {
        type: "function",
        name: "generate_express",
        description: "stub generate_express",
        parameters: {
          type: "object",
          properties: { emotion_id: { type: "string" } },
          additionalProperties: false,
        },
        strict: false,
      },
    ]);
  });

  it("carries no tools key with an empty registry", async () => {
    createMock.mockResolvedValue(streamOf([done("resp_1")]));

    await collect(streamChat(CONFIG, req(), optsFor()));

    expect(createMock.mock.calls[0][0]).not.toHaveProperty("tools");
  });
});

describe("streamChat — Responses tool-call round trip", () => {
  it("runs a registered call once across its three events, plays the cue once, and continues into speech", async () => {
    const gen = oneWayStub("generate_express");
    createMock
      .mockResolvedValueOnce(streamOf([...call("generate_express", "fc_1"), done("resp_1")]))
      .mockResolvedValueOnce(streamOf([text("Hello"), done("resp_2")]));

    const events = await collect(streamChat(CONFIG, req({ turnId: "t1" }), optsFor(gen)));

    expect(gen.execute).toHaveBeenCalledOnce();
    expect(gen.execute).toHaveBeenCalledWith({ emotion_id: "happy" }, expect.any(AbortSignal), {
      turnId: "t1",
    });
    expect(events.filter((e) => e.type === "express")).toEqual([
      { type: "express", args: { emotion_id: "happy" } },
    ]);
    expect(events.filter((e) => e.type === "keepalive")).toHaveLength(1);
    expect(events.at(-1)).toEqual({
      type: "completed",
      envelope: { speech_text: "Hello", emotion: { id: "happy" } },
      responseId: "resp_2",
    });
    expect(events.filter((e) => e.type === "usage")).toHaveLength(2);
  });

  it("runs a registered call on its arguments.done frame before pulling the next wire frame", async () => {
    const order: string[] = [];
    const lookup = toolStub(
      "lookup",
      vi.fn(async () => {
        order.push("execute");
        return "42";
      }),
    );

    async function* frames(): AsyncGenerator<any> {
      yield text("Let me check.");
      yield added("lookup", "fc_1");
      yield argsDone("lookup", "fc_1");
      // Pulling this frame before the call ran would skip the tool's result.
      expect(order).toEqual(["execute"]);
      order.push("pulled");
      yield itemDone("lookup", "fc_1");
      yield done("resp_1");
      throw new Error("pulled after response.completed");
    }

    createMock
      .mockResolvedValueOnce(frames())
      .mockResolvedValueOnce(streamOf([text("It is 42."), done("resp_2")]));

    const events = await collect(streamChat(CONFIG, req(), optsFor(lookup)));

    expect(order).toEqual(["execute", "pulled"]);
    expect(events.at(-1)).toMatchObject({ type: "completed", responseId: "resp_2" });
  });

  it("re-sends the original input and the call + output under the turn's original previous_response_id", async () => {
    createMock
      .mockResolvedValueOnce(streamOf([...call("generate_express", "fc_1"), done("resp_tool")]))
      .mockResolvedValueOnce(streamOf([text("Hi"), done("resp_2")]));

    await collect(
      streamChat(
        CONFIG,
        req({ previous_response_id: "resp_0" }),
        optsFor(oneWayStub("generate_express")),
      ),
    );

    const [first, second] = createMock.mock.calls.map(([body]) => body);
    expect(first.previous_response_id).toBe("resp_0");
    expect(second.previous_response_id).toBe("resp_0");
    expect(second.input).toEqual([
      ...SENT,
      { type: "function_call", call_id: "call_fc_1", name: "generate_express", arguments: ARGS },
      { type: "function_call_output", call_id: "call_fc_1", output: "ok" },
    ]);
    expect(second.tools).toEqual(first.tools);
    expect(INPUT).toHaveLength(1);
  });

  it("replays the response's reasoning item as received, immediately before the function_call item, in the follow-up", async () => {
    const lookup = toolStub(
      "lookup",
      vi.fn(async () => "42"),
    );
    const reasoning = { type: "reasoning", id: "rs_1", summary: [] };
    createMock
      .mockResolvedValueOnce(
        streamOf([
          { type: "response.output_item.done", output_index: 0, item: reasoning },
          ...call("lookup", "fc_1"),
          done("resp_1"),
        ]),
      )
      .mockResolvedValueOnce(streamOf([text("It is 42."), done("resp_2")]));

    await collect(streamChat(CONFIG, req({ previous_response_id: "resp_0" }), optsFor(lookup)));

    const second = createMock.mock.calls[1][0];
    expect(second.previous_response_id).toBe("resp_0");
    expect(second.input).toEqual([
      ...SENT,
      reasoning,
      { type: "function_call", call_id: "call_fc_1", name: "lookup", arguments: ARGS },
      { type: "function_call_output", call_id: "call_fc_1", output: "42" },
    ]);
  });

  it("keeps the follow-up's per-response items in output order across two reasoning items and two calls", async () => {
    const lookup = toolStub(
      "lookup",
      vi.fn(async () => "42"),
    );
    const reasoningDone = (item: any, index: number): any => ({
      type: "response.output_item.done",
      output_index: index,
      item,
    });
    const rs1 = { type: "reasoning", id: "rs_1", summary: [] };
    const rs2 = { type: "reasoning", id: "rs_2", summary: [] };
    createMock
      .mockResolvedValueOnce(
        streamOf([
          reasoningDone(rs1, 0),
          ...call("lookup", "fc_1"),
          reasoningDone(rs2, 2),
          ...call("lookup", "fc_2"),
          done("resp_1"),
        ]),
      )
      .mockResolvedValueOnce(streamOf([text("It is 84."), done("resp_2")]));

    await collect(streamChat(CONFIG, req(), optsFor(lookup)));

    expect(createMock.mock.calls[1][0].input).toEqual([
      ...SENT,
      rs1,
      { type: "function_call", call_id: "call_fc_1", name: "lookup", arguments: ARGS },
      rs2,
      { type: "function_call", call_id: "call_fc_2", name: "lookup", arguments: ARGS },
      { type: "function_call_output", call_id: "call_fc_1", output: "42" },
      { type: "function_call_output", call_id: "call_fc_2", output: "42" },
    ]);
  });

  it("normalises a string input into one user message item for the follow-up", async () => {
    createMock
      .mockResolvedValueOnce(streamOf([...call("generate_express", "fc_1"), done("resp_1")]))
      .mockResolvedValueOnce(streamOf([text("Hi"), done("resp_2")]));

    await collect(
      streamChat(CONFIG, req({ input: "hello" }), optsFor(oneWayStub("generate_express"))),
    );

    expect(createMock.mock.calls[1][0].input[0]).toEqual({
      type: "message",
      role: "user",
      content: "hello",
    });
  });

  it("sends every role item typed as a message on the first request and the follow-up", async () => {
    const lookup = toolStub("lookup");
    createMock
      .mockResolvedValueOnce(
        streamOf([text("Let me check."), ...call("lookup", "fc_1"), done("resp_1")]),
      )
      .mockResolvedValueOnce(streamOf([text("It is 42."), done("resp_2")]));

    await collect(streamChat(CONFIG, req(), optsFor(lookup)));

    const roleItems = (n: number) =>
      createMock.mock.calls[n][0].input.filter((item: object) => "role" in item);
    expect(roleItems(0)).toEqual([{ type: "message", role: "user", content: "hi" }]);
    expect(roleItems(1)).toEqual([
      { type: "message", role: "user", content: "hi" },
      { type: "message", role: "assistant", content: "Let me check." },
    ]);
  });

  it("a cue-only call in a response that already spoke is a finished turn — no round trip", async () => {
    const gen = oneWayStub("generate_express");
    createMock.mockResolvedValueOnce(
      streamOf([text("Hi "), ...call("generate_express", "fc_1"), text("there"), done("resp_1")]),
    );

    const events = await collect(streamChat(CONFIG, req(), optsFor(gen)));

    expect(createMock).toHaveBeenCalledOnce();
    expect(events.some((e) => e.type === "express")).toBe(true);
    // The response stays chainable: its call gets an output the next turn sends with the id.
    expect(events.at(-1)).toMatchObject({
      type: "completed",
      responseId: "resp_1",
      toolOutputs: [{ type: "function_call_output", call_id: "call_fc_1", output: "ok" }],
    });
  });

  it("answers a malformed cue with an error output only when the response was silent", async () => {
    const bad = (id: string) => call("generate_express", id, "{not json");
    createMock
      .mockResolvedValueOnce(streamOf([...bad("fc_1"), done("resp_1")]))
      .mockResolvedValueOnce(streamOf([text("Hi"), done("resp_2")]))
      .mockResolvedValueOnce(streamOf([text("Hi "), ...bad("fc_2"), done("resp_3")]));

    const silent = await collect(
      streamChat(CONFIG, req(), optsFor(oneWayStub("generate_express"))),
    );
    const spoke = await collect(streamChat(CONFIG, req(), optsFor(oneWayStub("generate_express"))));

    expect(createMock).toHaveBeenCalledTimes(3);
    expect(createMock.mock.calls[1][0].input.at(-1)).toEqual({
      type: "function_call_output",
      call_id: "call_fc_1",
      output: expect.stringMatching(/^error: arguments JSON parse failed: /),
    });
    expect(silent.some((e) => e.type === "error" || e.type === "express")).toBe(false);
    expect(spoke.at(-1)).toMatchObject({
      type: "completed",
      toolOutputs: [
        {
          type: "function_call_output",
          call_id: "call_fc_2",
          output: expect.stringMatching(/^error: arguments JSON parse failed: /),
        },
      ],
    });
  });

  it("carries no tool outputs when every call was answered or none ran", async () => {
    createMock
      .mockResolvedValueOnce(streamOf([...call("generate_express", "fc_1"), done("resp_1")]))
      .mockResolvedValueOnce(streamOf([text("Hi"), done("resp_2")]))
      .mockResolvedValueOnce(streamOf([text("Plain"), done("resp_3")]));

    const answered = await collect(
      streamChat(CONFIG, req(), optsFor(oneWayStub("generate_express"))),
    );
    const plain = await collect(streamChat(CONFIG, req(), optsFor(oneWayStub("generate_express"))));

    expect(answered.at(-1)).not.toHaveProperty("toolOutputs");
    expect(plain.at(-1)).not.toHaveProperty("toolOutputs");
  });

  it("a tool that answers a question is answered back even when the response spoke first", async () => {
    const lookup = toolStub(
      "lookup",
      vi.fn(async () => "42"),
    );
    createMock
      .mockResolvedValueOnce(
        streamOf([text("Let me see. "), ...call("lookup", "fc_1"), done("resp_1")]),
      )
      .mockResolvedValueOnce(streamOf([text("It is 42."), done("resp_2")]));

    const events = await collect(streamChat(CONFIG, req(), optsFor(lookup)));

    expect(createMock).toHaveBeenCalledTimes(2);
    expect(createMock.mock.calls[1][0].input.at(-1)).toEqual({
      type: "function_call_output",
      call_id: "call_fc_1",
      output: "42",
    });
    expect(events.filter((e) => e.type === "tool_status")).toEqual([
      {
        type: "tool_status",
        status: { state: "running", tool_id: "lookup", call_id: "call_fc_1" },
      },
      { type: "tool_status", status: { state: "done", tool_id: "lookup", call_id: "call_fc_1" } },
    ]);
  });

  it("joins consecutive responses' speech with one space and puts the spoken text before the call items in the follow-up", async () => {
    const lookup = toolStub(
      "lookup",
      vi.fn(async () => "42"),
    );
    createMock
      .mockResolvedValueOnce(
        streamOf([text("Let me check."), ...call("lookup", "fc_1"), done("resp_1")]),
      )
      .mockResolvedValueOnce(streamOf([text("It is 42."), done("resp_2")]));

    const events = await collect(streamChat(CONFIG, req(), optsFor(lookup)));

    const deltas = events
      .filter(
        (e): e is Extract<ChatStreamEvent, { type: "speech_delta" }> => e.type === "speech_delta",
      )
      .map((e) => e.text)
      .join("");
    expect(deltas).toBe("Let me check. It is 42.");
    expect(events.at(-1)).toMatchObject({
      type: "completed",
      envelope: { speech_text: "Let me check. It is 42." },
    });
    expect(createMock.mock.calls[1][0].input).toEqual([
      ...SENT,
      { type: "message", role: "assistant", content: "Let me check." },
      { type: "function_call", call_id: "call_fc_1", name: "lookup", arguments: ARGS },
      { type: "function_call_output", call_id: "call_fc_1", output: "42" },
    ]);
  });

  it("joins speech across a silent cue-only round trip, answering only speaking rounds with an assistant item", async () => {
    const lookup = toolStub(
      "lookup",
      vi.fn(async () => "42"),
    );
    createMock
      .mockResolvedValueOnce(
        streamOf([text("Let me check."), ...call("lookup", "fc_1"), done("resp_1")]),
      )
      .mockResolvedValueOnce(streamOf([...call("generate_express", "fc_2"), done("resp_2")]))
      .mockResolvedValueOnce(streamOf([text("It is 42."), done("resp_3")]));

    const events = await collect(
      streamChat(CONFIG, req(), optsFor(lookup, oneWayStub("generate_express"))),
    );

    const deltas = events
      .filter(
        (e): e is Extract<ChatStreamEvent, { type: "speech_delta" }> => e.type === "speech_delta",
      )
      .map((e) => e.text)
      .join("");
    expect(deltas).toBe("Let me check. It is 42.");
    expect(createMock.mock.calls[2][0].input).toEqual([
      ...SENT,
      { type: "message", role: "assistant", content: "Let me check." },
      { type: "function_call", call_id: "call_fc_1", name: "lookup", arguments: ARGS },
      { type: "function_call_output", call_id: "call_fc_1", output: "42" },
      { type: "function_call", call_id: "call_fc_2", name: "generate_express", arguments: ARGS },
      { type: "function_call_output", call_id: "call_fc_2", output: "ok" },
    ]);
  });

  it("a failing execute is returned to the model as an error result", async () => {
    const broken = toolStub(
      "lookup",
      vi.fn(async () => Promise.reject(new Error("boom"))),
    );
    createMock
      .mockResolvedValueOnce(streamOf([...call("lookup", "fc_1"), done("resp_1")]))
      .mockResolvedValueOnce(streamOf([text("Sorry."), done("resp_2")]));

    await collect(streamChat(CONFIG, req(), optsFor(broken)));

    expect(createMock.mock.calls[1][0].input.at(-1)).toMatchObject({ output: "error: boom" });
  });

  it("an unregistered non-express call stays a chip and is never answered", async () => {
    createMock.mockResolvedValueOnce(streamOf([...call("web_search", "fc_1"), done("resp_1")]));

    const events = await collect(
      streamChat(CONFIG, req(), optsFor(oneWayStub("generate_express"))),
    );

    expect(createMock).toHaveBeenCalledOnce();
    expect(events.filter((e) => e.type === "tool_status")).toEqual([
      {
        type: "tool_status",
        status: { state: "running", tool_id: "web_search", call_id: "fc_1" },
      },
      {
        type: "tool_status",
        status: { state: "done", tool_id: "web_search", call_id: "fc_1" },
      },
    ]);
  });

  it("carries the same call id on a backend-run call's running and done", async () => {
    createMock.mockResolvedValueOnce(streamOf([...call("web_search", "fc_1"), done("resp_1")]));

    const events = await collect(streamChat(CONFIG, req()));

    const statuses = events.flatMap((e) => (e.type === "tool_status" ? [e.status] : []));
    expect(statuses).toEqual([
      { state: "running", tool_id: "web_search", call_id: "fc_1" },
      { state: "done", tool_id: "web_search", call_id: "fc_1" },
    ]);
  });

  it("names the call the same way at both edges when only done carries a call_id", async () => {
    createMock.mockResolvedValueOnce(
      streamOf([
        {
          type: "response.output_item.added",
          output_index: 0,
          item: { type: "function_call", id: "fc_1", name: "web_search", arguments: "" },
        },
        {
          type: "response.output_item.done",
          output_index: 0,
          item: {
            type: "function_call",
            id: "fc_1",
            name: "web_search",
            call_id: "call_fc_1",
            arguments: ARGS,
          },
        },
        done("resp_1"),
      ]),
    );

    const events = await collect(streamChat(CONFIG, req()));

    const statuses = events.flatMap((e) => (e.type === "tool_status" ? [e.status] : []));
    expect(statuses).toEqual([
      { state: "running", tool_id: "web_search", call_id: "fc_1" },
      { state: "done", tool_id: "web_search", call_id: "fc_1" },
    ]);
  });

  it("stops returning results after eight round trips", async () => {
    const gen = oneWayStub("generate_express");
    createMock.mockImplementation(async () =>
      streamOf([...call("generate_express", `fc_${createMock.mock.calls.length}`), done("resp_n")]),
    );

    const events = await collect(streamChat(CONFIG, req(), optsFor(gen)));

    expect(createMock).toHaveBeenCalledTimes(9);
    expect(events.at(-1)).toMatchObject({
      type: "completed",
      toolOutputs: [{ type: "function_call_output", call_id: "call_fc_9", output: "ok" }],
    });
  });

  it("does not answer a response that failed", async () => {
    createMock.mockResolvedValueOnce(
      streamOf([
        ...call("generate_express", "fc_1"),
        { type: "response.failed", response: { error: { message: "bad" } } },
      ]),
    );

    const events = await collect(
      streamChat(CONFIG, req(), optsFor(oneWayStub("generate_express"))),
    );

    expect(createMock).toHaveBeenCalledOnce();
    expect(events.at(-1)).toEqual({ type: "error", message: "bad" });
  });

  it("delivers the turn when the connection drops right after response.completed", async () => {
    async function* dropAfterCompleted(): AsyncGenerator<any> {
      yield text("Hi");
      yield done("resp_1");
      throw new Error("socket closed");
    }
    createMock.mockResolvedValueOnce(dropAfterCompleted());

    const events = await collect(
      streamChat(CONFIG, req(), optsFor(oneWayStub("generate_express"))),
    );

    expect(events.at(-1)).toMatchObject({ type: "completed", responseId: "resp_1" });
  });

  it("an error event does not suppress a later response.completed", async () => {
    createMock.mockResolvedValueOnce(
      streamOf([
        ...call("generate_express", "fc_1"),
        { type: "error", message: "hiccup" },
        done("resp_1"),
      ]),
    );

    const events = await collect(
      streamChat(CONFIG, req(), optsFor(oneWayStub("generate_express"))),
    );

    expect(createMock).toHaveBeenCalledOnce();
    expect(events.map((e) => e.type)).toContain("error");
    expect(events.at(-1)).toMatchObject({ type: "completed", responseId: "resp_1" });
  });

  it("runs a registered tool whose output_item.done carries empty arguments and no arguments.done precedes it", async () => {
    const ping = toolStub(
      "ping",
      vi.fn(async () => "pong"),
    );
    createMock
      .mockResolvedValueOnce(
        streamOf([added("ping", "fc_1"), itemDone("ping", "fc_1", ""), done("resp_1")]),
      )
      .mockResolvedValueOnce(streamOf([text("ok"), done("resp_2")]));

    await collect(streamChat(CONFIG, req(), optsFor(ping)));

    expect(ping.execute).toHaveBeenCalledOnce();
    expect(ping.execute).toHaveBeenCalledWith({}, expect.any(AbortSignal), {
      turnId: undefined,
      status: expect.any(Function),
    });
  });

  it("executes id-less calls at the same output_index in consecutive responses separately", async () => {
    const lookup = toolStub(
      "lookup",
      vi.fn(async () => "42"),
    );
    const idless = (): any[] => [
      {
        type: "response.output_item.done",
        output_index: 0,
        item: { type: "function_call", name: "lookup", arguments: "{}" },
      },
    ];
    createMock
      .mockResolvedValueOnce(streamOf([...idless(), done("resp_1")]))
      .mockResolvedValueOnce(streamOf([...idless(), done("resp_2")]))
      .mockResolvedValueOnce(streamOf([text("done"), done("resp_3")]));

    await collect(streamChat(CONFIG, req(), optsFor(lookup)));

    expect(lookup.execute).toHaveBeenCalledTimes(2);
  });

  it("sends no further request when the turn is aborted between round trips", async () => {
    const ac = new AbortController();
    createMock.mockResolvedValueOnce(
      streamOf([...call("generate_express", "fc_1"), done("resp_1")]),
    );

    const events: ChatStreamEvent[] = [];
    for await (const ev of streamChat(
      CONFIG,
      req({ signal: ac.signal }),
      optsFor(oneWayStub("generate_express")),
    )) {
      events.push(ev);
      if (ev.type === "usage") ac.abort();
    }

    expect(createMock).toHaveBeenCalledOnce();
    expect(events.some((e) => e.type === "keepalive")).toBe(false);
  });
});

it("image results encode SDK function_call_output input_text and input_image parts", async () => {
  const image = "data:image/jpeg;base64,YQ==";
  const screen = {
    ...toolStub("look"),
    failed: () => false,
    execute: vi.fn(async () => ({ text: "screenshot of display 0", images: [image] })),
  };
  createMock
    .mockResolvedValueOnce(
      streamOf([...call("look", "fc_screen", '{"at":"screen"}'), done("resp_1")]),
    )
    .mockResolvedValueOnce(streamOf([text("Seen."), done("resp_2")]));
  await collect(streamChat(CONFIG, req(), optsFor(screen)));
  const expected: import("openai/resources/responses/responses").ResponseInputItem.FunctionCallOutput =
    {
      type: "function_call_output",
      call_id: "call_fc_screen",
      output: [
        { type: "input_text", text: "screenshot of display 0" },
        { type: "input_image", image_url: image, detail: "auto" },
      ],
    };
  expect(createMock.mock.calls[1]?.[0].input.at(-1)).toEqual(expected);
});

describe("streamChat — Responses yui_run", () => {
  it("sends the script's JSON result back as the call's output", async () => {
    createMock
      .mockResolvedValueOnce(
        streamOf([...call("yui_run", "fc_1", '{"code":"return 1+1"}'), done("resp_1")]),
      )
      .mockResolvedValueOnce(streamOf([text("Two."), done("resp_2")]));

    await collect(streamChat(CONFIG, req(), optsFor(createYuiRunTool(stubYuiRunPorts()))));

    expect(createMock.mock.calls[1][0].input.at(-1)).toEqual({
      type: "function_call_output",
      call_id: "call_fc_1",
      output: '{"status":"completed","result":2,"logs":[]}',
    });
  });
});
