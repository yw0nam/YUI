/** dispatcher.urgent-noticed.test.ts — the noticed_urgent family dispatches at once and drops when it cannot. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackendCaller } from "./backend/backend-caller";
import { type BusEnvelope, createEventBus, type EventBus } from "./core/event-bus";
import { createGuardrails } from "./core/guardrails";
import { createDispatcher, type DispatcherDeps } from "./dispatcher";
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

const urgentNoticed = (payload: Record<string, unknown> = {}): BusEnvelope => ({
  source: "noticing",
  event_name: "proactive.noticed",
  ts: NOW,
  payload: {
    reason: "danger",
    label: "Danger",
    applies: "Something irreversible is about to happen.",
    does: "Stop and check.",
    moment: "settle",
    urgent: true,
    window: { app: "Safari", title: "Error 500" },
    ...payload,
  },
});

let bus: EventBus;
let callDeferred: DeferredCall[];
let backendCaller: BackendCaller;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  bus = createEventBus();
  callDeferred = [];
  backendCaller = makeDeferredBackendCaller(callDeferred);
});
afterEach(() => {
  vi.useRealTimers();
});

function make(extra: Partial<DispatcherDeps> = {}) {
  const logger = makeLogger();
  const dispatcher = createDispatcher({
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
    logger,
    ...extra,
  } as DispatcherDeps);
  dispatcher.start();
  return { dispatcher, logger };
}

describe("dispatcher — urgent noticed", () => {
  it("sends an urgent noticed turn at once while the proactive gap holds", async () => {
    const { dispatcher } = make({ pacer: { isHolding: () => true, noteTurnStart: () => {} } });

    bus.push(urgentNoticed());
    await vi.advanceTimersByTimeAsync(20);

    expect(vi.mocked(backendCaller.call)).toHaveBeenCalledOnce();
    expect(dispatcher.waiting()).toEqual([]);
    dispatcher.stop();
  });

  it("drops an urgent noticed turn arriving in the same pump as a user message", async () => {
    const { dispatcher, logger } = make();

    bus.push(urgentNoticed());
    bus.push(userEnv("hello"));
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    const trigger = vi.mocked(backendCaller.call).mock.calls[0]![0].trigger;
    expect(trigger.event_name).toBe("user.text_submitted");
    expect(trigger.payload?.waited).toBeUndefined();
    expect(dispatcher.waiting()).toEqual([]);
    expect(vi.mocked(logger.warn)).toHaveBeenCalledWith("reason_ended", {
      reason: "danger",
      outcome: "dropped",
      why: "cannot start at once",
    });
    callDeferred[0]?.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);
    dispatcher.stop();
  });

  it("drops an urgent noticed turn it cannot start now with a reason_ended line", async () => {
    const { dispatcher, logger } = make({ isDndOn: () => true });

    bus.push(urgentNoticed());
    await vi.advanceTimersByTimeAsync(20);

    expect(vi.mocked(backendCaller.call)).not.toHaveBeenCalled();
    expect(dispatcher.waiting()).toEqual([]);
    expect(vi.mocked(logger.warn)).toHaveBeenCalledWith("reason_ended", {
      reason: "danger",
      outcome: "dropped",
      why: "cannot start at once",
    });
    dispatcher.stop();
  });
});
