import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { avatarFixture } from "../../../config/load-test-helpers";
import type { SignalGroup } from "../../../contract";
import type { BackendCaller, TurnOutcome } from "../../../dispatcher/backend/backend-caller";
import { type BusEnvelope, createEventBus } from "../../../dispatcher/core/event-bus";
import { createGuardrails } from "../../../dispatcher/core/guardrails";
import { composePacedPipelineBusy } from "../../../dispatcher/core/paced-pipeline-busy";
import { createProactivePacer } from "../../../dispatcher/core/proactive-pacer";
import { createDispatcher } from "../../../dispatcher/dispatcher";
import {
  createDefaultAddressedChain,
  makeLogger,
  NOW,
  permissiveGuardrailsConfig,
  SIGNAL_ENVELOPE,
} from "../../../dispatcher/test-helpers";
import { createTurnLog } from "../../../dispatcher/turn/turn";
import { createMilestoneSource, createProactiveSource } from "../../../features/proactive";
import type { SignalsBatch } from "../../../io/bridge/inbox/signals-inbox";
import type { OsEventListen, OsEventPayload } from "../../../io/window/tauri-listen";
import { createSignalsSource, type SignalsSource } from "./signals-source";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

it("restores signals after a failed milestone turn is dropped", async () => {
  const handlers = new Set<(event: { payload: OsEventPayload }) => void>();
  const listen: OsEventListen = async (_event, handler) => {
    handlers.add(handler);
    return () => {
      handlers.delete(handler);
    };
  };
  const tick = (os_idle_ms: number) => {
    for (const handler of handlers)
      handler({ payload: { event_name: "os_idle_tick", ts: Date.now(), data: { os_idle_ms } } });
  };
  const milestoneHandlers = new Set<(event: { payload: OsEventPayload }) => void>();
  const milestoneListen: OsEventListen = async (_event, handler) => {
    milestoneHandlers.add(handler);
    return () => {
      milestoneHandlers.delete(handler);
    };
  };
  let acceptSignals: ((event: SignalsBatch) => void) | undefined;
  const bus = createEventBus();
  const pacer = createProactivePacer({ getIntervalMs: () => 600_000 });
  const call = vi.fn<BackendCaller["call"]>(async (): Promise<TurnOutcome> => "network_drop");
  let signalsSource: SignalsSource;
  const dispatcher = createDispatcher({
    bus,
    peekConfig: () => avatarFixture().peek,
    pacer,
    backendCaller: { call },
    guardrails: createGuardrails(permissiveGuardrailsConfig()),
    turnLog: createTurnLog(),
    renderer: {} as never,
    hasOutstandingSpeech: () => false,
    addressedChain: createDefaultAddressedChain(),
    logger: makeLogger(),
    onTurnDropped: (env) => signalsSource.restore(env),
    drainSignals: () => signalsSource.drain(),
    restoreSignals: (env) => signalsSource.restore(env),
  });
  const pipelineBusy = {
    isBusy: dispatcher.isPipelineBusy,
    subscribe: dispatcher.subscribePipelineBusy,
  };
  const paced = composePacedPipelineBusy({ pipelineBusy, hold: pacer });
  signalsSource = createSignalsSource({
    bus,
    presentMaxIdleMs: () => 10_000,
    isEnabled: () => true,
    listen,
    onInbox: (cb) => {
      acceptSignals = cb;
      return () => {};
    },
    isPipelineBusy: paced.isBusy,
    isUrgentPipelineBusy: pipelineBusy.isBusy,
    subscribeUrgentPipelineBusy: pipelineBusy.subscribe,
  });
  await signalsSource.start();
  dispatcher.start();
  tick(20_000);
  const group: SignalGroup = { envelope: SIGNAL_ENVELOPE, items: [{ message: "ready" }] };
  acceptSignals?.({ signals: group.items, envelope: group.envelope, ts: NOW });
  const milestone = createMilestoneSource({
    bus,
    presentMaxIdleMs: () => 10_000,
    isEnabled: () => true,
    drainSignals: signalsSource.drain,
    lastTogether: { get: () => ({ at: null }), record: () => {} },
    firedStorage: { load: () => ({}), save: () => {} },
    listen: milestoneListen,
  });
  await milestone.start();
  for (const handler of milestoneHandlers)
    handler({ payload: { event_name: "os_idle_tick", ts: Date.now(), data: { os_idle_ms: 500 } } });
  await vi.advanceTimersByTimeAsync(50);
  expect(call).toHaveBeenCalledTimes(1);
  expect(call.mock.calls[0]![0].trigger.event_name).toBe("time_milestone.first_activity");
  expect(
    dispatcher.recentDrops().map(({ event_name, reason }) => ({ event_name, reason })),
  ).toEqual([{ event_name: "time_milestone.first_activity", reason: "network_drop" }]);
  expect(signalsSource.drain()).toEqual([group]);
  dispatcher.stop();
  signalsSource.stop();
  milestone.stop();
  pacer.stop();
});

