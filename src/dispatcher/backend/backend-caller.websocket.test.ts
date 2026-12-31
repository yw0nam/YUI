/**
 * backend-caller.websocket.test.ts — the WebSocket transport (chat_api: "websocket").
 *
 * The turn goes out as one frame on the WebSocket and the call stays open until that turn's
 * `turn_end`, so the app shows the turn running for as long as the backend works on it. The frame
 * wait restarts on every frame of the turn; a socket that is not ready ends the turn as a network
 * failure before it is sent.
 *
 * Nothing the backend pushes stops speech here; a turn the user typed or spoke does, and stops the
 * WebSocket turns still outstanding with it.
 */

import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import type { ClientContext, EndpointsConfig, InputContext, StateCore } from "../../contract";
import type { ChatHistoryEntry } from "../../io/chat/conversation/chat-history-store";
import type { fitTurnImages } from "../../io/chat/websocket/fit-turn-images";
import type { WebSocketTurnFrame } from "../../io/chat/websocket/websocket-frames";
import { buildScreenshotBlock } from "../../io/window/capture/screenshot-context";
import type { Logger } from "../../logger";
import type { ContextWordingOverrides } from "../../settings/backend/context-wording-settings";
import type { BusEnvelope } from "../core/event-bus";
import {
  CONFIG,
  createTestBackendCaller as createBackendCaller,
  makeLogger,
  makeTurnOutput,
  touchEnv,
  turnOf,
  userEnv,
} from "../test-helpers";
import { createRenderTurn } from "../turn/render-turn";
import { createTurnFeed } from "../turn/turn-feed";
import { createWebSocketTurns } from "../turn/websocket-turn";
import type { TurnErrorDetail, TurnOutcome } from "./backend-caller";
import { PRE_SPEECH_TIMEOUT_MS } from "./idle-watchdog";

const fitImages = vi.fn<typeof fitTurnImages>();

function scheduleEnv(): BusEnvelope {
  return {
    seq_id: 3,
    source: "timer_scheduler",
    event_name: "schedule.morning",
    ts: 1_717_000_000_000,
    payload: { cue_id: "morning", label: "morning check-in" },
  };
}

const WEBSOCKET_CONFIG: EndpointsConfig = { ...CONFIG, chat_api: "websocket" };

let turnOutput: ReturnType<typeof makeTurnOutput>;
let logger: Logger;
let sent: WebSocketTurnFrame[];
let records: unknown[];
let contexts: unknown[];
let spoke: boolean[];
let transcript: ChatHistoryEntry[];
let sessionToken: string;
/** Runs when the turn frame goes out — the window a mid-turn reset lands in. */
let onTurnSent: (() => void) | null;
/** Runs while the context is being built — the window a newer turn lands in. */
let onContextBuilt: (() => void) | null;
/** Speech and websocket-turn stops, in the order the call made them. */
let order: string[];
let cuts: number;
let sentIds: string[];
let webSocketTurns: ReturnType<typeof createWebSocketTurns>;
let reasoning: Record<"append" | "finish" | "interrupt", Mock>;
/** Turn ids the call told the store to stop waiting on. */
let abandoned: string[];
/** Turn owners the feed heard end, in order. */
let turnedOver: string[];
/** Whether an accepted frame answers itself with a render — off for the tests that drive the wait. */
let autoRender: boolean;
let socket: ReturnType<typeof fakeSocketState>;

