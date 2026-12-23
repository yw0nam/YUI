/**
 * websocket-client.test.ts — the one WebSocket `chat_api: "websocket"` runs on.
 *
 * Covers the handshake, the reconnect schedule, the outbound frames and the inbound dispatch
 * described in docs/reference/websocket-transport.md.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VoiceSchema } from "../../../contract";
import type { Logger } from "../../../logger";
import type { NoticingSettings } from "../../../settings/noticing/noticing-settings";
import type { ClientToolDefinition } from "../tools/client-tools";
import { createRateRelationTool } from "../tools/relation";
import { createActivityApi } from "../tools/run/activity-api";
import { stubYuiRunPorts } from "../tools/run/yui-run-test-ports";
import { createYuiRunTool } from "../tools/run/yui-run-tool";
import {
  createWebSocketClient,
  WEBSOCKET_FRAME_MAX_BYTES,
  type WebSocketClient,
  type WebSocketVocabulary,
  webSocketClientUrl,
  webSocketVocabularyOf,
} from "./websocket-client";
import type {
  AnswerFrame,
  ReasoningFrame,
  RenderFrame,
  WebSocketTurnFrame,
} from "./websocket-frames";

interface Frame {
  type: string;
  [key: string]: unknown;
}

/** Stand-in for the browser WebSocket: every instance stays reachable so a test can drive it. */
class FakeSocket {
  static instances: FakeSocket[] = [];
  static last(): FakeSocket {
    const s = FakeSocket.instances.at(-1);
    if (!s) throw new Error("no socket was opened");
    return s;
  }

  static deferClose = false;

  readonly sent: string[] = [];
  closedWith: number | null = null;
  pendingClose: (() => void) | null = null;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;

  readonly url: string;

  constructor(url: string) {
    this.url = url;
    FakeSocket.instances.push(this);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code = 1000): void {
    if (this.closedWith !== null) return;
    this.closedWith = code;
    // A real WebSocket fires onclose on a later task. Deferring it here lets a test place that
    // event after the socket that replaced this one is already open.
    if (FakeSocket.deferClose) this.pendingClose = () => this.onclose?.({ code });
    else this.onclose?.({ code });
  }

  /** Delivers a close deferred by `deferClose`. */
  settleClose(): void {
    const pending = this.pendingClose;
    this.pendingClose = null;
    pending?.();
  }

  /** The server accepted the connection. */
  accept(): void {
    this.onopen?.();
  }

  /** The server pushed one frame. */
  push(frame: unknown): void {
    this.onmessage?.({ data: typeof frame === "string" ? frame : JSON.stringify(frame) });
  }

  /** The server (or the network) dropped the connection. */
  drop(code = 1006): void {
    if (this.closedWith !== null) return;
    this.closedWith = code;
    this.onclose?.({ code });
  }

  frames(): Frame[] {
    return this.sent.map((s) => JSON.parse(s) as Frame);
  }
}

const VOICE_SCHEMA: VoiceSchema = {
  type: "object",
  properties: {
    tags: {
      type: "array",
      description: "voice tags",
      items: { type: "string", enum: ["😆", "👂"] },
      maxItems: 4,
    },
  },
  required: [],
  additionalProperties: false,
};

const OTHER_VOICE_SCHEMA: VoiceSchema = {
  type: "object",
  properties: {
    instructions: { type: "string", description: "how to speak", maxLength: 200 },
  },
  required: ["instructions"],
  additionalProperties: false,
};

const VOCAB: WebSocketVocabulary = {
  emotion_ids: ["neutral", "happy"],
  motion_ids: ["idle"],
  motion_hold: null,
  voice_schema: VOICE_SCHEMA,
  voice_spec_id: "3fa9c1",
};

let logger: Logger;
let vocabulary: WebSocketVocabulary;
let chatBaseUrl: string;
let socket: WebSocketClient;

function makeLogger(): Logger {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

function build(
  overrides: Partial<Parameters<typeof createWebSocketClient>[0]> = {},
): WebSocketClient {
  return createWebSocketClient({
    chatBaseUrl: () => chatBaseUrl,
    chatId: () => "yui-3f9a2c1d",
    getKey: async () => "secret-key",
    vocabulary: () => vocabulary,
    tools: () => [],
    version: () => "0.8.2",
    WebSocketImpl: FakeSocket as unknown as typeof WebSocket,
    logger,
    ...overrides,
  });
}

/** Connects and completes the handshake, leaving the socket ready. */
async function connected(overrides?: Partial<Parameters<typeof createWebSocketClient>[0]>) {
  socket = build(overrides);
  socket.connect();
  await vi.advanceTimersByTimeAsync(0);
  FakeSocket.last().accept();
  FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d" });
  return socket;
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.instances = [];
  FakeSocket.deferClose = false;
  logger = makeLogger();
  vocabulary = { ...VOCAB };
  chatBaseUrl = "http://localhost:8646";
});

afterEach(() => {
  socket?.dispose();
  vi.useRealTimers();
});

describe("webSocketClientUrl", () => {
  it("gives wss://host:8646/ws for an https base", () => {
    expect(webSocketClientUrl("https://host:8646")).toBe("wss://host:8646/ws");
  });

  it("gives ws://…/ws for an http base and keeps the base path", () => {
    expect(webSocketClientUrl("http://localhost:8643/v1")).toBe("ws://localhost:8643/v1/ws");
  });

  it("collapses trailing slashes on the base", () => {
    expect(webSocketClientUrl("http://localhost:8646//")).toBe("ws://localhost:8646/ws");
  });
});