it("sends the batched groups with the turn that takes the free slot, and keeps them buffered while the gap holds", async () => {
  const handlers = new Set<(event: { payload: OsEventPayload }) => void>();
  const listen: OsEventListen = async (_event, handler) => {
    handlers.add(handler);
    return () => {
      handlers.delete(handler);
    };
  };
  const tick = (os_idle_ms: number) => {
    for (const handler of handlers)
      handler({ payload: { event_name: "os_idle_tick", ts: Date.now(), data: { os_idle_ms } } });
  };
  let acceptSignals: ((event: SignalsBatch) => void) | undefined;
  const bus = createEventBus();
  const pacer = createProactivePacer({ getIntervalMs: () => 600_000 });
  const call = vi.fn<BackendCaller["call"]>(async (): Promise<TurnOutcome> => "ok");
  let signalsSource: SignalsSource;
  const dispatcher = createDispatcher({
    bus,
    peekConfig: () => avatarFixture().peek,
    pacer,
    backendCaller: { call },
    guardrails: createGuardrails(permissiveGuardrailsConfig()),
    turnLog: createTurnLog(),
    renderer: {} as never,
    hasOutstandingSpeech: () => false,
    addressedChain: createDefaultAddressedChain(),
    logger: makeLogger(),
    onTurnDropped: (env) => signalsSource.restore(env),
    drainSignals: () => signalsSource.drain(),
    restoreSignals: (env) => signalsSource.restore(env),
  });
  const pipelineBusy = {
    isBusy: dispatcher.isPipelineBusy,
    subscribe: dispatcher.subscribePipelineBusy,
  };
  const paced = composePacedPipelineBusy({ pipelineBusy, hold: pacer });
  const proactive = createProactiveSource({
    bus,
    presentMaxIdleMs: () => 10_000,
    getCues: () => [{ id: "mid_check", label: "mid", context: "", idle_min: 1, enabled: true }],
    isEnabled: () => true,
    listen,
  });
  signalsSource = createSignalsSource({
    bus,
    presentMaxIdleMs: () => 10_000,
    isEnabled: () => true,
    listen,
    onInbox: (cb) => {
      acceptSignals = cb;
      return () => {};
    },
    isPipelineBusy: paced.isBusy,
    isUrgentPipelineBusy: pipelineBusy.isBusy,
    subscribeUrgentPipelineBusy: pipelineBusy.subscribe,
  });
  await proactive.start();
  await signalsSource.start();
  dispatcher.start();
  tick(20_000);
  vi.setSystemTime(NOW + 120_000);
  const group: SignalGroup = { envelope: SIGNAL_ENVELOPE, items: [{ message: "ready" }] };
  acceptSignals?.({ signals: group.items, envelope: group.envelope, ts: NOW + 120_000 });
  tick(100);
  await vi.advanceTimersByTimeAsync(50);
  expect(call).toHaveBeenCalledTimes(1);
  expect(call.mock.calls[0]![0].trigger).toMatchObject({
    event_name: "proactive.mid_check",
    payload: { signals: [group] },
  });

  // The turn anchored the gap: a group arriving now stays buffered.
  const later: SignalGroup = { envelope: { ...SIGNAL_ENVELOPE, event_id: "run-2" }, items: [] };
  acceptSignals?.({ signals: later.items, envelope: later.envelope, ts: NOW + 120_000 });
  await vi.advanceTimersByTimeAsync(50);
  expect(call).toHaveBeenCalledTimes(1);
  expect(dispatcher.recentDrops()).toEqual([]);
  expect(signalsSource.drain()).toEqual([later]);
  dispatcher.stop();
  proactive.stop();
  signalsSource.stop();
  pacer.stop();
});

const envelopeOf = (id: number) => ({ ...SIGNAL_ENVELOPE, event_id: `run-${id}` });

