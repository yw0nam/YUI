/**
 * dispatcher.noticed.test.ts — the noticed family's rules: paced, held by do-not-disturb, waits for
 * presence, ranks in the room and has no expiry.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeekConfig } from "../config/validators/avatar/types";
import type { BackendCaller } from "./backend/backend-caller";
import { type BusEnvelope, createEventBus, type EventBus } from "./core/event-bus";
import { createGuardrails } from "./core/guardrails";
import { createDispatcher, type Dispatcher, type DispatcherDeps } from "./dispatcher";
import {
  createDefaultAddressedChain,
  type DeferredCall,
  makeDeferredBackendCaller,
  makeLogger,
  NOW,
  permissiveGuardrailsConfig,
} from "./test-helpers";
import { createTurnLog } from "./turn/turn";

const PEEK_CONFIG: PeekConfig = {
  side_out_frac: 0.28,
  side_in_frac: 0.23,
  inset_frac: 0.12,
  mirror_side: "right",
};

const noticed = (payload: Record<string, unknown> = {}): BusEnvelope => ({
  source: "noticing",
  event_name: "proactive.noticed",
  ts: NOW,
  payload: {
    reason: "stuck",
    label: "Stuck",
    applies: "The same error comes back.",
    moment: "settle",
    window: { app: "Safari", title: "Error 500" },
    ...payload,
  },
});

let bus: EventBus;
let callDeferred: DeferredCall[];
let backendCaller: BackendCaller;
let dispatcher: Dispatcher;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  bus = createEventBus();
  callDeferred = [];
  backendCaller = makeDeferredBackendCaller(callDeferred);
});
afterEach(() => {
  dispatcher?.stop();
  vi.useRealTimers();
});

function make(extra: Partial<DispatcherDeps>): Dispatcher {
  dispatcher = createDispatcher({
    bus,
    renderer: {
      applyDirective: vi.fn(),
      setPerchTarget: vi.fn(),
      setPeekTarget: vi.fn(),
      playMotion: vi.fn(() => null),
    } as never,
    backendCaller,
    guardrails: createGuardrails(permissiveGuardrailsConfig(), { now: () => Date.now() }),
    turnLog: createTurnLog(),
    hasOutstandingSpeech: () => false,
    addressedChain: createDefaultAddressedChain(),
    logger: makeLogger(),
    peekConfig: () => PEEK_CONFIG,
    ...extra,
  } as DispatcherDeps);
  dispatcher.start();
  return dispatcher;
}

describe("dispatcher — the noticed family", () => {
  it("waits under do-not-disturb, the proactive gap and absence as a room entry, ignores payload expiry, and goes out when all clear", async () => {
    let dndOn = true;
    let holding = true;
    let present = false;
    make({
      isDndOn: () => dndOn,
      isPresent: () => present,
      pacer: { isHolding: () => holding, noteTurnStart: () => {} },
    });

    bus.push(noticed({ expires_at: NOW }));
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).not.toHaveBeenCalled();
    expect(dispatcher.waiting().map((e) => e.cls)).toEqual(["room"]);

    dndOn = false;
    await vi.advanceTimersByTimeAsync(20);
    expect(dispatcher.waiting()).toHaveLength(1);
    expect(backendCaller.call).not.toHaveBeenCalled();

    holding = false;
    await vi.advanceTimersByTimeAsync(20);
    expect(dispatcher.waiting()).toHaveLength(1);
    expect(backendCaller.call).not.toHaveBeenCalled();

    present = true;
    await vi.advanceTimersByTimeAsync(20);
    expect(vi.mocked(backendCaller.call)).toHaveBeenCalledOnce();
    expect(vi.mocked(backendCaller.call).mock.calls[0]![0].trigger.event_name).toBe(
      "proactive.noticed",
    );
  });

  it("withdraws a noticed turn waiting for the turn lock when it may no longer be sent", async () => {
    let release!: () => void;
    let maySend = true;
    make({
      turnGate: {
        acquire: () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
        release: vi.fn(),
      },
      maySend: () => maySend,
    } as Partial<DispatcherDeps>);
    bus.push(noticed());
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).not.toHaveBeenCalled();

    maySend = false;
    release();
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).not.toHaveBeenCalled();
  });
});