describe("createWebSocketClient — handshake", () => {
  it("opens the socket at the /ws URL and sends hello first", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);

    expect(FakeSocket.last().url).toBe("ws://localhost:8646/ws");
    FakeSocket.last().accept();

    expect(FakeSocket.last().frames()).toEqual([
      {
        type: "hello",
        version: "0.8.2",
        key: "secret-key",
        chat_id: "yui-3f9a2c1d",
        accepts: ["error", "ask", "ask_end", "command_reply"],
        vocabulary: VOCAB,
      },
    ]);
  });

  it("carries the voice schema and id on hello and one changed vocabulary frame", async () => {
    vocabulary = webSocketVocabularyOf({
      emotionIds: ["neutral", "happy"],
      motionIds: ["idle"],
      motionHold: null,
      voice: { schema: VOICE_SCHEMA, id: "3fa9c1" },
    });
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();

    expect(FakeSocket.last().frames()[0]).toEqual({
      type: "hello",
      version: "0.8.2",
      key: "secret-key",
      chat_id: "yui-3f9a2c1d",
      accepts: ["error", "ask", "ask_end", "command_reply"],
      vocabulary: VOCAB,
    });
    FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d" });

    vocabulary = webSocketVocabularyOf({
      emotionIds: ["neutral", "happy"],
      motionIds: ["idle"],
      motionHold: null,
      voice: { schema: OTHER_VOICE_SCHEMA, id: "b0c1d2" },
    });
    socket.sendVocabulary();
    socket.sendVocabulary();

    expect(FakeSocket.last().frames().at(-1)).toEqual({
      type: "vocabulary",
      vocabulary: { ...VOCAB, voice_schema: OTHER_VOICE_SCHEMA, voice_spec_id: "b0c1d2" },
    });
    expect(
      FakeSocket.last()
        .frames()
        .map((f) => f.type),
    ).toEqual(["hello", "vocabulary"]);
  });

  it("hands a render and a speech cue's voice and voice_spec_id to subscribers unchanged", async () => {
    await connected();
    const cue = { emotion_id: "happy", voice: { tags: ["👂"] }, voice_spec_id: "3fa9c1" };
    const render = {
      type: "render",
      turn_id: "7",
      source: "hermes",
      segments: [{ cues: [cue], speech: "All green." }],
    };
    const speech = {
      type: "speech",
      turn_id: "7",
      segments: [{ cues: [cue], speech: "All green." }],
    };
    const renders: unknown[] = [];
    const speeches: unknown[] = [];
    socket.onRender((frame) => renders.push(frame));
    socket.onSpeech((frame) => speeches.push(frame));
    FakeSocket.last().push(render);
    FakeSocket.last().push(speech);

    expect(renders).toEqual([render]);
    expect(speeches).toEqual([speech]);
  });

  it("reports ready once the backend answers, and logs ws_open and ws_ready", async () => {
    await connected();

    expect(socket.getState()).toEqual({
      kind: "ready",
      chat_id: "yui-3f9a2c1d",
      base_url: "http://localhost:8646",
    });
    expect(logger.info).toHaveBeenCalledWith("ws_open", { url: "ws://localhost:8646/ws" });
    expect(logger.info).toHaveBeenCalledWith("ws_ready", { chat_id: "yui-3f9a2c1d" });
  });

  it("names the app's release in hello", async () => {
    socket = build({ version: () => "0.8.2" });
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();

    expect(FakeSocket.last().frames()[0]).toMatchObject({ type: "hello", version: "0.8.2" });
  });

  it("publishes the release a ready names as backend_version, and none when a later ready names none", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();
    FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d", version: "0.8.1" });

    expect(socket.getState()).toEqual({
      kind: "ready",
      chat_id: "yui-3f9a2c1d",
      base_url: "http://localhost:8646",
      backend_version: "0.8.1",
    });

    FakeSocket.last().drop();
    await vi.advanceTimersByTimeAsync(1_000);
    FakeSocket.last().accept();
    FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d" });

    expect(socket.getState()).not.toHaveProperty("backend_version");
  });

  it("is connecting between connect() and ready", async () => {
    socket = build();
    socket.connect();
    expect(socket.getState()).toEqual({ kind: "connecting" });
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();
    expect(socket.getState()).toEqual({ kind: "connecting" });
  });

  it("closes and reconnects when ready does not arrive within 10 s", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();

    await vi.advanceTimersByTimeAsync(9_999);
    expect(FakeSocket.last().closedWith).toBeNull();

    await vi.advanceTimersByTimeAsync(1);
    expect(FakeSocket.instances[0]!.closedWith).toBe(1000);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(FakeSocket.instances).toHaveLength(2);
  });

  it("reads the chat endpoint again on every attempt, so an edited URL lands on the next one", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeSocket.last().url).toBe("ws://localhost:8646/ws");

    chatBaseUrl = "https://agent.example:9000";
    FakeSocket.last().drop();
    await vi.advanceTimersByTimeAsync(1_000);

    expect(FakeSocket.last().url).toBe("wss://agent.example:9000/ws");
  });

  it("names in ready the chat address its socket opened on, not one edited since", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    chatBaseUrl = "https://agent.example:9000";
    FakeSocket.last().accept();
    FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d" });

    expect(socket.getState()).toEqual({
      kind: "ready",
      chat_id: "yui-3f9a2c1d",
      base_url: "http://localhost:8646",
    });
  });

  it("notifies state subscribers on every transition", async () => {
    const seen: unknown[] = [];
    socket = build();
    socket.onState((s) => seen.push(s));
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();
    FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d" });

    expect(seen).toEqual([
      { kind: "connecting" },
      { kind: "ready", chat_id: "yui-3f9a2c1d", base_url: "http://localhost:8646" },
    ]);
  });

  it("logs ws_state with the state's own fields once per transition", async () => {
    await connected();
    FakeSocket.last().drop(1006);
    await vi.advanceTimersByTimeAsync(1_000);
    FakeSocket.last().accept();
    FakeSocket.last().drop(4401);

    const states = vi
      .mocked(logger.info)
      .mock.calls.filter(([event]) => event === "ws_state")
      .map(([, fields]) => fields);
    expect(states).toEqual([
      { kind: "connecting" },
      { kind: "ready", chat_id: "yui-3f9a2c1d", base_url: "http://localhost:8646" },
      { kind: "reconnecting", delay_ms: 1_000 },
      { kind: "connecting" },
      { kind: "failed", code: 4401 },
    ]);
  });
});

describe("createWebSocketClient — reconnect", () => {
  it("waits 1 s, then doubles up to a 30 s cap", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);

    const delays: number[] = [];
    for (let i = 0; i < 7; i++) {
      FakeSocket.last().drop();
      const state = socket.getState();
      if (state.kind === "reconnecting") delays.push(state.delay_ms);
      await vi.advanceTimersByTimeAsync(state.kind === "reconnecting" ? state.delay_ms : 0);
    }

    expect(delays).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]);
  });

  it("logs ws_close with the code and ws_reconnect with the delay", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().drop(1006);

    expect(logger.info).toHaveBeenCalledWith("ws_close", { code: 1006 });
    expect(logger.info).toHaveBeenCalledWith("ws_reconnect", { delay_ms: 1_000 });
  });

  it("resets the delay to 1 s after a ready", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().drop();
    await vi.advanceTimersByTimeAsync(1_000);
    FakeSocket.last().drop();
    await vi.advanceTimersByTimeAsync(2_000);

    FakeSocket.last().accept();
    FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d" });
    FakeSocket.last().drop();

    expect(socket.getState()).toEqual({ kind: "reconnecting", delay_ms: 1_000 });
  });

  it("stops retrying after a wrong-key close", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();
    FakeSocket.last().drop(4401);

    expect(socket.getState()).toEqual({ kind: "failed", code: 4401 });

    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it("sends no second hello while the key stands rejected", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();
    const rejected = FakeSocket.last();
    rejected.drop(4401);

    await vi.advanceTimersByTimeAsync(60_000);

    expect(rejected.sent).toHaveLength(1);
    expect(FakeSocket.instances.flatMap((s) => s.sent)).toHaveLength(1);
  });

  it("opens again when a settings change reopens it", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();
    FakeSocket.last().drop(4401);

    socket.disconnect();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);

    expect(FakeSocket.instances).toHaveLength(2);
    expect(socket.getState()).toEqual({ kind: "connecting" });
  });

  it("clears the wrong-key state once the backend accepts the key", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();
    FakeSocket.last().drop(4401);

    socket.reconnectNow();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();
    FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d" });

    expect(socket.getState()).toEqual({
      kind: "ready",
      chat_id: "yui-3f9a2c1d",
      base_url: "http://localhost:8646",
    });
  });

  it("dispose() closes the socket and stops reconnecting", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();
    socket.dispose();

    expect(FakeSocket.last().closedWith).toBe(1000);
    expect(socket.getState()).toEqual({ kind: "disconnected" });

    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeSocket.instances).toHaveLength(1);
  });
});