function setupRestore() {
  const pushed: BusEnvelope[] = [];
  const handlers = new Set<(event: { payload: OsEventPayload }) => void>();
  const listen: OsEventListen = async (_event, handler) => {
    handlers.add(handler);
    return () => {
      handlers.delete(handler);
    };
  };
  let acceptSignals: ((event: SignalsBatch) => void) | undefined;
  const src = createSignalsSource({
    bus: {
      push: (env) => {
        pushed.push(env);
        return true;
      },
    },
    presentMaxIdleMs: () => 10_000,
    isEnabled: () => true,
    listen,
    onInbox: (cb) => {
      acceptSignals = cb;
      return () => {};
    },
  });
  return {
    src,
    pushed,
    emitIdle: (os_idle_ms: number) => {
      for (const handler of handlers)
        handler({ payload: { event_name: "os_idle_tick", ts: NOW, data: { os_idle_ms } } });
    },
    emitInbox: (group: SignalGroup) =>
      acceptSignals?.({
        envelope: group.envelope,
        signals: group.items,
        ts: NOW,
        ...(group.plugin ? { plugin: group.plugin } : {}),
      }),
  };
}

it("restores groups ahead of existing groups by delivery and keeps newer duplicates", async () => {
  const s = setupRestore();
  await s.src.start();
  s.emitIdle(20_000);
  const firstBatched = { envelope: envelopeOf(1), items: [{ id: 1 }] };
  const secondBatched = {
    envelope: { ...envelopeOf(2), delivery: "batched" as const },
    items: [{ id: 2 }],
  };
  s.emitInbox(firstBatched);
  s.emitInbox(secondBatched);
  const bufferedUrgent = {
    envelope: { ...envelopeOf(6), delivery: "urgent" as const },
    items: [{ id: 6 }],
  };
  s.emitInbox(bufferedUrgent);
  const urgent = {
    envelope: { ...envelopeOf(3), delivery: "urgent" as const },
    items: [{ id: 3 }],
  };
  const restoredBatch = {
    envelope: { ...envelopeOf(4), delivery: "batched" as const },
    items: [{ id: 4 }],
  };
  const thirdBatched = { envelope: envelopeOf(5), items: [{ id: 5 }] };
  s.src.restore({
    source: "timer_scheduler",
    event_name: "signals.batch",
    ts: NOW,
    payload: {
      signals: [urgent, restoredBatch, thirdBatched, { ...firstBatched, items: [{ id: 99 }] }],
    },
  });
  s.emitIdle(100);
  expect(s.pushed.map((env) => [env.event_name, env.payload?.signals])).toEqual([
    ["signals.urgent_catchup", [urgent, bufferedUrgent]],
  ]);
  expect(s.src.drain()).toEqual([restoredBatch, thirdBatched, firstBatched, secondBatched]);
  s.src.stop();
});

it("drops a restored batched group while the same plugin's same-id group waits in the urgent buffer", async () => {
  const s = setupRestore();
  await s.src.start();
  s.emitIdle(20_000); // away
  const urgent = {
    envelope: { ...envelopeOf(1), delivery: "urgent" as const },
    items: [{ id: 1 }],
    plugin: "p",
  };
  s.emitInbox(urgent);
  const stale = { envelope: envelopeOf(1), items: [{ id: 99 }], plugin: "p" };
  s.src.restore({
    source: "timer_scheduler",
    event_name: "signals.batch",
    ts: NOW,
    payload: { signals: [stale] },
  });
  expect(s.src.peek()).toEqual([urgent]);
  s.emitIdle(100);
  expect(s.pushed.map((env) => [env.event_name, env.payload?.signals])).toEqual([
    ["signals.urgent_catchup", [urgent]],
  ]);
  s.src.stop();
});

it("restoring a batched group into an empty buffer arms delivery", async () => {
  const s = setupRestore();
  await s.src.start();
  s.emitIdle(100);
  const group = {
    envelope: { ...SIGNAL_ENVELOPE, delivery: "batched" as const },
    items: [{ id: 1 }],
  };
  s.src.restore({
    source: "timer_scheduler",
    event_name: "signals.batch",
    ts: NOW,
    payload: { signals: [group] },
  });
  await vi.advanceTimersByTimeAsync(300_000);
  expect(s.pushed).toEqual([]);
  await vi.advanceTimersByTimeAsync(30 * 60_000 - 300_000);
  expect(s.pushed.map((env) => [env.event_name, env.payload?.signals])).toEqual([
    ["signals.batch", [group]],
  ]);
  s.src.stop();
});