/** The socket-not-ready subscription, counting the subscribers still registered. */
function fakeSocketState() {
  const subs = new Set<() => void>();
  return {
    subscribe(cb: () => void) {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    leaveReady(): void {
      for (const cb of [...subs]) cb();
    },
    subscriberCount: () => subs.size,
  };
}

const focusEnv = (event_name: string): BusEnvelope => ({
  source: "focus_source",
  event_name,
  ts: 0,
  payload: { planned_min: 25 },
});

const STATE_CORE: StateCore = {
  time: "2026-07-31T09:30:00+09:00",
  timezone: "Asia/Seoul",
  body: {
    posture: { state: "standing" },
    since: 0,
    for_min: 0,
    place: "desktop",
    holding: null,
    mouth: null,
    away: null,
  },
  output: { voice: "on", bubble: "always" },
  mood: null,
  relations: [],
  together: null,
  last_together: null,
  characters: [],
};

function callerWith(
  accepted: boolean,
  config: EndpointsConfig = WEBSOCKET_CONFIG,
  getScreenshot?: () => Promise<InputContext["screenshot"] | undefined>,
  webSocketImageRoom?: (frame: WebSocketTurnFrame) => number | undefined,
  getToolSwitches?: () => Array<{ id: string; on: boolean }>,
  doNotDisturb?: NonNullable<StateCore["do_not_disturb"]>,
  webSocketTurnSize?: (frame: WebSocketTurnFrame) => { bytes: number; cap: number },
  getContextWording?: () => ContextWordingOverrides,
) {
  sent = [];
  records = [];
  contexts = [];
  spoke = [];
  transcript = [];
  sessionToken = "s-1";
  onTurnSent = null;
  onContextBuilt = null;
  order = [];
  cuts = 0;
  sentIds = [];
  webSocketTurns = createWebSocketTurns();
  abandoned = [];
  turnedOver = [];
  socket = fakeSocketState();
  reasoning = { append: vi.fn(), finish: vi.fn(), interrupt: vi.fn() };
  turnOutput.interrupt.mockImplementation(() => {
    order.push("interrupt");
  });
  return createBackendCaller({
    transcript: {
      entriesAfterLastBoundary: () => [],
      append: (entry) => transcript.push(entry),
      sessionToken: () => sessionToken,
    },
    config,
    renderer: { applyDirective: vi.fn() } as never,
    getApiKey: async () => "k",
    getFetch: async () => {
      throw new Error("WebSocket mode must not resolve a fetch");
    },
    stream: () => {
      throw new Error("WebSocket mode must not open a chat stream");
    },
    turnOutput,
    contextProviders: {
      ...(getScreenshot ? { getScreenshot } : {}),
      ...(getToolSwitches ? { getToolSwitches } : {}),
      ...(doNotDisturb
        ? {
            reader: {
              core: () => ({ ...STATE_CORE, do_not_disturb: doNotDisturb }),
              read: async () => ({}) as never,
            },
          }
        : {}),
      getPrevious: () => {
        order.push("context");
        onContextBuilt?.();
        return undefined;
      },
    },
    ...(webSocketImageRoom ? { webSocketImageRoom } : {}),
    ...(webSocketTurnSize ? { webSocketTurnSize } : {}),
    ...(getContextWording ? { getContextWording } : {}),
    fitTurnImages: fitImages,
    webSocketTurn: (frame) => {
      sent.push(frame);
      onTurnSent?.();
      // The backend's answer lands after the call registered its waiter, as the real socket's does:
      // the render, then the turn_end that closes the turn.
      if (accepted && autoRender) {
        queueMicrotask(() => {
          webSocketTurns.rendered(frame.turn_id);
          webSocketTurns.ended(frame.turn_id);
        });
      }
      return accepted;
    },
    onWebSocketTurnCut: () => {
      order.push("cut");
      cuts++;
      webSocketTurns.cut();
    },
    onWebSocketTurnSent: (turnId, eventName) => {
      sentIds.push(turnId);
      webSocketTurns.opened(turnId, eventName);
    },
    webSocketTurns: {
      awaitTurnEnd: (turnId, hooks) => webSocketTurns.awaitTurnEnd(turnId, hooks),
      abandon: (turnId) => {
        abandoned.push(turnId);
        webSocketTurns.abandon(turnId);
      },
    },
    onWebSocketClientNotReady: (cb) => socket.subscribe(cb),
    turnFeed: createTurnFeed({
      onToolStatus: () => {},
      reasoning,
      onTurnOver: (owner) => turnedOver.push(owner),
    }),
    reportSpokeText: (_turnId, v) => spoke.push(v),
    contextHistory: { append: (entry) => contexts.push(entry) },
    appendTurnRecord: (record) => records.push(record),
    logger,
  });
}

beforeEach(() => {
  turnOutput = makeTurnOutput();
  logger = makeLogger();
  autoRender = true;
  fitImages.mockReset();
});

describe("backend_caller — WebSocket transport", () => {
  it("sends one turn frame carrying the bare observation block and the utterance", async () => {
    const outcome = await callerWith(true).call(turnOf(userEnv("안녕"), 7));

    expect(outcome).toBe("ok");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.turn_id).toBe("7");
    expect(sent[0]!.text).toBe("안녕");
    expect(sent[0]!.client_context).toMatch(/^<observation>\n/);
    expect(sent[0]!.client_context).toMatch(/<\/observation>$/);
    expect(sent[0]!.client_context).toContain("trigger: user message");
    expect(sent[0]!.client_context).not.toContain("Client-injected");
  });

  it("carries the tools line in the frame's client_context", async () => {
    const caller = callerWith(true, WEBSOCKET_CONFIG, undefined, undefined, () => [
      { id: "relations", on: false },
    ]);

    await caller.call(turnOf(userEnv("look"), 7));

    expect(sent[0]!.client_context).toContain("tool switches: relations=off");
  });

  it("carries the do not disturb line in the frame's client_context", async () => {
    const caller = callerWith(true, WEBSOCKET_CONFIG, undefined, undefined, undefined, {
      kind: "focus",
      since: Date.now() - 420_000,
    });

    await caller.call(turnOf(userEnv("hi"), 7));

    expect(sent[0]!.client_context.split("\n")).toContain(
      "do not disturb: the character is in a focus session the user started (for 7min)",
    );
  });

  it("carries focus.ended and its bundled signals in the WebSocket turn frame", async () => {
    const env: BusEnvelope = {
      seq_id: 8,
      source: "focus_source",
      event_name: "focus.ended",
      ts: 1_717_000_000_000,
      payload: {
        planned_min: 50,
        elapsed_min: 50,
        ended_early: false,
        break_min: 10,
        waited: [],
        signals: [
          {
            envelope: {
              source: "n8n",
              event_type: "workflow_done",
              delivery: "urgent",
              event_id: "run-9",
              occurred_at: 1_717_000_000_000,
            },
            items: [{ ok: true }],
          },
        ],
      },
    };

    await callerWith(true).call(turnOf(env, 9));

    expect(sent[0]!.text).toBe("");
    expect(sent[0]!.client_context).toContain(
      "trigger: focus ended (planned 50min, finished after 50min; a 10min break started)",
    );
    expect(sent[0]!.client_context).toContain('"ok":true');
  });

  it("carries an overflowed group as a source-and-title list in the WebSocket client_context", async () => {
    const envelope = {
      source: "n8n",
      event_type: "workflow_done",
      delivery: "batched" as const,
      occurred_at: 1_717_000_000_000,
    };
    const env: BusEnvelope = {
      seq_id: 10,
      source: "timer_scheduler",
      event_name: "signals.batch",
      ts: 1_717_000_000_000,
      payload: {
        signals: [
          {
            envelope: { ...envelope, event_id: "old-1", label: "Nightly build" },
            items: [],
            overflow: { more: 0 },
          },
          { envelope: { ...envelope, event_id: "run-1" }, items: [{ ok: true }] },
        ],
      },
    };

    await callerWith(true).call(turnOf(env, 10));

    expect(sent[0]!.client_context).toContain("trigger: signals (1 signal)");
    expect(sent[0]!.client_context).not.toContain("id old-1]:");
    expect(sent[0]!.client_context).toContain('signals without items (1): n8n — "Nightly build"');
  });

  it("speaks nothing now — the reply arrives later as its own render frame", async () => {
    await callerWith(true).call(turnOf(userEnv(), 1));

    expect(turnOutput.speak).not.toHaveBeenCalled();
    expect(turnOutput.delta).not.toHaveBeenCalled();
    expect(turnOutput.abort).not.toHaveBeenCalled();
    expect(spoke).toEqual([]);
  });

  it("a turn the user typed stops the speech and the outstanding turns, before the context is built", async () => {
    await callerWith(true).call(turnOf(userEnv(), 1));

    expect(order).toEqual(["interrupt", "cut", "context"]);
  });

  it("a turn no user spoke leaves the speech and the outstanding turns alone", async () => {
    await callerWith(true).call(turnOf(scheduleEnv(), 2));

    expect(turnOutput.interrupt).not.toHaveBeenCalled();
    expect(cuts).toBe(0);
  });

  it("a call superseded before it started stops neither the speech nor the turns", async () => {
    const controller = new AbortController();
    controller.abort();
    const outcome = await callerWith(true).call(turnOf(userEnv(), 1), controller.signal);

    expect(outcome).toBe("superseded_by_user");
    expect(order).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("a call a newer turn overtook while its context was building never reaches the socket", async () => {
    const controller = new AbortController();
    const caller = callerWith(true);
    onContextBuilt = () => controller.abort();
    const outcome = await caller.call(turnOf(userEnv(), 1), controller.signal);

    expect(outcome).toBe("superseded_by_user");
    expect(sent).toEqual([]);
    expect(sentIds).toEqual([]);
  });

  it("carries the screenshot and the attachments on the frame's images, in that order", async () => {
    fitImages.mockImplementation(async (images) => images);
    const caller = callerWith(
      true,
      WEBSOCKET_CONFIG,
      async () => ({
        enabled: true,
        source: { kind: "monitor", index: 0 },
        data_url: "data:image/png;base64,AAA",
      }),
      () => 100_000,
    );

    await caller.call(
      turnOf(
        {
          ...userEnv("look"),
          payload: { text: "look", images: ["data:image/jpeg;base64,BBB"] },
        },
        7,
      ),
    );

    expect(fitImages).toHaveBeenCalledWith(
      ["data:image/png;base64,AAA", "data:image/jpeg;base64,BBB"],
      100_000,
    );
    expect(sent[0]!.images).toEqual(["data:image/png;base64,AAA", "data:image/jpeg;base64,BBB"]);
  });

  const FRONT_WINDOW_SHOT: NonNullable<InputContext["screenshot"]> = {
    enabled: true,
    source: { kind: "front_window" },
    window: { app: "Cursor", title: "contract.md" },
    data_url: "data:image/png;base64,AAA",
  };

  function recordedScreenshot(): ClientContext["screenshot"] {
    return (contexts[0] as { client_context: ClientContext }).client_context.screenshot;
  }

  it("drops the automatic screenshot when the backend stated no turn size, re-renders the block and records the drop", async () => {
    const caller = callerWith(true, WEBSOCKET_CONFIG, async () => FRONT_WINDOW_SHOT);

    const outcome = await caller.call(turnOf(userEnv("look"), 7));

    expect(outcome).toBe("ok");
    expect(sent[0]!.images).toBeUndefined();
    expect(sent[0]!.client_context).toContain(
      "screenshot source: front_window (not attached: image_transport_unsupported)",
    );
    expect(sent[0]!.client_context).not.toContain("Cursor");
    expect(sent[0]!.client_context).not.toContain("contract.md");
    expect(recordedScreenshot()).toEqual({
      enabled: true,
      source: { kind: "front_window" },
      not_attached: "image_transport_unsupported",
    });
  });

  it("re-renders the block with the turn's wording snapshot when the automatic screenshot is dropped", async () => {
    const caller = callerWith(
      true,
      WEBSOCKET_CONFIG,
      async () => FRONT_WINDOW_SHOT,
      undefined,
      undefined,
      { kind: "rest", since: Date.now() - 420_000 },
      undefined,
      () => ({ dnd_rest: "custom rest{{age}}{{ends}}" }),
    );

    await caller.call(turnOf(userEnv("hi"), 7));

    expect(sent[0]!.client_context).toContain(
      "screenshot source: front_window (not attached: image_transport_unsupported)",
    );
    expect(sent[0]!.client_context).toContain("do not disturb: custom rest (for 7min)");
    expect(sent[0]!.client_context).not.toContain("the character is resting at the user's request");
  });

  it("drops the automatic screenshot when the fitted images exceed the stated room and re-fits the user's images", async () => {
    fitImages
      .mockResolvedValueOnce(["data:image/jpeg;base64,TOOBIG"])
      .mockResolvedValueOnce(["data:image/jpeg;base64,REFIT"]);
    const caller = callerWith(
      true,
      WEBSOCKET_CONFIG,
      async () => FRONT_WINDOW_SHOT,
      () => 10,
    );

    const outcome = await caller.call(
      turnOf(
        {
          ...userEnv("look"),
          payload: { text: "look", images: ["data:image/jpeg;base64,BBB"] },
        },
        7,
      ),
    );

    expect(outcome).toBe("ok");
    expect(fitImages).toHaveBeenNthCalledWith(
      1,
      ["data:image/png;base64,AAA", "data:image/jpeg;base64,BBB"],
      10,
    );
    expect(fitImages).toHaveBeenNthCalledWith(2, ["data:image/jpeg;base64,BBB"], 10);
    expect(sent[0]!.images).toEqual(["data:image/jpeg;base64,REFIT"]);
    expect(sent[0]!.client_context).toContain(
      "screenshot source: front_window (not attached: image_too_large)",
    );
    expect(sent[0]!.client_context).not.toContain("Cursor");
    expect(sent[0]!.client_context).not.toContain("contract.md");
    expect(recordedScreenshot()).toEqual({
      enabled: true,
      source: { kind: "front_window" },
      not_attached: "image_too_large",
    });
  });

  it("sends no images when the automatic screenshot alone exceeds the stated room", async () => {
    fitImages.mockResolvedValue(["data:image/jpeg;base64,TOOBIG"]);
    const caller = callerWith(
      true,
      WEBSOCKET_CONFIG,
      async () => FRONT_WINDOW_SHOT,
      () => 10,
    );

    const outcome = await caller.call(turnOf(userEnv("look"), 7));

    expect(outcome).toBe("ok");
    expect(fitImages).toHaveBeenCalledTimes(1);
    expect(fitImages).toHaveBeenCalledWith(["data:image/png;base64,AAA"], 10);
    expect(sent[0]!.images).toBeUndefined();
    expect(sent[0]!.client_context).toContain(
      "screenshot source: front_window (not attached: image_too_large)",
    );
    expect(recordedScreenshot()).toEqual({
      enabled: true,
      source: { kind: "front_window" },
      not_attached: "image_too_large",
    });
  });

  it("states a blocked capture in the reason line and sends no image", async () => {
    const blocked = buildScreenshotBlock(
      {
        enabled: true,
        allowRequests: false,
        source: { kind: "monitor", index: 0, label: "Built-in Retina Display" },
      },
      { ok: false, reason: "screen_recording_denied" },
    );
    const caller = callerWith(true, WEBSOCKET_CONFIG, async () => blocked);

    await caller.call(turnOf(userEnv("look"), 7));

    expect(sent[0]!.client_context).toContain(
      "screenshot source: monitor 0 (Built-in Retina Display) (not attached: the macOS Screen Recording permission is off)",
    );
    expect(sent[0]!.images).toBeUndefined();
  });

  it("sends no images field on a turn with no image", async () => {
    await callerWith(true).call(turnOf(userEnv("look"), 7));

    expect(sent[0]!.images).toBeUndefined();
  });

  it("hands webSocketTurn the shrunk images when a stated size cannot hold them", async () => {
    fitImages.mockResolvedValue(["data:image/jpeg;base64,shrunk"]);
    const caller = callerWith(
      true,
      WEBSOCKET_CONFIG,
      async () => ({
        enabled: true,
        source: { kind: "monitor", index: 0 },
        data_url: "data:image/png;base64,AAA",
      }),
      () => 4096,
    );

    await caller.call(
      turnOf(
        {
          ...userEnv("look"),
          payload: { text: "look", images: ["data:image/png;base64,BBB"] },
        },
        7,
      ),
    );

    expect(fitImages).toHaveBeenCalledWith(
      ["data:image/png;base64,AAA", "data:image/png;base64,BBB"],
      expect.any(Number),
    );
    expect(sent[0]!.images).toEqual(["data:image/jpeg;base64,shrunk"]);
  });

  it("reports the turn id the socket accepted", async () => {
    await callerWith(true).call(turnOf(userEnv(), 7));

    expect(sentIds).toEqual(["7"]);
  });

  it("reports no turn id when the socket refused the frame", async () => {
    await callerWith(false).call(turnOf(userEnv(), 7));

    expect(sentIds).toEqual([]);
  });

  it("writes one turn record with spoke_text false for the handover", async () => {
    await callerWith(true).call(turnOf(userEnv(), 1));

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      type: "turn",
      event_name: "user.text_submitted",
      trigger_kind: "user",
      spoke_text: false,
    });
  });

  it("puts the user utterance in the transcript, as the other modes do", async () => {
    await callerWith(true).call(turnOf(userEnv("안녕"), 1));

    expect(transcript).toEqual([{ role: "user", text: "안녕", ts: expect.any(Number) }]);
  });

  it("stores the guide key on the user entry of a guide turn", async () => {
    const env = {
      ...userEnv("YUI 조작법 알려줘"),
      payload: { text: "YUI 조작법 알려줘", guide: "controls" },
    };

    await callerWith(true).call(turnOf(env, 1));

    expect(transcript).toEqual([
      { role: "user", text: "YUI 조작법 알려줘", ts: expect.any(Number), guide: "controls" },
    ]);
  });

  it("writes nothing to the transcript for a turn no user spoke", async () => {
    const caller = callerWith(true);
    await caller.call(turnOf(scheduleEnv(), 2));

    expect(transcript).toEqual([]);
  });

  it("keeps the utterance out of a conversation the user reset to mid-turn", async () => {
    const caller = callerWith(true);
    onTurnSent = () => {
      sessionToken = "s-2";
    };
    await caller.call(turnOf(userEnv(), 1));

    expect(transcript).toEqual([]);
  });

  it("writes nothing to the transcript when the socket refused the turn", async () => {
    await callerWith(false).call(turnOf(userEnv(), 1));

    expect(transcript).toEqual([]);
  });

  it("appends the sent context to the context history", async () => {
    await callerWith(true).call(turnOf(userEnv(), 1));

    expect(contexts).toHaveLength(1);
    expect(contexts[0]).toMatchObject({ event_name: "user.text_submitted", trigger_kind: "user" });
  });

  it("a socket that is not ready ends the turn as a network drop", async () => {
    const outcome = await callerWith(false).call(turnOf(userEnv(), 1));

    expect(outcome).toBe("network_drop");
    expect(records).toEqual([]);
    expect(contexts).toEqual([]);
  });

  it("a turn no user spoke sends an empty utterance", async () => {
    await callerWith(true).call(turnOf(scheduleEnv(), 2));

    expect(sent[0]!.text).toBe("");
  });

  it("an unconfigured chat endpoint settles before the socket is touched", async () => {
    const outcome = await callerWith(true, { ...WEBSOCKET_CONFIG, chat_base_url: "" }).call(
      turnOf(userEnv(), 1),
    );

    expect(outcome).toBe("not_configured");
    expect(sent).toEqual([]);
  });

  it("leaves the reasoning store alone — its cycle is the socket's, not this call's", async () => {
    await callerWith(true).call(turnOf(userEnv(), 7));

    expect(reasoning.append).not.toHaveBeenCalled();
    expect(reasoning.finish).not.toHaveBeenCalled();
    expect(reasoning.interrupt).not.toHaveBeenCalled();
  });
});