describe("createWebSocketClient — reconnectNow", () => {
  it("opens at once from the wrong-key state", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();
    FakeSocket.last().drop(4401);

    socket.reconnectNow();
    await vi.advanceTimersByTimeAsync(0);

    expect(FakeSocket.instances).toHaveLength(2);
    expect(socket.getState()).toEqual({ kind: "connecting" });
  });

  it("carries the key as it stands when it opens", async () => {
    let key = "old-key";
    socket = build({ getKey: async () => key });
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();
    FakeSocket.last().drop(4401);

    key = "new-key";
    socket.reconnectNow();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();

    expect(JSON.parse(FakeSocket.last().sent[0]!).key).toBe("new-key");
  });

  it("skips the wait a backoff had already armed", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().drop(1006);
    expect(socket.getState()).toEqual({ kind: "reconnecting", delay_ms: 1_000 });

    socket.reconnectNow();
    await vi.advanceTimersByTimeAsync(0);

    expect(FakeSocket.instances).toHaveLength(2);
    expect(socket.getState()).toEqual({ kind: "connecting" });
  });

  it("leaves no armed timer behind, so the skipped wait opens nothing later", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().drop(1006);

    socket.reconnectNow();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(FakeSocket.instances).toHaveLength(2);
  });

  it("opens one socket when it is asked twice before the key resolves", async () => {
    let releaseKey!: (key: string) => void;
    const pendingKey = new Promise<string>((resolve) => {
      releaseKey = resolve;
    });
    socket = build({ getKey: () => pendingKey });
    socket.connect();

    socket.reconnectNow();
    socket.reconnectNow();
    releaseKey("secret-key");
    await vi.advanceTimersByTimeAsync(0);

    expect(FakeSocket.instances).toHaveLength(1);
  });

  it("does nothing while the socket is already up", async () => {
    await connected();

    socket.reconnectNow();
    await vi.advanceTimersByTimeAsync(0);

    expect(FakeSocket.instances).toHaveLength(1);
    expect(socket.getState()).toEqual({
      kind: "ready",
      chat_id: "yui-3f9a2c1d",
      base_url: "http://localhost:8646",
    });
  });

  it("does nothing once disconnected", async () => {
    await connected();
    socket.disconnect();

    socket.reconnectNow();
    await vi.advanceTimersByTimeAsync(0);

    expect(FakeSocket.instances).toHaveLength(1);
    expect(socket.getState()).toEqual({ kind: "disconnected" });
  });
});

describe("createWebSocketClient — refusing to open", () => {
  it("stays disconnected when no chat endpoint is configured", async () => {
    chatBaseUrl = "";
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);

    expect(FakeSocket.instances).toEqual([]);
    expect(socket.getState()).toEqual({ kind: "disconnected" });
    expect(logger.warn).toHaveBeenCalledWith("ws_not_configured", expect.anything());
  });

  it("treats a whitespace-only chat endpoint as none at all", async () => {
    chatBaseUrl = "   ";
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);

    expect(FakeSocket.instances).toEqual([]);
    expect(socket.getState()).toEqual({ kind: "disconnected" });
  });

  it("schedules a retry when the WebSocket constructor throws", async () => {
    class ThrowingSocket {
      constructor() {
        throw new Error("insecure connection");
      }
    }
    socket = build({ WebSocketImpl: ThrowingSocket as unknown as typeof WebSocket });
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);

    expect(socket.getState()).toEqual({ kind: "reconnecting", delay_ms: 1_000 });
    expect(logger.warn).toHaveBeenCalledWith("ws_open_failed", expect.anything());
  });

  it("schedules a retry when the key cannot be resolved", async () => {
    socket = build({
      getKey: async () => {
        throw new Error("keychain locked");
      },
    });
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);

    expect(FakeSocket.instances).toEqual([]);
    expect(socket.getState()).toEqual({ kind: "reconnecting", delay_ms: 1_000 });
  });

  it("retries after a failed attempt on the same doubling schedule", async () => {
    class ThrowingSocket {
      constructor() {
        throw new Error("insecure connection");
      }
    }
    socket = build({ WebSocketImpl: ThrowingSocket as unknown as typeof WebSocket });
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(socket.getState()).toEqual({ kind: "reconnecting", delay_ms: 2_000 });
  });
});

describe("createWebSocketClient — disconnect", () => {
  it("closes the open socket and stays down", async () => {
    await connected();
    socket.disconnect();

    expect(FakeSocket.last().closedWith).toBe(1000);
    expect(socket.getState()).toEqual({ kind: "disconnected" });

    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it("cancels a reconnect already waiting", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().drop();
    expect(socket.getState()).toEqual({ kind: "reconnecting", delay_ms: 1_000 });

    socket.disconnect();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(FakeSocket.instances).toHaveLength(1);
    expect(socket.getState()).toEqual({ kind: "disconnected" });
  });

  it("refuses turns once disconnected", async () => {
    await connected();
    socket.disconnect();

    expect(socket.sendTurn({ turn_id: "7", client_context: "", text: "hi" })).toBe(false);
  });

  it("opens again on a later connect, with the endpoint as it stands then", async () => {
    await connected();
    socket.disconnect();

    chatBaseUrl = "https://agent.example:9000";
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);

    expect(FakeSocket.instances).toHaveLength(2);
    expect(FakeSocket.last().url).toBe("wss://agent.example:9000/ws");
  });

  it("keeps the socket a reopen just opened when the old one closes a task later", async () => {
    FakeSocket.deferClose = true;
    await connected();
    const abandoned = FakeSocket.last();

    socket.disconnect();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    const fresh = FakeSocket.last();
    expect(fresh).not.toBe(abandoned);
    fresh.accept();
    fresh.push({ type: "ready", chat_id: "yui-3f9a2c1d" });

    // The close of the socket left behind by the reopen lands only now.
    abandoned.settleClose();

    expect(socket.getState()).toEqual({
      kind: "ready",
      chat_id: "yui-3f9a2c1d",
      base_url: "http://localhost:8646",
    });
    expect(socket.sendTurn({ turn_id: "7", client_context: "", text: "hi" })).toBe(true);
    expect(fresh.frames().at(-1)).toMatchObject({ type: "turn" });

    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeSocket.instances).toHaveLength(2);
  });

  it("leaves the new handshake's deadline running when the old socket closes late", async () => {
    FakeSocket.deferClose = true;
    await connected();
    const abandoned = FakeSocket.last();

    socket.disconnect();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();
    abandoned.settleClose();

    // The replacement never hears a ready, so its own deadline must still close it.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(FakeSocket.instances[1]!.closedWith).toBe(1000);
  });

  it("ignores a late open from a socket the reopen left behind", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    const abandoned = FakeSocket.last();

    socket.disconnect();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    abandoned.accept();

    expect(abandoned.sent).toEqual([]);
  });

  it("is inert when nothing is open", () => {
    socket = build();
    expect(() => socket.disconnect()).not.toThrow();
    expect(socket.getState()).toEqual({ kind: "disconnected" });
  });

  it("opens one socket when a disconnect and a connect race the key lookup", async () => {
    let releaseKey!: (key: string) => void;
    const pendingKey = new Promise<string>((resolve) => {
      releaseKey = resolve;
    });
    socket = build({ getKey: () => pendingKey });
    socket.connect();
    socket.disconnect();
    socket.connect();
    releaseKey("secret-key");
    await vi.advanceTimersByTimeAsync(0);

    expect(FakeSocket.instances).toHaveLength(1);

    FakeSocket.last().accept();
    FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d" });
    expect(socket.getState()).toEqual({
      kind: "ready",
      chat_id: "yui-3f9a2c1d",
      base_url: "http://localhost:8646",
    });
  });

  it("opens with the key the reconnecting window asked for, not the one already in flight", async () => {
    const keys = ["old", "new"];
    const getKey = vi.fn(async () => keys.shift());
    let releaseKey!: () => void;
    const held = new Promise<void>((resolve) => {
      releaseKey = resolve;
    });
    socket = build({
      getKey: async () => {
        const key = await getKey();
        if (key === "old") await held;
        return key;
      },
    });
    socket.connect();
    socket.disconnect();
    socket.connect();
    releaseKey();
    await vi.advanceTimersByTimeAsync(0);

    expect(FakeSocket.instances).toHaveLength(1);

    FakeSocket.last().accept();
    expect(FakeSocket.last().frames()[0]!.key).toBe("new");
  });

  it("ignores a second connect while one is already in flight", async () => {
    socket = build();
    socket.connect();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);

    expect(FakeSocket.instances).toHaveLength(1);
  });
});

