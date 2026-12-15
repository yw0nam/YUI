/**
 * dispatcher.websocket.test.ts — a WebSocket turn reads as running for as long as the backend works.
 *
 * The real dispatcher over the real backend caller on WebSocket. The busy edge the composer and
 * the message plate follow is the backend call being open, and on WebSocket the call is open from
 * the frame going out to the turn's turn_end.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guardrailsFixture } from "../config/load-test-helpers";
import type { PeekConfig } from "../config/validators/avatar/types";
import type { EndpointsConfig } from "../contract";

import { type BusEnvelope, createEventBus, type EventBus } from "./core/event-bus";
import { createGuardrails } from "./core/guardrails";
import { createDispatcher, type Dispatcher } from "./dispatcher";
import {
  CONFIG,
  createTestBackendCaller as createBackendCaller,
  createDefaultAddressedChain,
  makeLogger,
  makeTurnOutput,
  userEnv,
} from "./test-helpers";
import { createTurnLog } from "./turn/turn";
import { createWebSocketTurns, type WebSocketTurns } from "./turn/websocket-turn";

const WEBSOCKET_CONFIG: EndpointsConfig = { ...CONFIG, chat_api: "websocket" };

const PEEK_CONFIG: PeekConfig = {
  side_out_frac: 0.28,
  side_in_frac: 0.23,
  inset_frac: 0.12,
  mirror_side: "right",
};

let bus: EventBus;
let dispatcher: Dispatcher;
let webSocketTurns: WebSocketTurns;
let sentIds: string[];
let busyEdges: boolean[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_717_000_000_000);
  bus = createEventBus();
  webSocketTurns = createWebSocketTurns();
  sentIds = [];
  busyEdges = [];
  const backendCaller = createBackendCaller({
    config: WEBSOCKET_CONFIG,
    renderer: { applyDirective: vi.fn() } as never,
    getApiKey: async () => "k",
    getFetch: async () => undefined,
    turnOutput: makeTurnOutput(),
    webSocketTurn: (frame) => {
      sentIds.push(frame.turn_id);
      return true;
    },
    onWebSocketTurnSent: webSocketTurns.opened,
    onWebSocketTurnCut: () => webSocketTurns.cut(),
    webSocketTurns,
    onWebSocketClientNotReady: () => () => {},
    logger: makeLogger(),
  });
  dispatcher = createDispatcher({
    bus,
    renderer: {
      applyDirective: vi.fn(),
      setPerchTarget: vi.fn(),
      setPeekTarget: vi.fn(),
      playMotion: vi.fn(() => null),
    } as never,
    backendCaller,
    guardrails: createGuardrails({
      debounce_ms: { os_event_watcher: 0, user_input_source: 0, screen_watcher: 5_000 },
      rate_limit: {
        window_ms: 3_600_000,
        tier2_max: 1000,
        urgent_max: 1000,
        addressed_chain_max: 2,
      },
      attachments: guardrailsFixture().attachments,
    }),
    turnLog: createTurnLog(),
    hasOutstandingSpeech: () => false,
    addressedChain: createDefaultAddressedChain(),
    peekConfig: () => PEEK_CONFIG,
    logger: makeLogger(),
  });
  dispatcher.subscribeBusy((busy) => busyEdges.push(busy));
});

afterEach(() => {
  dispatcher.stop();
  vi.useRealTimers();
});

describe("dispatcher — a WebSocket turn in flight", () => {
  it("stays busy from the frame going out to the turn's turn_end", async () => {
    dispatcher.start();
    bus.push(userEnv() as BusEnvelope);
    await vi.advanceTimersByTimeAsync(20);

    expect(sentIds).toHaveLength(1);
    expect(busyEdges).toEqual([true]);

    webSocketTurns.rendered(sentIds[0]!);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(busyEdges).toEqual([true]);
    expect(dispatcher.inFlight()).not.toBeNull();

    webSocketTurns.ended(sentIds[0]!);
    await vi.advanceTimersByTimeAsync(20);

    expect(busyEdges).toEqual([true, false]);
    expect(dispatcher.inFlight()).toBeNull();
  });
});
