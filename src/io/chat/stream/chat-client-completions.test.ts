/**
 * chat-client-completions.test.ts — streamChat's Chat Completions branch.
 *
 * Verifies that when config.chat_api === "chat_completions", streamChat calls
 *   client.chat.completions.create({ stream: true, stream_options: { include_usage: true } })
 * and maps the `chat.completion.chunk` stream to ChatStreamEvent via chat-completions.ts's
 * createChunkReducer. A registry (StreamChatOptions.tools) declares the client's tools on the
 * request, executes the calls that name one, and returns the results in a bounded round trip;
 * a call naming an unregistered tool stays one-way. Without a registry the turn is a single
 * request carrying no tools.
 *
 * Same principle as D-CHAT-SDK: do not mock fetch/SSE. Mock the `openai` module.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { EndpointsConfig } from "../../../contract";
import { type ClientTool, createClientToolRegistry } from "../tools/client-tools";
import { stubYuiRunPorts } from "../tools/run/yui-run-test-ports";
import { createYuiRunTool } from "../tools/run/yui-run-tool";
import type { ChatRequest, ChatStreamEvent } from "./chat-client";
import { streamChatForTest as streamChat } from "./test-helpers";

const { log } = vi.hoisted(() => ({
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../logger", () => ({ createLogger: () => log }));

// ── openai SDK mock — chat.completions.create only (Responses branch untouched) ──
const ccCreateMock = vi.fn();
vi.mock("openai", () => ({
  default: vi.fn(() => ({ chat: { completions: { create: ccCreateMock } } })),
}));

afterEach(() => vi.clearAllMocks());

// ── helpers ──────────────────────────────────────────────────────────────────

async function* streamOf(chunks: any[]): AsyncGenerator<any> {
  for (const c of chunks) yield c;
}

async function collect(gen: AsyncGenerator<ChatStreamEvent>): Promise<ChatStreamEvent[]> {
  const out: ChatStreamEvent[] = [];
  for await (const ev of gen) out.push(ev);
  return out;
}

const CONFIG: EndpointsConfig = {
  chat_base_url: "http://localhost:8643/v1",
  chat_model: "test-model",
  chat_api: "chat_completions",
  stt_base_url: "http://localhost:5517",
  tts_base_url: "http://localhost:8092",
};

const req = (over: Partial<ChatRequest> = {}): ChatRequest => ({
  input: undefined,
  messages: [{ role: "user", content: "hi" }],
  ...over,
});

// ── chunk fixtures (chat.completion.chunk shape) ──────────────────────────────

const textChunk = (content: string): any => ({
  choices: [{ index: 0, delta: { content }, finish_reason: null }],
});

const reasoningChunk = (field: "reasoning_content" | "reasoning", text: string): any => ({
  choices: [{ index: 0, delta: { [field]: text }, finish_reason: null }],
});

const finishChunk = (reason: string): any => ({
  choices: [{ index: 0, delta: {}, finish_reason: reason }],
});

const usageChunk = (usage: Record<string, unknown>): any => ({ choices: [], usage });

const toolCallStart = (index: number, id: string, name: string, args = ""): any => ({
  choices: [
    {
      index: 0,
      delta: {
        tool_calls: [{ index, id, type: "function", function: { name, arguments: args } }],
      },
      finish_reason: null,
    },
  ],
});

const toolCallArgs = (index: number, args: string): any => ({
  choices: [
    {
      index: 0,
      delta: { tool_calls: [{ index, function: { arguments: args } }] },
      finish_reason: null,
    },
  ],
});

const GEN_EXPRESS_ARGS = '{"emotion_id":"happy","motion_id":"embarrassed","voice":{"tags":["👂"]}}';

// ── client tool registry fixtures ────────────────────────────────────────────

const toolStub = (name: string, result: string | (() => Promise<string>) = "ok"): ClientTool => ({
  name,
  definition: {
    type: "function",
    function: {
      name,
      description: `stub ${name}`,
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  execute: vi.fn(typeof result === "function" ? result : async () => result),
  waitMs: 2000,
});

/** A cue-only tool, like the real generate_express: its result says nothing to the model. */
const oneWayStub = (name: string): ClientTool => ({ ...toolStub(name), oneWay: true });

// ─────────────────────────────────────────────────────────────────────────────
// text-only turn
// ─────────────────────────────────────────────────────────────────────────────