describe("createWebSocketClient — outbound frames", () => {
  it("sends a turn frame once ready", async () => {
    await connected();
    expect(
      socket.sendTurn({
        turn_id: "7",
        client_context: "<client_context>\nx\n</client_context>",
        text: "hi",
      }),
    ).toBe(true);

    expect(FakeSocket.last().frames().at(-1)).toEqual({
      type: "turn",
      turn_id: "7",
      client_context: "<client_context>\nx\n</client_context>",
      text: "hi",
    });
  });

  it("refuses a turn before ready and sends nothing", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();

    expect(socket.sendTurn({ turn_id: "7", client_context: "", text: "hi" })).toBe(false);
    expect(
      FakeSocket.last()
        .frames()
        .map((f) => f.type),
    ).toEqual(["hello"]);
  });

  it("sends a reset frame once ready and refuses one before", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sendReset()).toBe(false);

    FakeSocket.last().accept();
    FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d" });
    expect(socket.sendReset()).toBe(true);
    expect(FakeSocket.last().frames().at(-1)).toEqual({ type: "reset" });
  });

  it("tells its reset listeners once a reset frame goes out, and not for a refused one", async () => {
    socket = build();
    const onReset = vi.fn();
    socket.onReset(onReset);
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    socket.sendReset();
    expect(onReset).not.toHaveBeenCalled();

    FakeSocket.last().accept();
    FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d" });
    socket.sendReset();
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it("sends a stop frame with the stopped turn ids once ready and refuses one before", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sendStop(["7", "8"])).toBe(false);

    FakeSocket.last().accept();
    FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d" });
    expect(socket.sendStop(["7", "8"])).toBe(true);
    expect(FakeSocket.last().frames().at(-1)).toEqual({ type: "stop", turn_ids: ["7", "8"] });
  });

  it("sends a vocabulary frame when the renderable set changed", async () => {
    await connected();
    vocabulary = { ...VOCAB, motion_ids: ["idle", "dance"] };
    socket.sendVocabulary();

    expect(FakeSocket.last().frames().at(-1)).toEqual({
      type: "vocabulary",
      vocabulary: { ...VOCAB, motion_ids: ["idle", "dance"] },
    });
  });

  it("sends nothing when the vocabulary is unchanged", async () => {
    await connected();
    socket.sendVocabulary();
    expect(
      FakeSocket.last()
        .frames()
        .map((f) => f.type),
    ).toEqual(["hello"]);
  });

  it("sends a vocabulary that changed while the handshake was still in flight", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();

    vocabulary = { ...VOCAB, motion_ids: ["idle", "dance"] };
    FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d" });

    expect(FakeSocket.last().frames().at(-1)).toEqual({
      type: "vocabulary",
      vocabulary: { ...VOCAB, motion_ids: ["idle", "dance"] },
    });
  });

  it("sends no vocabulary frame on a ready whose hello already carried it", async () => {
    await connected();
    expect(
      FakeSocket.last()
        .frames()
        .map((f) => f.type),
    ).toEqual(["hello"]);
  });

  it("carries the vocabulary current at reconnect time in the new hello", async () => {
    await connected();
    vocabulary = { ...VOCAB, emotion_ids: ["neutral"] };
    FakeSocket.last().drop();
    await vi.advanceTimersByTimeAsync(1_000);
    FakeSocket.last().accept();

    expect(FakeSocket.last().frames()[0]).toMatchObject({
      type: "hello",
      vocabulary: { ...VOCAB, emotion_ids: ["neutral"] },
    });
  });

  // The declared set is identical in every switch state: the switch gates execution, not the
  // declaration, so hello.tools reads the same after the switch flips.
  it("carries hello.tools unchanged after the screenshot switch flips between connections", async () => {
    let enabled = true;
    const tools = () =>
      [
        createRateRelationTool({
          store: { rate: vi.fn() },
          targets: () => [],
          enabled: () => enabled,
        }),
      ].map((tool) => tool.definition);

    await connected({ tools });
    const first = FakeSocket.last().frames()[0];
    enabled = false;
    FakeSocket.last().drop();
    await vi.advanceTimersByTimeAsync(1_000);
    FakeSocket.last().accept();
    const second = FakeSocket.last().frames()[0];

    expect(first).toMatchObject({ type: "hello" });
    expect(second.tools).toEqual(first.tools);
    expect(
      (second.tools as Array<{ function: { name: string } }>).map((d) => d.function.name),
    ).toContain("rate_relation");
  });

  it("drops an outbound frame over the size cap instead of sending it", async () => {
    await connected();
    const huge = "x".repeat(WEBSOCKET_FRAME_MAX_BYTES);

    expect(socket.sendTurn({ turn_id: "7", client_context: huge, text: "" })).toBe(false);
    expect(
      FakeSocket.last()
        .frames()
        .map((f) => f.type),
    ).toEqual(["hello"]);
    expect(logger.warn).toHaveBeenCalledWith(
      "frame_oversize",
      expect.objectContaining({ type: "turn" }),
    );
  });
});

describe("createWebSocketClient — turn images", () => {
  const utf8 = (text: string): number => new TextEncoder().encode(text).length;

  /** A `turn` whose frame on the wire is exactly `bytes` UTF-8 bytes long. */
  function turnOfBytes(bytes: number): WebSocketTurnFrame {
    const frame = JSON.stringify({ type: "turn", turn_id: "7", client_context: "", text: "" });
    return { turn_id: "7", client_context: "", text: "x".repeat(bytes - utf8(frame)) };
  }

  async function readyWith(maxTurnBytes: number | undefined): Promise<void> {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();
    FakeSocket.last().push({
      type: "ready",
      chat_id: "yui-3f9a2c1d",
      ...(maxTurnBytes === undefined ? {} : { max_turn_bytes: maxTurnBytes }),
    });
  }

  it("sizes turns by the stated max_turn_bytes", async () => {
    await readyWith(1024);

    // The room is the stated size minus the frame serialized with an empty images array.
    const frame = JSON.stringify({
      type: "turn",
      turn_id: "7",
      client_context: "",
      text: "",
      images: [],
    });
    expect(socket.imageRoom({ turn_id: "7", client_context: "", text: "" })).toBe(
      1024 - utf8(frame),
    );
    expect(socket.sendTurn(turnOfBytes(1024))).toBe(true);
    expect(socket.sendTurn(turnOfBytes(1025))).toBe(false);
    expect(
      FakeSocket.last()
        .frames()
        .map((f) => f.type),
    ).toEqual(["hello", "turn"]);
    expect(logger.warn).toHaveBeenCalledWith(
      "frame_oversize",
      expect.objectContaining({ type: "turn" }),
    );
  });

  it.each([
    [1024, 1024],
    [undefined, 262_144],
  ])("states a turn frame's size against the stated size %s, else 256 KiB", async (stated, cap) => {
    await readyWith(stated);

    expect(socket.turnSize(turnOfBytes(1000))).toEqual({ bytes: 1000, cap });
  });

  it("still caps every other frame at 256 KiB", async () => {
    await readyWith(1024);

    expect(socket.sendStop(["x".repeat(WEBSOCKET_FRAME_MAX_BYTES)])).toBe(false);
    expect(
      FakeSocket.last()
        .frames()
        .map((f) => f.type),
    ).toEqual(["hello"]);
    expect(logger.warn).toHaveBeenCalledWith(
      "frame_oversize",
      expect.objectContaining({ type: "stop" }),
    );
  });

  it("sends a turn without its images when no size was stated", async () => {
    await readyWith(undefined);

    expect(socket.imageRoom({ turn_id: "7", client_context: "", text: "" })).toBeUndefined();
    expect(
      socket.sendTurn({
        turn_id: "7",
        client_context: "",
        text: "hi",
        images: ["data:image/png;base64,AAA"],
      }),
    ).toBe(true);
    expect(FakeSocket.last().frames().at(-1)).toEqual({
      type: "turn",
      turn_id: "7",
      client_context: "",
      text: "hi",
    });
    expect(logger.warn).toHaveBeenCalledWith("images_unsupported", { turn_id: "7", count: 1 });
  });

  it("forgets the stated size once the socket closes and a later ready states none", async () => {
    await readyWith(1024);

    FakeSocket.last().drop();
    await vi.advanceTimersByTimeAsync(1_000);
    FakeSocket.last().accept();
    FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d" });

    expect(socket.imageRoom({ turn_id: "7", client_context: "", text: "" })).toBeUndefined();
  });
});