/** Tracks a call still running: the outcome stays null until the wait ends. */
function running(promise: Promise<TurnOutcome>) {
  let settled: TurnOutcome | null = null;
  void promise.then((outcome) => {
    settled = outcome;
  });
  return { settled: (): TurnOutcome | null => settled, promise };
}

/** Every way the wait ends, with the outcome it settles to. */
const EXITS = [
  ["the turn's turn_end", "ok", "ended"],
  ["the user stopping the reply", "superseded_by_user", "cut"],
  ["the external signal", "superseded_by_user", "abort"],
  ["240 seconds with no frame", "network_stall", "timeout"],
  ["the socket leaving ready", "network_drop", "drop"],
] as const;

type Exit = (typeof EXITS)[number][2];

/** Sends one WebSocket turn and ends its wait the named way; resolves to the call's outcome. */
async function runToExit(exit: Exit): Promise<TurnOutcome> {
  const controller = new AbortController();
  const caller = callerWith(true);
  const call = caller.call(turnOf(userEnv(), 7), controller.signal);
  await vi.advanceTimersByTimeAsync(0);
  if (exit === "ended") webSocketTurns.ended("7");
  if (exit === "cut") webSocketTurns.cut();
  if (exit === "abort") controller.abort();
  if (exit === "drop") socket.leaveReady();
  if (exit === "timeout") await vi.advanceTimersByTimeAsync(PRE_SPEECH_TIMEOUT_MS);
  await vi.advanceTimersByTimeAsync(0);
  return call;
}

