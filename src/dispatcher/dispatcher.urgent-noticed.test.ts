/** dispatcher.urgent-noticed.test.ts — the noticed_urgent family dispatches at once and drops when it cannot. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

const tap = (ts: number): BusEnvelope => ({
  source: "os_event_watcher",
  event_name: "proactive.tap_bored",
  ts,
  dnd_override: false,
  payload: { cue_id: "tap_bored", label: "tap" },
});

const focusEnded = (): BusEnvelope => ({
  source: "focus_source",
  event_name: "focus.ended",
  ts: NOW,
  dnd_override: true,
  payload: { planned_min: 25, elapsed_min: 25, ended_early: false },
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

  it.each<[string, Partial<DispatcherDeps>, (dispatcher: Dispatcher) => Promise<void>]>([
    [
      "the backend is degraded",
      {},
      async (dispatcher) => {
        for (let i = 0; i < 3; i++) {
          bus.push(tap(NOW + i));
          await vi.advanceTimersByTimeAsync(20);
          callDeferred[i]!.resolve("network_drop");
          await vi.advanceTimersByTimeAsync(20);
        }
        expect(dispatcher.state()).toBe("degraded");
      },
    ],
    ["the user is away", { isPresent: () => false }, async () => {}],
    ["her speech is still owed", { hasOutstandingSpeech: () => true }, async () => {}],
    [
      "another turn runs",
      {},
      async () => {
        bus.push(tap(NOW));
        await vi.advanceTimersByTimeAsync(20);
        expect(callDeferred).toHaveLength(1);
      },
    ],
    ["a Focus runs", { isDndOn: () => true, isFocusOn: () => true }, async () => {}],
    [
      "a Focus end waits for its retry",
      {},
      async (dispatcher) => {
        bus.push(focusEnded());
        await vi.advanceTimersByTimeAsync(20);
        expect(callDeferred).toHaveLength(1);
        callDeferred[0]!.resolve("network_drop");
        await vi.advanceTimersByTimeAsync(20);
        expect(dispatcher.queue().map((env) => env.event_name)).toEqual(["focus.ended"]);
      },
    ],
  ])("drops an urgent reason while %s", async (_when, extra, setUp) => {
    const { dispatcher, logger } = make(extra);
    await setUp(dispatcher);
    const callsBefore = vi.mocked(backendCaller.call).mock.calls.length;

    bus.push(urgentNoticed());
    await vi.advanceTimersByTimeAsync(20);

    expect(vi.mocked(backendCaller.call)).toHaveBeenCalledTimes(callsBefore);
    expect(dispatcher.waiting()).toEqual([]);
    expect(vi.mocked(logger.warn)).toHaveBeenCalledWith("reason_ended", {
      reason: "danger",
      outcome: "dropped",
      why: "cannot start at once",
    });
    dispatcher.stop();
  });
});