describe("createWebSocketClient — inbound frames", () => {
  const RENDER = {
    type: "render",
    turn_id: "7",
    source: "hermes",
    segments: [
      { cues: [{ emotion_id: "happy" }], speech: "All green." },
      { cues: [], speech: "Want the list?" },
    ],
  };

  it("hands a render frame to every subscriber", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onRender((frame) => seen.push(frame));
    FakeSocket.last().push(RENDER);

    expect(seen).toEqual([RENDER]);
  });

  it("stops delivering after the subscription is dropped", async () => {
    await connected();
    const seen: unknown[] = [];
    const off = socket.onRender((frame) => seen.push(frame));
    off();
    FakeSocket.last().push(RENDER);

    expect(seen).toEqual([]);
  });

  it("hands a delegations frame's items to every subscriber", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onDelegations((items) => seen.push(items));
    const items = [{ id: "d-1", title: "Sort the list", started_at: 1, state: "running" }];
    FakeSocket.last().push({ type: "delegations", items });

    expect(seen).toEqual([items]);
  });

  it("ignores a frame that is not JSON", async () => {
    await connected();
    socket.onRender(() => {
      throw new Error("must not fire");
    });
    expect(() => FakeSocket.last().push("not json")).not.toThrow();
    expect(logger.warn).toHaveBeenCalledWith("frame_parse_failed", expect.anything());
  });

  it("ignores a frame over the size cap", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onRender((frame) => seen.push(frame));
    FakeSocket.last().push(
      JSON.stringify({ ...RENDER, source: "x".repeat(WEBSOCKET_FRAME_MAX_BYTES) }),
    );

    expect(seen).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith("frame_oversize", expect.anything());
  });

  it("ignores a render frame whose segments are missing", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onRender((frame) => seen.push(frame));
    FakeSocket.last().push({ type: "render", turn_id: "7", source: "hermes" });

    expect(seen).toEqual([]);
  });

  it("ignores a render frame whose turn_id is not a string", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onRender((frame) => seen.push(frame));
    FakeSocket.last().push({ ...RENDER, turn_id: 7 });

    expect(seen).toEqual([]);
  });

  it("drops a render frame whose turn_id is null", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onRender((frame) => seen.push(frame));
    const frame: Record<string, unknown> = { ...RENDER };
    frame.turn_id = null;
    FakeSocket.last().push(frame);

    expect(seen).toEqual([]);
  });

  it("ignores a render frame carrying a segment that is not an object", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onRender((frame) => seen.push(frame));
    FakeSocket.last().push({ ...RENDER, segments: [null] });

    expect(seen).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith("frame_malformed", {
      type: "render",
      field: "segments",
    });
  });

  it.each([
    ["not a list", { cues: 5 }],
    ["a list holding a list", { cues: [[]] }],
  ])("ignores a render frame whose cues are %s", async (_label, segment) => {
    await connected();
    const seen: unknown[] = [];
    socket.onRender((frame) => seen.push(frame));
    FakeSocket.last().push({ ...RENDER, segments: [segment] });

    expect(seen).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith("frame_malformed", {
      type: "render",
      field: "segments",
    });
  });

  it("a throwing subscriber is logged and the others still run", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onRender(() => {
      throw new Error("the stage is on fire");
    });
    socket.onRender((frame) => seen.push(frame));
    FakeSocket.last().push(RENDER);

    expect(seen).toEqual([RENDER]);
    expect(logger.warn).toHaveBeenCalledWith("subscriber_failed", expect.anything());
  });

  it("names the field that made a render frame unreadable", async () => {
    await connected();
    FakeSocket.last().push({ ...RENDER, turn_id: 7 });

    expect(logger.warn).toHaveBeenCalledWith("frame_malformed", {
      type: "render",
      field: "turn_id",
    });
  });

  it("hands a turn_end frame to every subscriber", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onTurnEnd((frame) => seen.push(frame));
    FakeSocket.last().push({ type: "turn_end", turn_id: "7" });

    expect(seen).toEqual([{ type: "turn_end", turn_id: "7" }]);
  });

  it("hands a turn_end frame's usage to its subscribers", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onTurnEnd((frame) => seen.push(frame));
    const usage = { input_tokens: 1200, output_tokens: 80, total_tokens: 1280 };
    FakeSocket.last().push({ type: "turn_end", turn_id: "7", usage });

    expect(seen).toEqual([{ type: "turn_end", turn_id: "7", usage }]);
  });

  it.each([
    ["a missing figure", { input_tokens: 1, output_tokens: 2 }],
    ["a figure that is not a number", { input_tokens: 1, output_tokens: "2", total_tokens: 3 }],
    ["a figure that is null", { input_tokens: 1, output_tokens: null, total_tokens: 3 }],
    ["a usage that is not an object", 1280],
  ])("ends the turn with no usage when it carries %s", async (_name, usage) => {
    await connected();
    const seen: unknown[] = [];
    socket.onTurnEnd((frame) => seen.push(frame));
    FakeSocket.last().push({ type: "turn_end", turn_id: "7", usage });

    expect(seen).toEqual([{ type: "turn_end", turn_id: "7" }]);
  });

  it("drops a turn_end frame whose turn_id is not a string", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onTurnEnd((frame) => seen.push(frame));
    FakeSocket.last().push({ type: "turn_end", turn_id: 5 });

    expect(seen).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith("frame_malformed", {
      type: "turn_end",
      field: "turn_id",
    });
  });

  it("ignores a frame type it does not know", async () => {
    await connected();
    expect(() => FakeSocket.last().push({ type: "weather" })).not.toThrow();
  });

  it("hands a reasoning frame to every subscriber with its turn id", async () => {
    await connected();
    const seen: ReasoningFrame[] = [];
    socket.onReasoning((frame) => seen.push(frame));
    FakeSocket.last().push({
      type: "reasoning",
      turn_id: "1789365854947",
      delta: "The log is the first place to look.",
    });

    expect(seen).toEqual([
      {
        type: "reasoning",
        turn_id: "1789365854947",
        delta: "The log is the first place to look.",
      },
    ]);
  });

  it("stops delivering reasoning after the subscription is dropped", async () => {
    await connected();
    const seen: ReasoningFrame[] = [];
    const off = socket.onReasoning((frame) => seen.push(frame));
    off();
    FakeSocket.last().push({ type: "reasoning", turn_id: "1789365854947", delta: "late" });

    expect(seen).toEqual([]);
  });

  it("warns and drops a reasoning frame whose delta is not a string", async () => {
    await connected();
    const seen: ReasoningFrame[] = [];
    socket.onReasoning((frame) => seen.push(frame));
    FakeSocket.last().push({ type: "reasoning", turn_id: "1789365854947", delta: 5 });

    expect(seen).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith("frame_malformed", { type: "reasoning" });
  });

  it("warns and drops a reasoning frame whose turn_id is not a non-empty string", async () => {
    await connected();
    const seen: ReasoningFrame[] = [];
    socket.onReasoning((frame) => seen.push(frame));
    FakeSocket.last().push({ type: "reasoning", delta: "The log is the first place to look." });

    expect(seen).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith("frame_malformed", {
      type: "reasoning",
      field: "turn_id",
    });
  });

  it("delivers nothing for an empty-string reasoning delta", async () => {
    await connected();
    const seen: ReasoningFrame[] = [];
    socket.onReasoning((frame) => seen.push(frame));
    FakeSocket.last().push({ type: "reasoning", turn_id: "1789365854947", delta: "" });

    expect(seen).toEqual([]);
  });

  it("hands a tool_status frame to every subscriber", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onToolStatus((frame) => seen.push(frame));
    FakeSocket.last().push({
      type: "tool_status",
      turn_id: "7",
      state: "running",
      tool_id: "read_file",
    });

    expect(seen).toEqual([
      { type: "tool_status", turn_id: "7", state: "running", tool_id: "read_file" },
    ]);
  });

  it("hands a frame's call_id and a known kind on, and drops a kind it does not know", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onToolStatus((frame) => seen.push(frame));
    FakeSocket.last().push({
      type: "tool_status",
      turn_id: "7",
      state: "running",
      tool_id: "read_file",
      call_id: "c-1",
      kind: "files",
    });
    FakeSocket.last().push({
      type: "tool_status",
      turn_id: "7",
      state: "done",
      tool_id: "read_file",
      call_id: "c-1",
      kind: "browser",
    });

    expect(seen).toEqual([
      {
        type: "tool_status",
        turn_id: "7",
        state: "running",
        tool_id: "read_file",
        call_id: "c-1",
        kind: "files",
      },
      { type: "tool_status", turn_id: "7", state: "done", tool_id: "read_file", call_id: "c-1" },
    ]);
  });

  it("warns and drops a tool_status frame whose call_id is not a string", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onToolStatus((frame) => seen.push(frame));
    FakeSocket.last().push({
      type: "tool_status",
      turn_id: "7",
      state: "running",
      tool_id: "read_file",
      call_id: 7,
    });

    expect(seen).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith("frame_malformed", {
      type: "tool_status",
      field: "call_id",
    });
  });

  it("warns and drops a tool_status frame whose state is not running or done", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onToolStatus((frame) => seen.push(frame));
    FakeSocket.last().push({
      type: "tool_status",
      turn_id: "7",
      state: "started",
      tool_id: "read_file",
    });

    expect(seen).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith("frame_malformed", {
      type: "tool_status",
      field: "state",
    });
  });

  it("hands an error frame to every subscriber", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onError((frame) => seen.push(frame));
    FakeSocket.last().push({ type: "error", turn_id: "7", message: "rate limit reached" });

    expect(seen).toEqual([{ type: "error", turn_id: "7", message: "rate limit reached" }]);
  });

  it.each([
    ["turn_id", { type: "error", turn_id: 7, message: "boom" }],
    ["message", { type: "error", turn_id: "7", message: { text: "boom" } }],
  ])("warns and drops an error frame whose %s is not a string", async (field, frame) => {
    await connected();
    const seen: unknown[] = [];
    socket.onError((f) => seen.push(f));
    FakeSocket.last().push(frame);

    expect(seen).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith("frame_malformed", { type: "error", field });
  });

  it("carries a render frame's reasoning field through to subscribers", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onRender((frame) => seen.push(frame));
    FakeSocket.last().push({ ...RENDER, reasoning: "thought so" });

    expect(seen).toEqual([{ ...RENDER, reasoning: "thought so" }]);
  });

  it("removes a non-string reasoning field from a render frame before publishing", async () => {
    await connected();
    const seen: RenderFrame[] = [];
    socket.onRender((frame) => seen.push(frame));
    FakeSocket.last().push({ ...RENDER, reasoning: 5 });

    expect(seen).toHaveLength(1);
    expect("reasoning" in seen[0]!).toBe(false);
  });
});

