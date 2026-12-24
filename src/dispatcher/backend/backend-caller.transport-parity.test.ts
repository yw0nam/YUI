/**
 * backend-caller.transport-parity.test.ts — the one turn input every chat transport sends.
 *
 * The same turn runs through `createBackendCaller().call` on Chat Completions and WebSocket. The fakes
 * record what each wire receives: the request a stream fake reads, and the frame a WebSocket fake
 * receives. One literal pins the framed client_context block; the other transport must carry that
 * same string.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { EndpointsConfig } from "../../contract";
import type { ChatHistoryEntry } from "../../io/chat/conversation/chat-history-store";
import type { WebSocketTurnFrame } from "../../io/chat/websocket/websocket-frames";
import type { BusEnvelope } from "../core/event-bus";
import {
  CONFIG,
  completedEvent,
  createScriptedStream,
  createTestBackendCaller,
  turnOf,
  userEnv,
} from "../test-helpers";
import { createWebSocketTurns } from "../turn/websocket-turn";

const NOW = 1_717_000_000_000;
const EARLIER: ChatHistoryEntry = { role: "user", text: "earlier question", ts: 1 };

// The client_context line's timestamp and zone come from the host, so pin both for the literal.
const originalTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "UTC";
});
afterAll(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

const script = createScriptedStream();
let appended: ChatHistoryEntry[];
let frames: WebSocketTurnFrame[];

beforeEach(() => {
  script.reset();
  appended = [];
  frames = [];
});

function callerFor(chatApi: EndpointsConfig["chat_api"]) {
  const webSocketTurns = createWebSocketTurns();
  return createTestBackendCaller({
    config: { ...CONFIG, chat_api: chatApi },
    renderer: { applyDirective: () => {} } as never,
    getApiKey: async () => "k",
    getFetch: async () => undefined,
    stream: script.stream,
    transcript: {
      entriesAfterLastBoundary: () => [EARLIER],
      append: (entry) => appended.push(entry),
      sessionToken: () => "s",
    },
    ...(chatApi === "websocket"
      ? {
          webSocketTurn: (frame: WebSocketTurnFrame) => {
            frames.push(frame);
            queueMicrotask(() => {
              webSocketTurns.rendered(frame.turn_id);
              webSocketTurns.ended(frame.turn_id);
            });
            return true;
          },
          webSocketTurns,
          onWebSocketTurnSent: (turnId: string, eventName: string) =>
            webSocketTurns.opened(turnId, eventName),
        }
      : {}),
  });
}

interface Pair {
  chat: unknown;
  webSocket: WebSocketTurnFrame;
  appended: ChatHistoryEntry[];
}

async function runAll(env: BusEnvelope): Promise<Pair> {
  script.events = [completedEvent({ speech_text: "" })];
  await callerFor("chat_completions").call(turnOf(env, 7));
  const chat = script.spy.mock.calls[0]![1].messages;

  await callerFor("websocket").call(turnOf(env, 7));

  return { chat, webSocket: frames[0]!, appended };
}

describe("backend_caller — one turn input across the chat transports", () => {
  it("sends the same observation block and text with images before text on every transport", async () => {
    const env: BusEnvelope = {
      ...userEnv("look at this"),
      payload: { text: "look at this", images: ["data:image/png;base64,BBB"] },
    };

    const { chat, webSocket } = await runAll(env);

    // One literal; the request wire must carry this same string.
    const framed = webSocket.client_context;
    expect(framed).toBe(
      [
        "<observation>",
        "time: 2024-05-29T16:26:40+00:00 (UTC)",
        "trigger: user message",
        "</observation>",
      ].join("\n"),
    );

    expect(chat).toEqual([
      { role: "user", content: "earlier question" },
      {
        role: "user",
        content: [
          { type: "image_url", image_url: { url: "data:image/png;base64,BBB" } },
          { type: "text", text: `${framed}\n\nlook at this` },
        ],
      },
    ]);

    expect(webSocket).toEqual({
      turn_id: "7",
      client_context: framed,
      text: "look at this",
      images: ["data:image/png;base64,BBB"],
    });
  });

  it("sends the observation block alone on the request transports and an empty text on WebSocket", async () => {
    const env: BusEnvelope = {
      seq_id: 8,
      source: "timer_scheduler",
      event_name: "schedule.morning",
      ts: NOW,
      payload: {},
    };

    const { chat, webSocket, appended } = await runAll(env);

    const framed = webSocket.client_context;
    expect(framed).toBe(
      [
        "<observation>",
        "time: 2024-05-29T16:26:40+00:00 (UTC)",
        "trigger: schedule",
        "</observation>",
      ].join("\n"),
    );

    expect(chat).toEqual([
      { role: "user", content: "earlier question" },
      { role: "user", content: framed },
    ]);

    expect(webSocket).toEqual({ turn_id: "7", client_context: framed, text: "" });

    expect(appended).toEqual([]);
  });

  it("sends the noticed trigger headline the same on both transports", async () => {
    const env: BusEnvelope = {
      seq_id: 9,
      source: "noticing",
      event_name: "proactive.noticed",
      ts: NOW,
      payload: {
        reason: "stuck",
        label: "Stuck",
        applies: "The same error comes back.",
        moment: "settle",
        window: { app: "Safari", title: "Error 500" },
        earlier: { app: "Safari", title: "Error 500", day: "2026-12-20" },
      },
    };

    const { chat, webSocket } = await runAll(env);

    const framed = webSocket.client_context;
    expect(framed).toBe(
      [
        "<observation>",
        "time: 2024-05-29T16:26:40+00:00 (UTC)",
        'trigger: noticed; Stuck: The same error comes back.; now: "Safari" — "Error 500"; earlier: "Safari" — "Error 500" (2026-12-20)',
        "</observation>",
      ].join("\n"),
    );
    expect(chat).toEqual([
      { role: "user", content: "earlier question" },
      { role: "user", content: framed },
    ]);
    expect(webSocket).toEqual({ turn_id: "7", client_context: framed, text: "" });
  });
});