describe("streamChat — Chat Completions text streaming", () => {
  it("maps delta.content chunks -> speech_delta, finish_reason stop -> speech_done + completed", async () => {
    ccCreateMock.mockResolvedValueOnce(
      streamOf([textChunk("Hello"), textChunk(" world"), finishChunk("stop")]),
    );

    const events = await collect(streamChat(CONFIG, req()));

    expect(events).toEqual([
      { type: "speech_delta", text: "Hello" },
      { type: "speech_delta", text: " world" },
      { type: "speech_done", text: "Hello world" },
      { type: "completed", envelope: { speech_text: "Hello world" }, responseId: "" },
    ]);
    expect(ccCreateMock).toHaveBeenCalledOnce();
  });

  it("calls chat.completions.create with messages/stream/stream_options verbatim; an empty registry means no tools field", async () => {
    ccCreateMock.mockResolvedValueOnce(streamOf([finishChunk("stop")]));
    const messages = [{ role: "user", content: "hi" }] as any;

    await collect(streamChat(CONFIG, req({ messages })));

    const [body, options] = ccCreateMock.mock.calls[0];
    expect(body.model).toBe("test-model");
    expect(body.messages).toEqual(messages);
    expect(body.tools).toBeUndefined();
    expect(body.stream).toBe(true);
    expect(body.stream_options).toEqual({ include_usage: true });
    expect(options?.signal).toBeUndefined();
  });

  it("sends top-level reasoning_effort only when request.reasoning_effort is set", async () => {
    ccCreateMock.mockResolvedValueOnce(streamOf([finishChunk("stop")]));
    await collect(streamChat(CONFIG, req({ reasoning_effort: "medium" })));
    expect(ccCreateMock.mock.calls[0][0].reasoning_effort).toBe("medium");
  });

  it("omits reasoning_effort when absent", async () => {
    ccCreateMock.mockResolvedValueOnce(streamOf([finishChunk("stop")]));
    await collect(streamChat(CONFIG, req()));
    expect(ccCreateMock.mock.calls[0][0].reasoning_effort).toBeUndefined();
  });

  it("forwards request.signal into the create() options", async () => {
    ccCreateMock.mockResolvedValueOnce(streamOf([finishChunk("stop")]));
    const ac = new AbortController();
    await collect(streamChat(CONFIG, req({ signal: ac.signal })));
    expect(ccCreateMock.mock.calls[0][1]?.signal).toBe(ac.signal);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// reasoning deltas
// ─────────────────────────────────────────────────────────────────────────────

describe("streamChat — Chat Completions reasoning deltas", () => {
  it("yields reasoning events before speech_delta and keeps reasoning out of speech_text", async () => {
    ccCreateMock.mockResolvedValueOnce(
      streamOf([
        reasoningChunk("reasoning_content", "thinking..."),
        reasoningChunk("reasoning", "hmm"),
        textChunk("Hello"),
        finishChunk("stop"),
      ]),
    );

    const events = await collect(streamChat(CONFIG, req()));

    expect(events).toEqual([
      { type: "reasoning", delta: "thinking..." },
      { type: "reasoning", delta: "hmm" },
      { type: "speech_delta", text: "Hello" },
      { type: "speech_done", text: "Hello" },
      { type: "completed", envelope: { speech_text: "Hello" }, responseId: "" },
    ]);
  });

  it("counts a reasoning-only cue response as silent — round-trips, no reasoning in the follow-up", async () => {
    const express = oneWayStub("generate_express");
    const registry = createClientToolRegistry([express]);
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([
          reasoningChunk("reasoning_content", "secret thoughts"),
          toolCallStart(0, "call_1", "generate_express", GEN_EXPRESS_ARGS),
          finishChunk("tool_calls"),
        ]),
      )
      .mockResolvedValueOnce(
        streamOf([reasoningChunk("reasoning", "Now"), textChunk("warm"), finishChunk("stop")]),
      );

    const events = await collect(streamChat(CONFIG, req(), { tools: registry }));

    // the reasoning-only first response still counts as silent, so the result went out
    expect(ccCreateMock).toHaveBeenCalledTimes(2);
    for (const m of ccCreateMock.mock.calls[1][0].messages) {
      expect(JSON.stringify(m)).not.toContain("secret thoughts");
    }
    expect(events).toEqual([
      { type: "reasoning", delta: "secret thoughts" },
      {
        type: "express",
        args: { emotion_id: "happy", motion_id: "embarrassed", voice: { tags: ["👂"] } },
      },
      { type: "keepalive" },
      { type: "reasoning", delta: "\n\n" },
      { type: "reasoning", delta: "Now" },
      { type: "speech_delta", text: "warm" },
      { type: "speech_done", text: "warm" },
      {
        type: "completed",
        envelope: {
          speech_text: "warm",
          emotion: { id: "happy" },
          motion: { id: "embarrassed" },
          voice: { tags: ["👂"] },
        },
        responseId: "",
      },
    ]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// generate_express capture with an empty registry — one-way parse, single POST
// ─────────────────────────────────────────────────────────────────────────────

describe("streamChat — Chat Completions generate_express capture", () => {
  it("interleaved text -> express cue -> text in ONE stream: single create() call, no tools", async () => {
    ccCreateMock.mockResolvedValueOnce(
      streamOf([
        textChunk("Hi "),
        toolCallStart(0, "call_1", "generate_express", ""),
        toolCallArgs(0, GEN_EXPRESS_ARGS),
        finishChunk("tool_calls"), // flushes the buffered call mid-stream; does NOT stop reading
        textChunk("there"),
        finishChunk("stop"),
      ]),
    );

    const events = await collect(streamChat(CONFIG, req()));

    expect(events).toEqual([
      { type: "speech_delta", text: "Hi " },
      {
        type: "express",
        args: { emotion_id: "happy", motion_id: "embarrassed", voice: { tags: ["👂"] } },
      },
      { type: "speech_delta", text: "there" },
      { type: "speech_done", text: "Hi there" },
      {
        type: "completed",
        envelope: {
          speech_text: "Hi there",
          emotion: { id: "happy" },
          motion: { id: "embarrassed" },
          voice: { tags: ["👂"] },
        },
        responseId: "",
      },
    ]);
    expect(ccCreateMock).toHaveBeenCalledTimes(1);
    expect(ccCreateMock.mock.calls[0][0].tools).toBeUndefined();
  });

  it("a call's voice object reaches the envelope; a string voice does not, and emotion_id does", async () => {
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([
          toolCallStart(
            0,
            "call_1",
            "generate_express",
            '{"emotion_id":"happy","voice":{"tags":["👂"]},"voice_spec_id":"3fa9c1"}',
          ),
          finishChunk("stop"),
        ]),
      )
      .mockResolvedValueOnce(
        streamOf([
          toolCallStart(0, "call_2", "generate_express", '{"emotion_id":"happy","voice":"👂"}'),
          finishChunk("stop"),
        ]),
      );

    const events = await collect(streamChat(CONFIG, req()));

    expect(events[0]).toEqual({
      type: "express",
      args: { emotion_id: "happy", voice: { tags: ["👂"] }, voice_spec_id: "3fa9c1" },
    });
    const final = events.find((e) => e.type === "completed");
    if (final?.type !== "completed") throw new Error("narrow");
    expect(final.envelope.voice).toEqual({ tags: ["👂"] });
    expect(final.envelope.emotion).toEqual({ id: "happy" });
    expect("voice_spec_id" in final.envelope).toBe(false);

    const stringEvents = await collect(streamChat(CONFIG, req()));
    const stringFinal = stringEvents.find((e) => e.type === "completed");
    if (stringFinal?.type !== "completed") throw new Error("narrow");
    expect(stringFinal.envelope.voice).toBeUndefined();
    expect(stringFinal.envelope.emotion).toEqual({ id: "happy" });
  });

  it("malformed generate_express JSON with an empty registry -> no cue, no error, one call, messages untouched", async () => {
    const messages = [{ role: "user", content: "hi" }] as any;
    ccCreateMock.mockResolvedValueOnce(
      streamOf([
        toolCallStart(0, "call_1", "generate_express", "{not valid json"),
        finishChunk("stop"),
      ]),
    );

    const events = await collect(streamChat(CONFIG, req({ messages })));

    expect(events.some((e) => e.type === "error" || e.type === "express")).toBe(false);
    expect(ccCreateMock).toHaveBeenCalledTimes(1);
    // no assistant/tool result appended — same array, same contents.
    expect(messages).toEqual([{ role: "user", content: "hi" }]);
    expect(ccCreateMock.mock.calls[0][0].messages).toBe(messages);
  });

  it("a non-express tool call yields tool_status done (not express), one call", async () => {
    ccCreateMock.mockResolvedValueOnce(
      streamOf([toolCallStart(0, "call_2", "web_search", "{}"), finishChunk("stop")]),
    );

    const events = await collect(streamChat(CONFIG, req()));

    expect(events[0]).toEqual({
      type: "tool_status",
      status: { state: "done", tool_id: "web_search" },
    });
    expect(events.some((e) => e.type === "express")).toBe(false);
    expect(ccCreateMock).toHaveBeenCalledTimes(1);
  });

  it("parallel express + non-express tool_calls in one stream -> one express + one tool_status, one call, no appended messages", async () => {
    const messages = [{ role: "user", content: "hi" }] as any;
    ccCreateMock.mockResolvedValueOnce(
      streamOf([
        toolCallStart(0, "call_a", "generate_express", GEN_EXPRESS_ARGS),
        toolCallStart(1, "call_b", "web_search", "{}"),
        finishChunk("stop"),
      ]),
    );

    const events = await collect(streamChat(CONFIG, req({ messages })));

    expect(events.filter((e) => e.type === "express")).toHaveLength(1);
    expect(events.filter((e) => e.type === "tool_status")).toHaveLength(1);
    expect(ccCreateMock).toHaveBeenCalledTimes(1);
    expect(messages).toEqual([{ role: "user", content: "hi" }]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// client tool registry — declaration, execution, round trip
// ─────────────────────────────────────────────────────────────────────────────

describe("streamChat — Chat Completions client tool declaration", () => {
  it("sends the registry's definitions as tools[] on the request", async () => {
    ccCreateMock.mockResolvedValueOnce(streamOf([textChunk("hi"), finishChunk("stop")]));
    const registry = createClientToolRegistry([oneWayStub("generate_express")]);

    await collect(streamChat(CONFIG, req(), { tools: registry }));

    expect(ccCreateMock.mock.calls[0][0].tools).toEqual(registry.definitions());
  });

  it("an empty registry declares no tools field", async () => {
    ccCreateMock.mockResolvedValueOnce(streamOf([finishChunk("stop")]));
    await collect(streamChat(CONFIG, req(), { tools: createClientToolRegistry([]) }));
    expect(ccCreateMock.mock.calls[0][0].tools).toBeUndefined();
  });

  it("a response with no tool call stays a single request with today's events", async () => {
    ccCreateMock.mockResolvedValueOnce(
      streamOf([textChunk("Hello"), textChunk(" world"), finishChunk("stop")]),
    );
    const registry = createClientToolRegistry([oneWayStub("generate_express")]);

    const events = await collect(streamChat(CONFIG, req(), { tools: registry }));

    expect(events).toEqual([
      { type: "speech_delta", text: "Hello" },
      { type: "speech_delta", text: " world" },
      { type: "speech_done", text: "Hello world" },
      { type: "completed", envelope: { speech_text: "Hello world" }, responseId: "" },
    ]);
    expect(ccCreateMock).toHaveBeenCalledTimes(1);
  });
});

describe("streamChat — Chat Completions tool-call round trip", () => {
  it("executes the registered tool with parsed args, emits the cue, and re-requests into speech", async () => {
    const express = oneWayStub("generate_express");
    const registry = createClientToolRegistry([express]);
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([
          toolCallStart(0, "call_1", "generate_express", GEN_EXPRESS_ARGS),
          finishChunk("tool_calls"),
        ]),
      )
      .mockResolvedValueOnce(streamOf([textChunk("Hi there"), finishChunk("stop")]));

    const events = await collect(streamChat(CONFIG, req(), { tools: registry }));

    expect(express.execute).toHaveBeenCalledWith(
      { emotion_id: "happy", motion_id: "embarrassed", voice: { tags: ["👂"] } },
      expect.any(AbortSignal),
      { turnId: undefined },
    );
    expect(events).toEqual([
      {
        type: "express",
        args: { emotion_id: "happy", motion_id: "embarrassed", voice: { tags: ["👂"] } },
      },
      // the follow-up request going out — keeps the caller's idle watchdog honest
      { type: "keepalive" },
      { type: "speech_delta", text: "Hi there" },
      { type: "speech_done", text: "Hi there" },
      {
        type: "completed",
        envelope: {
          speech_text: "Hi there",
          emotion: { id: "happy" },
          motion: { id: "embarrassed" },
          voice: { tags: ["👂"] },
        },
        responseId: "",
      },
    ]);
    expect(ccCreateMock).toHaveBeenCalledTimes(2);
  });

  it("sends one user id on every request of a turn and a new one on the next turn", async () => {
    const registry = createClientToolRegistry([oneWayStub("generate_express")]);
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([
          toolCallStart(0, "call_1", "generate_express", GEN_EXPRESS_ARGS),
          finishChunk("tool_calls"),
        ]),
      )
      .mockResolvedValueOnce(streamOf([textChunk("Hi"), finishChunk("stop")]))
      .mockResolvedValueOnce(streamOf([textChunk("Again"), finishChunk("stop")]));

    await collect(streamChat(CONFIG, req(), { tools: registry }));
    await collect(streamChat(CONFIG, req(), { tools: registry }));

    const [first, second, next] = ccCreateMock.mock.calls.map(([body]) => body.user);
    const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
    expect(first).toMatch(uuid);
    expect(second).toBe(first);
    expect(next).toMatch(uuid);
    expect(next).not.toBe(first);
  });

  it("appends the assistant tool_calls message and one tool result per call, leaving the caller's array untouched", async () => {
    const messages = [{ role: "user", content: "hi" }] as any;
    const registry = createClientToolRegistry([oneWayStub("generate_express")]);
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([
          toolCallStart(0, "call_1", "generate_express", GEN_EXPRESS_ARGS),
          finishChunk("tool_calls"),
        ]),
      )
      .mockResolvedValueOnce(streamOf([textChunk("ok"), finishChunk("stop")]));

    await collect(streamChat(CONFIG, req({ messages }), { tools: registry }));

    const second = ccCreateMock.mock.calls[1][0];
    expect(second.messages).toEqual([
      { role: "user", content: "hi" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_1",
            type: "function",
            function: { name: "generate_express", arguments: GEN_EXPRESS_ARGS },
          },
        ],
      },
      { role: "tool", tool_call_id: "call_1", content: "ok" },
    ]);
    expect(second.tools).toEqual(registry.definitions());
    expect(messages).toEqual([{ role: "user", content: "hi" }]);
  });

  it("a response that spoke alongside its calls is a finished turn — cue plays, no result, single request", async () => {
    const express = oneWayStub("generate_express");
    const registry = createClientToolRegistry([express]);
    ccCreateMock.mockResolvedValueOnce(
      streamOf([
        textChunk("Yay!"),
        toolCallStart(0, "call_1", "generate_express", GEN_EXPRESS_ARGS),
        finishChunk("tool_calls"),
      ]),
    );

    const events = await collect(streamChat(CONFIG, req(), { tools: registry }));

    expect(ccCreateMock).toHaveBeenCalledTimes(1);
    expect(events.some((e) => e.type === "express")).toBe(true);
    expect(events.at(-1)).toMatchObject({ envelope: { speech_text: "Yay!" } });
  });

  it("a cue-only response is answered whatever its finish_reason, and an empty answer keeps the turn silent", async () => {
    const registry = createClientToolRegistry([oneWayStub("generate_express")]);
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([
          toolCallStart(0, "call_1", "generate_express", GEN_EXPRESS_ARGS),
          finishChunk("stop"),
        ]),
      )
      .mockResolvedValueOnce(streamOf([finishChunk("stop")]));

    const events = await collect(streamChat(CONFIG, req(), { tools: registry }));

    expect(ccCreateMock).toHaveBeenCalledTimes(2);
    expect(events[0].type).toBe("express");
    expect(events.at(-1)).toMatchObject({ envelope: { speech_text: "" } });
  });

  it("sends the extra fields the server attached to a call back with it", async () => {
    const extra_content = { google: { thought_signature: "sig" } };
    const registry = createClientToolRegistry([oneWayStub("generate_express")]);
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([
          toolCallStart(0, "call_1", "generate_express", GEN_EXPRESS_ARGS),
          { choices: [{ delta: { tool_calls: [{ index: 0, extra_content }] } }] },
          finishChunk("tool_calls"),
        ]),
      )
      .mockResolvedValueOnce(streamOf([textChunk("ok"), finishChunk("stop")]));

    await collect(streamChat(CONFIG, req(), { tools: registry }));

    expect(ccCreateMock.mock.calls[1][0].messages[1].tool_calls).toEqual([
      {
        id: "call_1",
        type: "function",
        function: { name: "generate_express", arguments: GEN_EXPRESS_ARGS },
        extra_content,
      },
    ]);
  });

  it("a tool that answers a question is answered back even when the response spoke first", async () => {
    const weather = toolStub("get_weather", "22C");
    const registry = createClientToolRegistry([weather]);
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([
          textChunk("Let me check. "),
          toolCallStart(0, "call_w", "get_weather", '{"city":"seoul"}'),
          finishChunk("tool_calls"),
        ]),
      )
      .mockResolvedValueOnce(streamOf([textChunk("It's warm."), finishChunk("stop")]));

    const events = await collect(streamChat(CONFIG, req(), { tools: registry }));

    expect(ccCreateMock).toHaveBeenCalledTimes(2);
    expect(events.at(-1)).toMatchObject({
      envelope: { speech_text: "Let me check. It's warm." },
    });
  });

  it("joins consecutive responses' speech with one space and carries the spoken text on the follow-up request", async () => {
    const weather = toolStub("get_weather", "22C");
    const registry = createClientToolRegistry([weather]);
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([
          textChunk("Let me check."),
          toolCallStart(0, "call_w", "get_weather", '{"city":"seoul"}'),
          finishChunk("tool_calls"),
        ]),
      )
      .mockResolvedValueOnce(streamOf([textChunk("It is 42."), finishChunk("stop")]));

    const events = await collect(streamChat(CONFIG, req(), { tools: registry }));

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
    expect(ccCreateMock.mock.calls[1][0].messages.slice(-2)).toEqual([
      {
        role: "assistant",
        content: "Let me check.",
        tool_calls: [
          {
            id: "call_w",
            type: "function",
            function: { name: "get_weather", arguments: '{"city":"seoul"}' },
          },
        ],
      },
      { role: "tool", tool_call_id: "call_w", content: "22C" },
    ]);
  });

  it("caps a model that only ever calls tools at eight round trips", async () => {
    const registry = createClientToolRegistry([oneWayStub("generate_express")]);
    // Exactly the nine requests the cap allows — a tenth would find the mock empty and fail loudly.
    for (let i = 0; i < 9; i++) {
      ccCreateMock.mockResolvedValueOnce(
        streamOf([
          toolCallStart(0, `call_${i}`, "generate_express", GEN_EXPRESS_ARGS),
          finishChunk("tool_calls"),
        ]),
      );
    }

    const events = await collect(streamChat(CONFIG, req(), { tools: registry }));

    expect(ccCreateMock).toHaveBeenCalledTimes(9);
    expect(events.filter((e) => e.type === "express")).toHaveLength(9);
    expect(events.at(-1)).toEqual({
      type: "completed",
      envelope: {
        speech_text: "",
        emotion: { id: "happy" },
        motion: { id: "embarrassed" },
        voice: { tags: ["👂"] },
      },
      responseId: "",
    });
  });

  it("runs a second registered tool through the same engine — status, result, round trip", async () => {
    const weather = toolStub("get_weather", "22C");
    const registry = createClientToolRegistry([oneWayStub("generate_express"), weather]);
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([
          toolCallStart(0, "call_w", "get_weather", '{"city":"seoul"}'),
          finishChunk("tool_calls"),
        ]),
      )
      .mockResolvedValueOnce(streamOf([textChunk("warm"), finishChunk("stop")]));

    const events = await collect(streamChat(CONFIG, req({ turnId: "t1" }), { tools: registry }));

    expect(weather.execute).toHaveBeenCalledWith({ city: "seoul" }, expect.any(AbortSignal), {
      turnId: "t1",
      status: expect.any(Function),
    });
    expect(events.slice(0, 2)).toEqual([
      {
        type: "tool_status",
        status: { state: "running", tool_id: "get_weather", call_id: "call_w" },
      },
      { type: "tool_status", status: { state: "done", tool_id: "get_weather", call_id: "call_w" } },
    ]);
    expect(ccCreateMock.mock.calls[1][0].messages.at(-1)).toEqual({
      role: "tool",
      tool_call_id: "call_w",
      content: "22C",
    });
    expect(events.some((e) => e.type === "speech_delta" && e.text === "warm")).toBe(true);
  });

  it("a failing execute returns its error as the tool result and still round-trips", async () => {
    const boom = toolStub("get_weather", async () => {
      throw new Error("network down");
    });
    const registry = createClientToolRegistry([boom]);
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([toolCallStart(0, "call_w", "get_weather", "{}"), finishChunk("tool_calls")]),
      )
      .mockResolvedValueOnce(streamOf([textChunk("hm"), finishChunk("stop")]));

    await collect(streamChat(CONFIG, req(), { tools: registry }));

    expect(ccCreateMock).toHaveBeenCalledTimes(2);
    expect(ccCreateMock.mock.calls[1][0].messages.at(-1)).toEqual({
      role: "tool",
      tool_call_id: "call_w",
      content: expect.stringContaining("network down"),
    });
  });

  it("unparseable arguments are answered with an error result and the turn completes", async () => {
    const express = oneWayStub("generate_express");
    const registry = createClientToolRegistry([express]);
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([
          toolCallStart(0, "call_1", "generate_express", "{not valid json"),
          finishChunk("tool_calls"),
        ]),
      )
      .mockResolvedValueOnce(streamOf([textChunk("sorry"), finishChunk("stop")]));

    const events = await collect(streamChat(CONFIG, req(), { tools: registry }));

    expect(events.some((e) => e.type === "error" || e.type === "express")).toBe(false);
    expect(express.execute).not.toHaveBeenCalled();
    expect(ccCreateMock).toHaveBeenCalledTimes(2);
    expect(ccCreateMock.mock.calls[1][0].messages.at(-1)).toEqual({
      role: "tool",
      tool_call_id: "call_1",
      content: expect.stringMatching(/^error: arguments JSON parse failed: /),
    });
    const done = events.find((e) => e.type === "completed");
    expect(done?.type === "completed" && done.envelope.speech_text).toBe("sorry");
  });

  it("a malformed cue in a response that spoke is not answered — single request", async () => {
    const registry = createClientToolRegistry([oneWayStub("generate_express")]);
    ccCreateMock.mockResolvedValueOnce(
      streamOf([
        textChunk("Yay!"),
        toolCallStart(0, "call_1", "generate_express", "{not valid json"),
        finishChunk("tool_calls"),
      ]),
    );

    const events = await collect(streamChat(CONFIG, req(), { tools: registry }));

    expect(ccCreateMock).toHaveBeenCalledTimes(1);
    expect(events.some((e) => e.type === "error" || e.type === "express")).toBe(false);
    expect(events.at(-1)).toMatchObject({ envelope: { speech_text: "Yay!" } });
  });

  it("gives an id-less tool call a synthesized tool_call_id shared by both messages and its log line", async () => {
    const registry = createClientToolRegistry([oneWayStub("generate_express")]);
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([
          {
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    { function: { name: "generate_express", arguments: GEN_EXPRESS_ARGS } },
                  ],
                },
                finish_reason: null,
              },
            ],
          },
          finishChunk("tool_calls"),
        ]),
      )
      .mockResolvedValueOnce(streamOf([textChunk("ok"), finishChunk("stop")]));

    await collect(streamChat(CONFIG, req(), { tools: registry }));

    const appended = ccCreateMock.mock.calls[1][0].messages.slice(-2);
    expect(appended[0].tool_calls[0].id).toBe(appended[1].tool_call_id);
    expect(appended[1].tool_call_id).toBe("call_0");
    expect(log.info).toHaveBeenCalledWith(
      "tool_result",
      expect.objectContaining({ call_id: appended[1].tool_call_id }),
    );
  });

  it("keeps synthesized ids unique across round trips", async () => {
    const idLess = (args: string): any => ({
      choices: [
        {
          index: 0,
          delta: { tool_calls: [{ function: { name: "get_weather", arguments: args } }] },
          finish_reason: null,
        },
      ],
    });
    const registry = createClientToolRegistry([toolStub("get_weather", "22C")]);
    ccCreateMock
      .mockResolvedValueOnce(streamOf([idLess('{"city":"seoul"}'), finishChunk("tool_calls")]))
      .mockResolvedValueOnce(streamOf([idLess('{"city":"busan"}'), finishChunk("tool_calls")]))
      .mockResolvedValueOnce(streamOf([textChunk("warm"), finishChunk("stop")]));

    await collect(streamChat(CONFIG, req(), { tools: registry }));

    const ids = ccCreateMock.mock.calls[2][0].messages
      .filter((m: any) => m.role === "tool")
      .map((m: any) => m.tool_call_id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it("empty arguments are an empty object — the call runs and the turn survives", async () => {
    const noArg = toolStub("get_weather", "22C");
    const registry = createClientToolRegistry([noArg]);
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([toolCallStart(0, "call_w", "get_weather", ""), finishChunk("tool_calls")]),
      )
      .mockResolvedValueOnce(streamOf([textChunk("warm"), finishChunk("stop")]));

    const events = await collect(streamChat(CONFIG, req(), { tools: registry }));

    expect(noArg.execute).toHaveBeenCalledWith({}, expect.any(AbortSignal), {
      turnId: undefined,
      status: expect.any(Function),
    });
    expect(events.some((e) => e.type === "error")).toBe(false);
  });

  it("an error on the follow-up request surfaces as an error event", async () => {
    const registry = createClientToolRegistry([oneWayStub("generate_express")]);
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([
          toolCallStart(0, "call_1", "generate_express", GEN_EXPRESS_ARGS),
          finishChunk("tool_calls"),
        ]),
      )
      .mockRejectedValueOnce(Object.assign(new Error("429 rate limited"), { status: 429 }));

    const events = await collect(streamChat(CONFIG, req(), { tools: registry }));

    expect(events.at(-1)).toEqual({
      type: "error",
      message: "rate limited",
      status: 429,
    });
    expect(events.some((e) => e.type === "completed")).toBe(false);
  });

  it("an abort landing before the follow-up request ends the turn without another call", async () => {
    const ac = new AbortController();
    const registry = createClientToolRegistry([
      {
        ...oneWayStub("generate_express"),
        execute: async () => {
          ac.abort();
          return "ok";
        },
      },
    ]);
    ccCreateMock.mockResolvedValueOnce(
      streamOf([
        toolCallStart(0, "call_1", "generate_express", GEN_EXPRESS_ARGS),
        finishChunk("tool_calls"),
        textChunk("never read"),
      ]),
    );

    const events = await collect(
      streamChat(CONFIG, req({ signal: ac.signal }), { tools: registry }),
    );

    expect(ccCreateMock).toHaveBeenCalledTimes(1);
    expect(events.some((e) => e.type === "completed")).toBe(false);
  });

  it("reports usage from every request of the turn", async () => {
    const registry = createClientToolRegistry([oneWayStub("generate_express")]);
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([
          toolCallStart(0, "call_1", "generate_express", GEN_EXPRESS_ARGS),
          finishChunk("tool_calls"),
          usageChunk({ prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }),
        ]),
      )
      .mockResolvedValueOnce(
        streamOf([
          textChunk("hi"),
          finishChunk("stop"),
          usageChunk({ prompt_tokens: 20, completion_tokens: 2, total_tokens: 22 }),
        ]),
      );

    const events = await collect(streamChat(CONFIG, req(), { tools: registry }));

    expect(events.filter((e) => e.type === "usage")).toEqual([
      { type: "usage", usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } },
      { type: "usage", usage: { input_tokens: 20, output_tokens: 2, total_tokens: 22 } },
    ]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// usage event
// ─────────────────────────────────────────────────────────────────────────────

describe("streamChat — Chat Completions usage event", () => {
  it("maps the usage chunk (prompt/completion/total_tokens) to a usage event", async () => {
    ccCreateMock.mockResolvedValueOnce(
      streamOf([
        textChunk("hi"),
        finishChunk("stop"),
        usageChunk({ prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }),
      ]),
    );

    const events = await collect(streamChat(CONFIG, req()));
    expect(events).toContainEqual({
      type: "usage",
      usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// error handling
// ─────────────────────────────────────────────────────────────────────────────

describe("streamChat — Chat Completions error handling", () => {
  it("create() rejecting (non-abort) -> error event", async () => {
    ccCreateMock.mockRejectedValueOnce(new Error("401 unauthorized"));
    const events = await collect(streamChat(CONFIG, req()));
    expect(events).toEqual([{ type: "error", message: "401 unauthorized" }]);
  });

  it("create() rejecting with an APIError status -> error event carries status", async () => {
    ccCreateMock.mockRejectedValueOnce(
      Object.assign(new Error("401 Incorrect API key provided"), { status: 401 }),
    );
    const events = await collect(streamChat(CONFIG, req()));
    expect(events).toEqual([
      {
        type: "error",
        message: "Incorrect API key provided",
        status: 401,
      },
    ]);
  });

  it("an error thrown while reading the stream -> error event carries the server text, no completed", async () => {
    ccCreateMock.mockResolvedValueOnce(
      (async function* () {
        yield textChunk("Hello");
        throw Object.assign(new Error("502 stream disconnected"), { status: 502 });
      })(),
    );

    const events = await collect(streamChat(CONFIG, req()));

    expect(events).toEqual([
      { type: "speech_delta", text: "Hello" },
      { type: "error", message: "stream disconnected", status: 502 },
    ]);
  });

  it("an abort landing before the mid-stream throw ends the turn without an error event", async () => {
    const ac = new AbortController();
    ccCreateMock.mockResolvedValueOnce(
      (async function* () {
        yield textChunk("Hello");
        ac.abort();
        throw Object.assign(new Error("502 stream disconnected"), { status: 502 });
      })(),
    );

    const events = await collect(streamChat(CONFIG, req({ signal: ac.signal })));

    expect(events.some((e) => e.type === "error")).toBe(false);
  });

  it("already-aborted signal -> generator terminates cleanly without calling create()", async () => {
    const ac = new AbortController();
    ac.abort();
    const events = await collect(streamChat(CONFIG, req({ signal: ac.signal })));
    expect(events).toEqual([]);
    expect(ccCreateMock).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// regression: Responses mode is untouched by the CC branch
// ─────────────────────────────────────────────────────────────────────────────

describe("streamChat — Responses mode regression (chat_api unset/'responses')", () => {
  it("never calls chat.completions.create when chat_api is absent (this mock only stubs chat.completions.create)", async () => {
    const responsesConfig: EndpointsConfig = { ...CONFIG, chat_api: undefined };
    const events = await collect(streamChat(responsesConfig, req({ input: [] })));
    // client.responses is undefined on this mock -> the Responses branch's own
    // try/catch surfaces it as an error event rather than silently falling
    // through to the CC branch (which would have called ccCreateMock instead).
    expect(events).toEqual([{ type: "error", message: expect.any(String) }]);
    expect(ccCreateMock).not.toHaveBeenCalled();
  });

  it("never calls chat.completions.create when chat_api is explicitly 'responses'", async () => {
    const responsesConfig: EndpointsConfig = { ...CONFIG, chat_api: "responses" };
    await collect(streamChat(responsesConfig, req({ input: [] })));
    expect(ccCreateMock).not.toHaveBeenCalled();
  });
});

it("image results keep adjacent tool texts before a trailing user image message", async () => {
  const image = "data:image/jpeg;base64,YQ==";
  const screen = {
    ...toolStub("look"),
    failed: () => false,
    execute: vi.fn(async () => ({ text: "screenshot of display 0", images: [image] })),
  };
  ccCreateMock
    .mockResolvedValueOnce(
      streamOf([
        toolCallStart(0, "screen_call", "look", '{"at":"screen"}'),
        toolCallStart(1, "text_call", "lookup", "{}"),
        finishChunk("tool_calls"),
      ]),
    )
    .mockResolvedValueOnce(streamOf([textChunk("Seen."), finishChunk("stop")]));
  await collect(
    streamChat(CONFIG, req(), {
      tools: createClientToolRegistry([screen, toolStub("lookup", "42")]),
    }),
  );
  expect(ccCreateMock.mock.calls[1]?.[0].messages.slice(-3)).toEqual([
    {
      role: "tool",
      tool_call_id: "screen_call",
      content: "screenshot of display 0. The image follows in the next user message.",
    },
    { role: "tool", tool_call_id: "text_call", content: "42" },
    { role: "user", content: [{ type: "image_url", image_url: { url: image } }] },
  ]);
});

describe("streamChat — Chat Completions yui_run", () => {
  it("sends the script's JSON result back as the call's tool message", async () => {
    const registry = createClientToolRegistry([createYuiRunTool(stubYuiRunPorts())]);
    ccCreateMock
      .mockResolvedValueOnce(
        streamOf([
          toolCallStart(0, "call_1", "yui_run", '{"code":"return 1+1"}'),
          finishChunk("tool_calls"),
        ]),
      )
      .mockResolvedValueOnce(streamOf([textChunk("Two."), finishChunk("stop")]));

    await collect(streamChat(CONFIG, req(), { tools: registry }));

    expect(ccCreateMock.mock.calls[1][0].messages.at(-1)).toEqual({
      role: "tool",
      tool_call_id: "call_1",
      content: '{"status":"completed","result":2,"logs":[]}',
    });
  });
});