describe("createWebSocketClient — speech frames", () => {
  const SPEECH = {
    type: "speech",
    turn_id: "7",
    segments: [{ cues: [{ emotion_id: "happy" }], speech: "All green." }],
  };

  it("hands a speech frame to every subscriber", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onSpeech((frame) => seen.push(frame));
    socket.onSpeech((frame) => seen.push(frame));
    FakeSocket.last().push(SPEECH);

    expect(seen).toEqual([SPEECH, SPEECH]);
  });

  it("hands a speech frame to no render subscriber", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onRender((frame) => seen.push(frame));
    FakeSocket.last().push(SPEECH);

    expect(seen).toEqual([]);
  });

  it("stops delivering speech after the subscription is dropped", async () => {
    await connected();
    const seen: unknown[] = [];
    const off = socket.onSpeech((frame) => seen.push(frame));
    off();
    FakeSocket.last().push(SPEECH);

    expect(seen).toEqual([]);
  });

  it("drops a speech frame whose turn_id is not a string", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onSpeech((frame) => seen.push(frame));
    FakeSocket.last().push({ ...SPEECH, turn_id: 7 });

    expect(seen).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith("frame_malformed", {
      type: "speech",
      field: "turn_id",
    });
  });

  it.each([
    ["missing", undefined],
    ["holding a segment that is not an object", [null]],
    ["holding cues that are not a list", [{ cues: 5, speech: "Hi." }]],
    ["holding speech that is not text", [{ speech: 5 }]],
  ])("drops a speech frame whose segments are %s", async (_label, segments) => {
    await connected();
    const seen: unknown[] = [];
    socket.onSpeech((frame) => seen.push(frame));
    FakeSocket.last().push({ ...SPEECH, segments });

    expect(seen).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith("frame_malformed", {
      type: "speech",
      field: "segments",
    });
  });
});

describe("webSocketVocabularyOf", () => {
  it("maps the published expression vocabulary to the frame's vocabulary", () => {
    expect(
      webSocketVocabularyOf({
        emotionIds: ["neutral", "happy"],
        motionIds: ["idle"],
        motionHold: null,
        voice: { schema: VOICE_SCHEMA, id: "3fa9c1" },
      }),
    ).toEqual(VOCAB);
  });

  it("carries the published motion hold, null when absent", () => {
    expect(
      webSocketVocabularyOf({
        emotionIds: ["neutral", "happy"],
        motionIds: ["idle"],
        motionHold: "sitting",
        voice: { schema: VOICE_SCHEMA, id: "3fa9c1" },
      }).motion_hold,
    ).toBe("sitting");
    expect(
      webSocketVocabularyOf({
        emotionIds: [],
        motionIds: [],
        motionHold: null,
        voice: null,
      }).motion_hold,
    ).toBeNull();
    expect(webSocketVocabularyOf(undefined).motion_hold).toBeNull();
  });

  it("renders both voice keys null when no vocabulary has been published yet", () => {
    expect(webSocketVocabularyOf(undefined)).toEqual({
      emotion_ids: [],
      motion_ids: [],
      motion_hold: null,
      voice_schema: null,
      voice_spec_id: null,
    });
  });

  it("renders both voice keys null when the provider publishes no voice schema", () => {
    expect(
      webSocketVocabularyOf({ emotionIds: [], motionIds: [], motionHold: null, voice: null }),
    ).toEqual({
      emotion_ids: [],
      motion_ids: [],
      motion_hold: null,
      voice_schema: null,
      voice_spec_id: null,
    });
  });
});

