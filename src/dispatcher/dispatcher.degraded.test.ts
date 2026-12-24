/**
 * dispatcher.degraded.test.ts — degraded state after 3 consecutive backend call failures.
 *
 * Scope:
 *  - Entering/exiting 'degraded' on consecutive backend_caller failures/successes.
 *  - While degraded: non-user tier2 is dropped (degraded_drop), user turns still reach
 *    backend_caller (judgment stays with the backend), and tier1 keeps rendering locally.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeekConfig } from "../config/validators/avatar/types";
import type { Logger } from "../logger";
import type { BackendCaller, TurnOutcome } from "./backend/backend-caller";
import { type BusEnvelope, createEventBus, type EventBus } from "./core/event-bus";
import { createGuardrails, type Guardrails } from "./core/guardrails";
import { createDispatcher, type Dispatcher } from "./dispatcher";
import {
  createDefaultAddressedChain,
  type DeferredCall,
  env,
  makeDeferredBackendCaller,
  makeLogger,
  NOW,
  permissiveGuardrailsConfig,
} from "./test-helpers";
import { createTurnLog, type TurnLog } from "./turn/turn";

const PEEK_CONFIG: PeekConfig = {
  side_out_frac: 0.28,
  side_in_frac: 0.23,
  inset_frac: 0.12,
  mirror_side: "right",
};

let bus: EventBus;
let applyDirective: ReturnType<typeof vi.fn>;
let setPerchTarget: ReturnType<typeof vi.fn>;
let setPeekTarget: ReturnType<typeof vi.fn>;
let playMotion: ReturnType<typeof vi.fn>;
let renderer: {
  applyDirective: typeof applyDirective;
  setPerchTarget: typeof setPerchTarget;
  setPeekTarget: typeof setPeekTarget;
  cutArmchair: () => void;
  playMotion: typeof playMotion;
};
let peekEnter: ReturnType<typeof vi.fn<() => Promise<void>>>;
let peekExit: ReturnType<typeof vi.fn<() => Promise<void>>>;
let callDeferred: DeferredCall[];
let backendCaller: BackendCaller;
let guardrails: Guardrails;
let dispatcher: Dispatcher;
let logger: Logger;
let turnLog: TurnLog;
let restoreSignals: ReturnType<typeof vi.fn<(env: BusEnvelope) => void>>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  bus = createEventBus();
  applyDirective = vi.fn();
  setPerchTarget = vi.fn();
  setPeekTarget = vi.fn();
  playMotion = vi.fn(() => null);
  peekEnter = vi.fn().mockResolvedValue(undefined);
  peekExit = vi.fn().mockResolvedValue(undefined);
  renderer = {
    cutArmchair: vi.fn(),
    applyDirective,
    setPerchTarget,
    setPeekTarget,
    playMotion,
  };
  callDeferred = [];
  backendCaller = makeDeferredBackendCaller(callDeferred);
  guardrails = createGuardrails(permissiveGuardrailsConfig(), { now: () => Date.now() });
  logger = makeLogger();
  turnLog = createTurnLog();
  restoreSignals = vi.fn<(env: BusEnvelope) => void>();
  const deps = {
    bus,
    renderer: renderer as never,
    backendCaller,
    guardrails,
    turnLog,
    hasOutstandingSpeech: () => false,
    addressedChain: createDefaultAddressedChain(),
    peek: { enter: peekEnter, exit: peekExit },
    logger,
    peekConfig: () => PEEK_CONFIG,
    restoreSignals,
  };
  dispatcher = createDispatcher(deps);
});
afterEach(() => {
  dispatcher.stop();
  vi.useRealTimers();
});

describe("dispatcher — degraded state (3 consecutive backend call failures)", () => {
  /** non-user tier2 firing (os_event_watcher, no dnd_override) — suppressed while degraded. */
  function nonUserEnv(over: Partial<BusEnvelope> = {}): BusEnvelope {
    return {
      source: "os_event_watcher",
      event_name: "proactive.tap_bored",
      ts: NOW,
      dnd_override: false,
      ...over,
    };
  }

  /** drives one non-user backend call to resolution with the given result. */
  async function runOneCall(idx: number, ts: number, result: TurnOutcome) {
    bus.push(nonUserEnv({ ts }));
    await vi.advanceTimersByTimeAsync(20);
    callDeferred[idx].resolve(result);
    await vi.advanceTimersByTimeAsync(20);
  }

  it("stays out of degraded after only 2 consecutive failures", async () => {
    dispatcher.start();
    await runOneCall(0, NOW, "network_drop");
    await runOneCall(1, NOW + 1, "network_drop");
    expect(dispatcher.state()).not.toBe("degraded");
  });

  it("enters degraded on the 3rd consecutive backend call failure", async () => {
    dispatcher.start();
    await runOneCall(0, NOW, "network_drop");
    await runOneCall(1, NOW + 1, "network_drop");
    await runOneCall(2, NOW + 2, "network_drop");
    expect(dispatcher.state()).toBe("degraded");
  });

  it("a successful call resets the consecutive-failure counter", async () => {
    dispatcher.start();
    await runOneCall(0, NOW, "network_drop");
    await runOneCall(1, NOW + 1, "ok");
    await runOneCall(2, NOW + 2, "network_drop");
    await runOneCall(3, NOW + 3, "network_drop");
    // only 2 consecutive failures since the reset — not yet degraded.
    expect(dispatcher.state()).not.toBe("degraded");
  });

  it("superseded_by_user outcomes do not count toward the consecutive-failure threshold", async () => {
    dispatcher.start();
    await runOneCall(0, NOW, "network_drop");
    await runOneCall(1, NOW + 1, "superseded_by_user");
    await runOneCall(2, NOW + 2, "network_drop");
    // 2 real failures + 1 excluded supersede — not degraded.
    expect(dispatcher.state()).not.toBe("degraded");
  });

  it("a skill turn too large to send is not a backend failure", async () => {
    dispatcher.start();
    await runOneCall(0, NOW, "skill_too_large");
    await runOneCall(1, NOW + 1, "skill_too_large");
    await runOneCall(2, NOW + 2, "skill_too_large");
    expect(dispatcher.state()).toBe("running");
  });

  it("while degraded, a non-user tier2 event is dropped as degraded_drop without reaching backendCaller", async () => {
    dispatcher.start();
    await runOneCall(0, NOW, "network_drop");
    await runOneCall(1, NOW + 1, "network_drop");
    await runOneCall(2, NOW + 2, "network_drop");
    expect(dispatcher.state()).toBe("degraded");

    const callsBefore = (backendCaller.call as ReturnType<typeof vi.fn>).mock.calls.length;
    bus.push(nonUserEnv({ ts: NOW + 100 }));
    await vi.advanceTimersByTimeAsync(20);
    expect((backendCaller.call as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callsBefore);
    expect(dispatcher.recentDrops(5).some((d) => d.reason === "degraded_drop")).toBe(true);
  });

  it("while degraded, a signals.batch turn gives its groups back instead of dropping them", async () => {
    dispatcher.start();
    await runOneCall(0, NOW, "network_drop");
    await runOneCall(1, NOW + 1, "network_drop");
    await runOneCall(2, NOW + 2, "network_drop");
    expect(dispatcher.state()).toBe("degraded");

    const callsBefore = (backendCaller.call as ReturnType<typeof vi.fn>).mock.calls.length;
    const signals = [
      {
        envelope: {
          source: "n8n",
          event_type: "workflow_done",
          delivery: "batched" as const,
          event_id: "run-1",
          occurred_at: 1_787_449_000_000,
        },
        items: [{ ok: true }],
      },
    ];
    bus.push({
      source: "timer_scheduler",
      event_name: "signals.batch",
      ts: NOW + 100,
      payload: { signals },
    });
    await vi.advanceTimersByTimeAsync(20);

    expect((backendCaller.call as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callsBefore);
    expect(restoreSignals).toHaveBeenCalledOnce();
    expect(restoreSignals.mock.calls[0]![0]).toMatchObject({
      event_name: "signals.batch",
      payload: { signals },
    });
    expect(
      dispatcher
        .recentDrops(5)
        .some((drop) => drop.event_name === "signals.batch" && drop.reason === "degraded_drop"),
    ).toBe(false);
  });

  it("while degraded, user.text_submitted still reaches backendCaller (judgment stays with the backend)", async () => {
    dispatcher.start();
    await runOneCall(0, NOW, "network_drop");
    await runOneCall(1, NOW + 1, "network_drop");
    await runOneCall(2, NOW + 2, "network_drop");
    expect(dispatcher.state()).toBe("degraded");

    const callsBefore = (backendCaller.call as ReturnType<typeof vi.fn>).mock.calls.length;
    bus.push(env({ ts: NOW + 100 })); // user.text_submitted, dnd_override: true
    await vi.advanceTimersByTimeAsync(20);
    expect((backendCaller.call as ReturnType<typeof vi.fn>).mock.calls.length).toBe(
      callsBefore + 1,
    );
  });

  it("exits degraded back to running on the first successful backend call", async () => {
    dispatcher.start();
    await runOneCall(0, NOW, "network_drop");
    await runOneCall(1, NOW + 1, "network_drop");
    await runOneCall(2, NOW + 2, "network_drop");
    expect(dispatcher.state()).toBe("degraded");

    bus.push(env({ ts: NOW + 100 })); // user turn still goes through while degraded
    await vi.advanceTimersByTimeAsync(20);
    const idx = callDeferred.length - 1;
    callDeferred[idx].resolve("ok");
    await vi.advanceTimersByTimeAsync(20);
    expect(dispatcher.state()).toBe("running");
  });

  it("tier1 events still render locally while degraded", async () => {
    dispatcher.start();
    await runOneCall(0, NOW, "network_drop");
    await runOneCall(1, NOW + 1, "network_drop");
    await runOneCall(2, NOW + 2, "network_drop");
    expect(dispatcher.state()).toBe("degraded");

    applyDirective.mockClear();
    bus.push(env({ event_name: "user.drag_start", ts: NOW + 100 }));
    await vi.advanceTimersByTimeAsync(20);
    expect(applyDirective).toHaveBeenCalled();
  });
});
