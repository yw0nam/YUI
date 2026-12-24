/**
 * dispatcher.noticed.test.ts — the noticed family's rules: paced, held by do-not-disturb, waits for
 * presence, ranks in the room and has no expiry.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeekConfig } from "../config/validators/avatar/types";
import type { SignalGroup } from "../contract";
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
  userEnv,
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

  it("drops a waiting reason that may no longer go from a typed message's waited list", async () => {
    let dndOn = true;
    let allowed = true;
    const end = vi.fn();
    make({
      isDndOn: () => dndOn,
      maySend: (env: BusEnvelope) => env.source !== "noticing" || allowed,
      candidates: { held: vi.fn(), end },
    } as Partial<DispatcherDeps>);

    bus.push(noticed({ reason: "stuck" }));
    await vi.advanceTimersByTimeAsync(20);
    dndOn = false;
    allowed = false;

    bus.push(userEnv("remember this"));
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    const trigger = vi.mocked(backendCaller.call).mock.calls[0]![0].trigger;
    expect(trigger.payload).toMatchObject({ text: "remember this" });
    expect(trigger.payload).not.toHaveProperty("waited");
    expect(end).toHaveBeenCalledWith(expect.anything(), "dropped", "withdrawn", expect.any(String));
    callDeferred[0]?.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);
  });

  it("sends the sendable candidate when a bundled reason may no longer go", async () => {
    let releaseGate!: () => void;
    let allowed = true;
    const end = vi.fn();
    make({
      isPresent: () => true,
      turnGate: {
        acquire: () =>
          new Promise<void>((resolve) => {
            releaseGate = resolve;
          }),
        release: vi.fn(),
      },
      maySend: (env: BusEnvelope) =>
        env.source !== "noticing" || env.payload?.reason !== "bad" || allowed,
      candidates: { held: vi.fn(), end },
    } as Partial<DispatcherDeps>);

    bus.push(noticed({ reason: "good" }));
    bus.push(noticed({ reason: "bad", ts: NOW + 1 }));
    await vi.advanceTimersByTimeAsync(20);
    allowed = false;
    releaseGate();

    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    const trigger = vi.mocked(backendCaller.call).mock.calls[0]![0].trigger;
    expect(trigger.payload).toMatchObject({ reason: "good" });
    expect(trigger.payload).not.toHaveProperty("waited");
    expect(end).toHaveBeenCalledWith(expect.anything(), "dropped", "withdrawn", expect.any(String));
    callDeferred[0]?.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);
  });

  it("puts the other candidate back and restores its groups once when the top may no longer go", async () => {
    let releaseGate!: () => void;
    let allowed = true;
    let dndOn = false;
    const end = vi.fn();
    const groups: SignalGroup[] = [
      {
        envelope: {
          source: "plugin",
          title: "Mail",
          delivery: "batch",
          event_id: "sig:1",
        } as never,
        items: [{ text: "one" }],
      },
    ];
    const restoreSignals = vi.fn();
    make({
      isPresent: () => true,
      isDndOn: () => dndOn,
      turnGate: {
        acquire: () =>
          new Promise<void>((resolve) => {
            releaseGate = resolve;
          }),
        release: vi.fn(),
      },
      maySend: (env: BusEnvelope) =>
        env.source !== "noticing" || env.payload?.reason !== "bad" || allowed,
      candidates: { held: vi.fn(), end },
      drainSignals: () => groups.splice(0),
      restoreSignals,
    } as Partial<DispatcherDeps>);

    bus.push(noticed({ reason: "bad" }));
    bus.push(noticed({ reason: "good", ts: NOW + 1 }));
    await vi.advanceTimersByTimeAsync(20);
    allowed = false;
    dndOn = true;
    releaseGate();

    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).not.toHaveBeenCalled();
    expect(restoreSignals).toHaveBeenCalledOnce();
    expect(dispatcher.waiting()).toHaveLength(1);
    expect(end).toHaveBeenCalledWith(expect.anything(), "dropped", "withdrawn", expect.any(String));
  });
});