describe("createWebSocketClient — tool calls", () => {
  const LOOK_SCHEMA = {
    type: "function",
    function: {
      name: "look",
      description: "read the body",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  } as const;

  it("carries the declared tools on hello when there are any", async () => {
    await connected({ tools: () => [LOOK_SCHEMA] });

    expect(FakeSocket.instances[0]!.frames()[0]).toMatchObject({
      type: "hello",
      tools: [LOOK_SCHEMA],
    });
  });

  it("sends a tools frame when the declared tools changed, and nothing for the same tools", async () => {
    let declared: ClientToolDefinition[] = [LOOK_SCHEMA];
    await connected({ tools: () => declared });
    const changed = { ...LOOK_SCHEMA, function: { ...LOOK_SCHEMA.function, description: "more" } };
    declared = [changed];

    socket.sendTools();
    socket.sendTools();

    expect(
      FakeSocket.last()
        .frames()
        .map((f) => f.type),
    ).toEqual(["hello", "tools"]);
    expect(FakeSocket.last().frames().at(-1)).toEqual({ type: "tools", tools: [changed] });
  });

  it("sends a tools frame when the noticing switch changes yui_run, and nothing for a pause", async () => {
    let noticing: NoticingSettings = {
      enabled: false,
      paused: false,
      sendConversation: false,
      provider: "google",
      address: { google: "", alibaba: "" },
      accepted: { google: true, alibaba: false },
    };
    const run = createYuiRunTool({
      ...stubYuiRunPorts(),
      namespaces: {
        activity: createActivityApi({ search: async () => [], noticing: () => noticing }),
      },
    });
    await connected({ tools: () => [run.definition] });

    noticing = { ...noticing, enabled: true };
    socket.sendTools();
    const afterEnable = FakeSocket.last().frames().length;
    expect(FakeSocket.last().frames().at(-1)).toMatchObject({ type: "tools" });

    noticing = { ...noticing, paused: true };
    socket.sendTools();
    expect(FakeSocket.last().frames()).toHaveLength(afterEnable);

    noticing = { ...noticing, enabled: false };
    socket.sendTools();
    expect(FakeSocket.last().frames()).toHaveLength(afterEnable + 1);
    expect(FakeSocket.last().frames().at(-1)).toMatchObject({ type: "tools" });
  });

  it("holds tools that changed before ready and sends them before a state subscriber sees ready", async () => {
    let declared: ClientToolDefinition[] = [];
    socket = build({ tools: () => declared });
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();
    declared = [LOOK_SCHEMA];

    socket.sendTools();
    expect(
      FakeSocket.last()
        .frames()
        .map((f) => f.type),
    ).toEqual(["hello"]);

    let framesAtReady: string[] = [];
    socket.onState((state) => {
      if (state.kind === "ready")
        framesAtReady = FakeSocket.last()
          .frames()
          .map((f) => f.type);
    });
    FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d" });

    expect(framesAtReady).toEqual(["hello", "tools"]);
    expect(FakeSocket.last().frames().at(-1)).toEqual({ type: "tools", tools: [LOOK_SCHEMA] });
  });

  it("dispatches a readable tool_call to onToolCall subscribers", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onToolCall((frame) => seen.push(frame));

    FakeSocket.last().push({
      type: "tool_call",
      id: "c1",
      turn_id: "1789365854947",
      name: "look",
      arguments: { at: "body" },
    });

    expect(seen).toEqual([
      {
        type: "tool_call",
        id: "c1",
        turn_id: "1789365854947",
        name: "look",
        arguments: { at: "body" },
      },
    ]);
  });

  it("logs a malformed tool_call instead of dispatching it", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onToolCall((frame) => seen.push(frame));

    FakeSocket.last().push({
      type: "tool_call",
      id: "c1",
      turn_id: 7,
      name: "look",
      arguments: { at: "body" },
    });

    expect(seen).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith("frame_malformed", {
      type: "tool_call",
      field: "turn_id",
    });
  });

  it("accepts failed as a tool_status state", async () => {
    await connected();
    const states: string[] = [];
    socket.onToolStatus((frame) => states.push(frame.state));

    FakeSocket.last().push({
      type: "tool_status",
      turn_id: "1789365854947",
      state: "failed",
      tool_id: "body_action",
    });

    expect(states).toEqual(["failed"]);
  });

  it("sendToolResult sends only while the socket is ready", async () => {
    socket = build();
    const frame = { type: "tool_result", id: "c1", turn_id: "t", result: "ok" } as const;
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);

    expect(socket.sendToolResult(frame)).toBe(false);

    FakeSocket.last().accept();
    FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d" });
    expect(socket.sendToolResult(frame)).toBe(true);
    expect(FakeSocket.last().frames().at(-1)).toEqual(frame);
  });
});

describe("WebSocket client asks", () => {
  const VALID_ASK = {
    ask_id: "a1",
    questions: [
      {
        id: "q1",
        prompt: "Run `uptime`?",
        choices: [
          { id: "once", label: "Allow Once", tone: "primary" },
          { id: "deny", label: "Deny", tone: "danger" },
        ],
        text: false,
      },
    ],
  };

  it("hands a valid ask to onAsk, with absent choices as [] and multiple: null stripped", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onAsk((frame) => seen.push(frame));

    FakeSocket.last().push({ type: "ask", ask: VALID_ASK, expires_at: 1793690000000 });
    FakeSocket.last().push({
      type: "ask",
      ask: {
        ask_id: "a2",
        title: "Two questions",
        questions: [
          { id: "q1", prompt: "Name?", text: true, multiple: null },
          {
            id: "q2",
            prompt: "Targets?",
            choices: [{ id: "dev", label: "Dev" }],
            multiple: true,
            text: false,
          },
        ],
      },
      expires_at: 1793690000000,
    });

    expect(seen).toEqual([
      { type: "ask", ask: VALID_ASK, expires_at: 1793690000000 },
      {
        type: "ask",
        ask: {
          ask_id: "a2",
          title: "Two questions",
          questions: [
            { id: "q1", prompt: "Name?", choices: [], text: true },
            {
              id: "q2",
              prompt: "Targets?",
              choices: [{ id: "dev", label: "Dev" }],
              multiple: true,
              text: false,
            },
          ],
        },
        expires_at: 1793690000000,
      },
    ]);
  });

  it("hands an ask without expires_at to onAsk", async () => {
    await connected();
    const seen: unknown[] = [];
    socket.onAsk((frame) => seen.push(frame));

    FakeSocket.last().push({ type: "ask", ask: VALID_ASK });

    expect(seen).toEqual([{ type: "ask", ask: VALID_ASK }]);
  });

  it.each([
    ["ask is not an object", { ask: "a1" }, "ask"],
    ["ask_id is empty", { ask: { ...VALID_ASK, ask_id: "" } }, "ask_id"],
    [
      "ask_id is over 128 code points",
      { ask: { ...VALID_ASK, ask_id: "😀".repeat(129) } },
      "ask_id",
    ],
    ["title is empty", { ask: { ...VALID_ASK, title: "" } }, "title"],
    ["questions is empty", { ask: { ...VALID_ASK, questions: [] } }, "questions"],
    [
      "question prompt is empty",
      { ask: { ...VALID_ASK, questions: [{ ...VALID_ASK.questions[0], prompt: "" }] } },
      "questions",
    ],
    [
      "question choices is not an array",
      { ask: { ...VALID_ASK, questions: [{ ...VALID_ASK.questions[0], choices: "once" }] } },
      "questions",
    ],
    [
      "question choices holds more than 6",
      {
        ask: {
          ...VALID_ASK,
          questions: [
            {
              ...VALID_ASK.questions[0],
              choices: Array.from({ length: 7 }, (_, i) => ({ id: `c${i}`, label: "x" })),
            },
          ],
        },
      },
      "questions",
    ],
    [
      "a choice id is empty",
      {
        ask: {
          ...VALID_ASK,
          questions: [{ ...VALID_ASK.questions[0], choices: [{ id: "", label: "x" }] }],
        },
      },
      "questions",
    ],
    [
      "a choice label is over 64 code points",
      {
        ask: {
          ...VALID_ASK,
          questions: [
            { ...VALID_ASK.questions[0], choices: [{ id: "a", label: "😀".repeat(65) }] },
          ],
        },
      },
      "questions",
    ],
    [
      "a choice tone is unknown",
      {
        ask: {
          ...VALID_ASK,
          questions: [
            { ...VALID_ASK.questions[0], choices: [{ id: "a", label: "x", tone: "warn" }] },
          ],
        },
      },
      "questions",
    ],
    [
      "choice ids repeat",
      {
        ask: {
          ...VALID_ASK,
          questions: [
            {
              ...VALID_ASK.questions[0],
              choices: [
                { id: "a", label: "x" },
                { id: "a", label: "y" },
              ],
            },
          ],
        },
      },
      "questions",
    ],
    [
      "question text is not a boolean",
      { ask: { ...VALID_ASK, questions: [{ ...VALID_ASK.questions[0], text: "yes" }] } },
      "questions",
    ],
    [
      "question placeholder is over 200 code points",
      {
        ask: {
          ...VALID_ASK,
          questions: [{ ...VALID_ASK.questions[0], placeholder: "😀".repeat(201) }],
        },
      },
      "questions",
    ],
    ["expires_at is not a finite number", { ask: VALID_ASK, expires_at: "soon" }, "expires_at"],
  ])("drops an ask when %s", async (_rule, patch, field) => {
    await connected();
    const seen: unknown[] = [];
    socket.onAsk((frame) => seen.push(frame));

    FakeSocket.last().push({ type: "ask", expires_at: 1793690000000, ...patch });

    expect(seen).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith("frame_malformed", { type: "ask", field });
  });

  it("hands an ask_end to onAskEnd, and drops one without a usable ask_id", async () => {
    await connected();
    const seen: string[] = [];
    socket.onAskEnd((askId) => seen.push(askId));

    FakeSocket.last().push({ type: "ask_end", ask_id: "a1" });
    FakeSocket.last().push({ type: "ask_end", ask_id: "" });
    FakeSocket.last().push({ type: "ask_end", ask_id: 7 });

    expect(seen).toEqual(["a1"]);
  });

  it.each<AnswerFrame>([
    { type: "answer", ask_id: "a1", answers: { q1: { choice: "once" } } },
    {
      type: "answer",
      ask_id: "a1",
      answers: {
        q1: { choices: ["once", "deny"], text: "why" },
        q2: { text: "note" },
      },
    },
  ])("sendAnswer sends only while the socket is ready %j", async (frame) => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);

    expect(socket.sendAnswer(frame)).toBe(false);

    FakeSocket.last().accept();
    FakeSocket.last().push({ type: "ready", chat_id: "yui-3f9a2c1d" });
    expect(socket.sendAnswer(frame)).toBe(true);
    expect(FakeSocket.last().frames().at(-1)).toEqual(frame);
  });
});