describe("backend_caller — WebSocket transport, a Skill command turn", () => {
  it("sends no frame past the socket's turn cap and reports the size", async () => {
    const details: TurnErrorDetail[] = [];
    const caller = callerWith(
      true,
      WEBSOCKET_CONFIG,
      undefined,
      undefined,
      undefined,
      undefined,
      () => ({
        bytes: 2048,
        cap: 1024,
      }),
    );
    const env = userEnv("vault");
    const skill = { name: "add-plugin", body: "Add.", args: "vault" };
    const outcome = await caller.call(
      turnOf({ ...env, payload: { ...env.payload, skill } }, 7),
      undefined,
      (detail) => details.push(detail),
    );

    expect([outcome, sent.length, details]).toEqual([
      "skill_too_large",
      0,
      [{ message: "", bytes: 2048 }],
    ]);
  });
});

describe("backend_caller — WebSocket transport, the turn stays open", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    autoRender = false;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("stays open after a render and resolves ok on the turn's turn_end", async () => {
    const caller = callerWith(true);
    const turn = running(caller.call(turnOf(userEnv(), 7)));
    await vi.advanceTimersByTimeAsync(0);

    expect(turn.settled()).toBeNull();

    webSocketTurns.rendered("7");
    await vi.advanceTimersByTimeAsync(0);

    expect(turn.settled()).toBeNull();

    webSocketTurns.ended("7");
    await vi.advanceTimersByTimeAsync(0);

    expect(turn.settled()).toBe("ok");
  });

  it("settles network_drop with the error frame's message on the turn's turn_end", async () => {
    const caller = callerWith(true);
    const details: TurnErrorDetail[] = [];
    const turn = running(caller.call(turnOf(userEnv(), 7), undefined, (d) => details.push(d)));
    await vi.advanceTimersByTimeAsync(0);

    webSocketTurns.failed("7", "rate limit reached");
    await vi.advanceTimersByTimeAsync(0);

    expect(turn.settled()).toBeNull();

    webSocketTurns.ended("7");
    await vi.advanceTimersByTimeAsync(0);

    expect(turn.settled()).toBe("network_drop");
    expect(details).toEqual([{ message: "rate limit reached" }]);
    expect(logger.warn).not.toHaveBeenCalledWith("network_drop", expect.anything());
  });

  it("still logs the dropped socket when it leaves ready after the error frame, before the turn_end", async () => {
    const caller = callerWith(true);
    const details: TurnErrorDetail[] = [];
    const turn = running(caller.call(turnOf(userEnv(), 7), undefined, (d) => details.push(d)));
    await vi.advanceTimersByTimeAsync(0);

    webSocketTurns.failed("7", "rate limit reached");
    socket.leaveReady();
    await vi.advanceTimersByTimeAsync(0);

    expect(turn.settled()).toBe("network_drop");
    expect(details).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith(
      "network_drop",
      expect.objectContaining({ stage: "websocket_wait", turn_id: "7" }),
    );
  });

  it("still logs the stall when the frame wait passes after the error frame, before the turn_end", async () => {
    const caller = callerWith(true);
    const turn = running(caller.call(turnOf(userEnv(), 7)));
    await vi.advanceTimersByTimeAsync(0);

    webSocketTurns.failed("7", "rate limit reached");
    await vi.advanceTimersByTimeAsync(PRE_SPEECH_TIMEOUT_MS);

    expect(turn.settled()).toBe("network_stall");
    expect(logger.warn).toHaveBeenCalledWith(
      "network_stall",
      expect.objectContaining({ stage: "websocket_wait", turn_id: "7" }),
    );
  });

  it("settles network_drop without a detail when the error frame's message is blank", async () => {
    const caller = callerWith(true);
    const details: TurnErrorDetail[] = [];
    const turn = running(caller.call(turnOf(userEnv(), 7), undefined, (d) => details.push(d)));
    await vi.advanceTimersByTimeAsync(0);

    webSocketTurns.failed("7", "  ");
    webSocketTurns.ended("7");
    await vi.advanceTimersByTimeAsync(0);

    expect(turn.settled()).toBe("network_drop");
    expect(details).toEqual([]);
  });

  it("re-arms the frame wait on an error frame", async () => {
    const caller = callerWith(true);
    const turn = running(caller.call(turnOf(userEnv(), 7)));
    await vi.advanceTimersByTimeAsync(PRE_SPEECH_TIMEOUT_MS - 1);

    webSocketTurns.failed("7", "boom");
    await vi.advanceTimersByTimeAsync(PRE_SPEECH_TIMEOUT_MS - 1);

    expect(turn.settled()).toBeNull();
  });

  it("restarts the frame wait on every frame of the turn", async () => {
    const caller = callerWith(true);
    const turn = running(caller.call(turnOf(userEnv(), 7)));
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(200_000);
    webSocketTurns.rendered("7");
    await vi.advanceTimersByTimeAsync(200_000);

    expect(turn.settled()).toBeNull();

    webSocketTurns.ended("7");
    await vi.advanceTimersByTimeAsync(0);

    expect(turn.settled()).toBe("ok");
  });

  it("names the tool a tool_status frame carries to the phrase sink and re-arms the frame wait", async () => {
    const caller = callerWith(true);
    const call = running(caller.call(turnOf(userEnv(), 7)));
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(PRE_SPEECH_TIMEOUT_MS - 1);
    webSocketTurns.toolStatus("7", "running", "read_file");
    await vi.advanceTimersByTimeAsync(PRE_SPEECH_TIMEOUT_MS - 1);

    expect(turnOutput.toolStatus).toHaveBeenCalledWith(7, "running", "read_file");
    expect(call.settled()).toBeNull();

    webSocketTurns.ended("7");
    await vi.advanceTimersByTimeAsync(0);

    expect(call.settled()).toBe("ok");
  });

  it("ends the turn's owner in the feed when the WebSocket wait gives up", async () => {
    const caller = callerWith(true);
    const turn = running(caller.call(turnOf(userEnv(), 7)));
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(PRE_SPEECH_TIMEOUT_MS);

    expect(turn.settled()).toBe("network_stall");
    expect(turnedOver).toContain("websocket:turn:7");
  });

  it("another turn's render leaves it open", async () => {
    const caller = callerWith(true);
    const turn = running(caller.call(turnOf(userEnv(), 7)));
    await vi.advanceTimersByTimeAsync(0);
    webSocketTurns.rendered("9");
    await vi.advanceTimersByTimeAsync(0);

    expect(turn.settled()).toBeNull();
  });

  it("a render then 240 seconds of silence resolves ok with a turn-end stall logged", async () => {
    const caller = callerWith(true);
    const turn = running(caller.call(turnOf(userEnv(), 7)));
    await vi.advanceTimersByTimeAsync(0);
    webSocketTurns.rendered("7");

    await vi.advanceTimersByTimeAsync(PRE_SPEECH_TIMEOUT_MS);

    expect(turn.settled()).toBe("ok");
    expect(logger.warn).toHaveBeenCalledWith(
      "network_stall",
      expect.objectContaining({ stage: "websocket_turn_end", turn_id: "7" }),
    );
  });

  it("the socket leaving ready after a render resolves ok with a turn-end drop logged", async () => {
    const caller = callerWith(true);
    const turn = running(caller.call(turnOf(userEnv(), 7)));
    await vi.advanceTimersByTimeAsync(0);
    webSocketTurns.rendered("7");

    socket.leaveReady();
    await vi.advanceTimersByTimeAsync(0);

    expect(turn.settled()).toBe("ok");
    expect(logger.warn).toHaveBeenCalledWith(
      "network_drop",
      expect.objectContaining({ stage: "websocket_turn_end", turn_id: "7" }),
    );
  });

  it("records the user's half of the turn at send, before the wait", async () => {
    const caller = callerWith(true);
    const turn = running(caller.call(turnOf(userEnv("안녕"), 7)));
    await vi.advanceTimersByTimeAsync(0);

    expect(turn.settled()).toBeNull();
    expect(sentIds).toEqual(["7"]);
    expect(spoke).toEqual([]);
    expect(transcript).toEqual([{ role: "user", text: "안녕", ts: expect.any(Number) }]);
    expect(contexts).toHaveLength(1);
    expect(records).toHaveLength(1);
  });

  it.each(EXITS)("%s ends the turn as %s", async (_label, outcome, exit) => {
    await expect(runToExit(exit)).resolves.toBe(outcome);
  });

  it("logs the expired wait as a stall of the WebSocket wait", async () => {
    await runToExit("timeout");

    expect(logger.warn).toHaveBeenCalledWith(
      "network_stall",
      expect.objectContaining({ stage: "websocket_wait", turn_id: "7" }),
    );
  });

  it("logs the socket leaving ready as a drop of the WebSocket wait", async () => {
    await runToExit("drop");

    expect(logger.warn).toHaveBeenCalledWith(
      "network_drop",
      expect.objectContaining({ stage: "websocket_wait", turn_id: "7" }),
    );
  });

  it("holds the wait for the whole budget before it expires", async () => {
    const caller = callerWith(true);
    const turn = running(caller.call(turnOf(userEnv(), 7)));
    await vi.advanceTimersByTimeAsync(PRE_SPEECH_TIMEOUT_MS - 1);

    expect(turn.settled()).toBeNull();

    await vi.advanceTimersByTimeAsync(1);

    expect(turn.settled()).toBe("network_stall");
  });

  it.each(EXITS)("%s leaves no timer or subscriber behind", async (_label, _outcome, exit) => {
    await runToExit(exit);

    expect(vi.getTimerCount()).toBe(0);
    expect(socket.subscriberCount()).toBe(0);
  });

  it.each(EXITS)("%s leaves no waiter behind in the store", async (_label, _outcome, exit) => {
    await runToExit(exit);

    expect(abandoned).toEqual(["7"]);
  });

  it("a session reset mid-wait supersedes the call and drops the turn's late render", async () => {
    const caller = callerWith(true);
    const controller = new AbortController();
    const renderTurn = createRenderTurn({
      turnOutput,
      webSocketTurns,
      appendTranscript: (entry) => transcript.push(entry),
      logger,
    });
    const call = caller.call(turnOf(userEnv("안녕"), 7), controller.signal);
    await vi.advanceTimersByTimeAsync(0);
    expect(transcript).toEqual([{ role: "user", text: "안녕", ts: expect.any(Number) }]);

    // The reset path the panel runs: the stop closure first, then the reset frame.
    controller.abort();
    webSocketTurns.cut();

    await expect(call).resolves.toBe("superseded_by_user");

    expect(webSocketTurns.isCut("7")).toBe(true);
    expect(
      renderTurn.render({
        type: "render",
        turn_id: "7",
        source: "hermes",
        segments: [{ speech: "Too late." }],
      }),
    ).toBe("dropped");
    expect(transcript).toEqual([{ role: "user", text: "안녕", ts: expect.any(Number) }]);
  });
});

describe("backend_caller — WebSocket transport, the thinking bridge", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    autoRender = false;
    turnOutput.hasFiller.mockReturnValue(true);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("ends the thinking bridge at the first render, exactly once", async () => {
    const caller = callerWith(true);
    const turn = running(caller.call(turnOf(userEnv(), 7)));
    await vi.advanceTimersByTimeAsync(0);

    expect(turnOutput.thinkingStart).toHaveBeenCalledWith(7);
    expect(turnOutput.thinkingEnd).not.toHaveBeenCalled();
    expect(turn.settled()).toBeNull();

    webSocketTurns.rendered("7");
    await vi.advanceTimersByTimeAsync(0);

    expect(turnOutput.thinkingEnd).toHaveBeenCalledTimes(1);
    expect(turn.settled()).toBeNull();

    webSocketTurns.rendered("7");
    webSocketTurns.ended("7");
    await turn.promise;

    expect(turnOutput.thinkingEnd).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an instant reply", touchEnv()],
    ["a Focus end", focusEnv("focus.ended")],
    ["a break end", focusEnv("focus.break_ended")],
  ])("shows no thinking bridge on %s", async (_name, env) => {
    const caller = callerWith(true);
    running(caller.call(turnOf(env, 7)));
    await vi.advanceTimersByTimeAsync(0);

    expect(turnOutput.thinkingStart).not.toHaveBeenCalled();

    webSocketTurns.rendered("7");
    await vi.advanceTimersByTimeAsync(0);
  });

  it("shows no thinking bridge when the filler pool is empty", async () => {
    turnOutput.hasFiller.mockReturnValue(false);
    const caller = callerWith(true);
    running(caller.call(turnOf(userEnv(), 7)));
    await vi.advanceTimersByTimeAsync(0);

    expect(turnOutput.thinkingStart).not.toHaveBeenCalled();

    webSocketTurns.rendered("7");
    await vi.advanceTimersByTimeAsync(0);
  });

  it.each(EXITS)("%s ends the thinking bridge exactly once", async (_label, _outcome, exit) => {
    await runToExit(exit);

    expect(turnOutput.thinkingStart).toHaveBeenCalledTimes(1);
    expect(turnOutput.thinkingEnd).toHaveBeenCalledTimes(1);
  });
});