describe("WebSocket client image result cap", () => {
  it("admits an image tool_result under ready max_turn_bytes and retains the text cap", async () => {
    await connected();
    FakeSocket.last().push({
      type: "ready",
      chat_id: "yui-3f9a2c1d",
      max_turn_bytes: WEBSOCKET_FRAME_MAX_BYTES * 2,
    });
    const image = {
      type: "tool_result" as const,
      id: "c1",
      turn_id: "t",
      result: "screen",
      images: ["a".repeat(WEBSOCKET_FRAME_MAX_BYTES)],
    };
    expect(socket.sendToolResult(image)).toBe(true);
    expect(FakeSocket.last().frames().at(-1)).toEqual(image);
    expect(
      socket.sendToolResult({
        type: "tool_result",
        id: "c2",
        turn_id: "t",
        result: "a".repeat(WEBSOCKET_FRAME_MAX_BYTES),
      }),
    ).toBe(false);
    expect(
      socket.sendToolResult({ ...image, images: ["a".repeat(WEBSOCKET_FRAME_MAX_BYTES * 2)] }),
    ).toBe(false);
  });
  it("uses 256 KiB for image results without an advertised turn cap", async () => {
    await connected();
    expect(
      socket.sendToolResult({
        type: "tool_result",
        id: "c1",
        turn_id: "t",
        result: "screen",
        images: ["a".repeat(WEBSOCKET_FRAME_MAX_BYTES)],
      }),
    ).toBe(false);
  });
});

describe("WebSocket client — playback", () => {
  const frame = {
    type: "playback" as const,
    turn_id: "hermes-1",
    ended: "failed" as const,
  };

  it("sendPlayback sends the exact frame after ready", async () => {
    await connected();
    expect(socket.sendPlayback(frame)).toBe(true);
    expect(FakeSocket.last().frames().at(-1)).toEqual(frame);
  });

  it("sendPlayback sends nothing before ready or after disconnect", async () => {
    socket = build();
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    const ws = FakeSocket.last();
    ws.accept();
    expect(socket.sendPlayback(frame)).toBe(false);
    expect(ws.frames().map((f) => f.type)).toEqual(["hello"]);
    ws.push({ type: "ready", chat_id: "yui-3f9a2c1d" });
    ws.drop();
    expect(socket.sendPlayback(frame)).toBe(false);
    expect(ws.frames().map((f) => f.type)).toEqual(["hello"]);
  });
});

describe("Backend commands", () => {
  const commands = [{ name: "status", description: "Session info", args: "" }];
  it("keeps commands on ready and drops them when ready ends", async () => {
    await connected();
    const seen = vi.fn();
    socket.onCommands(seen);
    FakeSocket.last().push({ type: "ready", commands });
    expect(socket.getCommands()).toEqual(commands);
    expect(seen).toHaveBeenLastCalledWith(commands);
    FakeSocket.last().drop();
    expect(socket.getCommands()).toEqual([]);
    expect(seen).toHaveBeenLastCalledWith([]);
  });
  it.each([
    ["array", {}, "commands"],
    [
      "count",
      Array.from({ length: 101 }, (_, i) => ({ name: `c${i}`, description: "", args: "" })),
      "commands",
    ],
    ["name type", [{ name: 1, description: "", args: "" }], "name"],
    ["name syntax", [{ name: "Bad", description: "", args: "" }], "name"],
    ["name length", [{ name: "a".repeat(33), description: "", args: "" }], "name"],
    ["unique", [commands[0], commands[0]], "name"],
    ["description type", [{ name: "status", description: 1, args: "" }], "description"],
    [
      "description length",
      [{ name: "status", description: "😀".repeat(201), args: "" }],
      "description",
    ],
    ["args type", [{ name: "status", description: "", args: 1 }], "args"],
    ["args length", [{ name: "status", description: "", args: "😀".repeat(201) }], "args"],
  ])("treats malformed commands as absent: %s", async (_rule, value, field) => {
    await connected();
    FakeSocket.last().push({ type: "ready", commands: value });
    expect(logger.warn).toHaveBeenCalledWith("frame_malformed", { type: "ready", field });
    expect(socket.getCommands()).toEqual([]);
  });
  it("delivers command replies", async () => {
    await connected();
    const reply = vi.fn();
    socket.onCommandReply(reply);
    FakeSocket.last().push({ type: "command_reply", id: "c1", text: "**ok**" });
    expect(reply).toHaveBeenCalledWith({ type: "command_reply", id: "c1", text: "**ok**" });
  });
  it("sends commands only when ready", async () => {
    socket = build();
    const frame = { type: "command" as const, id: "c1", name: "status", args: "" };
    expect(socket.sendCommand(frame)).toBe(false);
    socket.connect();
    await vi.advanceTimersByTimeAsync(0);
    FakeSocket.last().accept();
    FakeSocket.last().push({ type: "ready", commands });
    expect(socket.sendCommand(frame)).toBe(true);
    expect(FakeSocket.last().frames().at(-1)).toEqual(frame);
  });
});
