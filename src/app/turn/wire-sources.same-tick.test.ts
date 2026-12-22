/**
 * wire-sources.same-tick.test.ts — one idle tick due for both the idle check-in and the schedule greeting.
 *
 * Pins the full pipeline the way bootstrap composes it: the real proactive, schedule and milestone
 * sources over the shared `os_event` channel (proactive registered first), the real event
 * bus, dispatcher and proactive pacer. Faked: the Tauri channel, the clock (fake timers) and
 * the backend turn runner.
 *
 * The user-visible behaviour: both wait in the dispatcher's list for the same free slot and go
 * out as one turn, the greeting on top — neither is lost to the gap the other's turn anchors.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type BusEnvelope, createEventBus } from "../../dispatcher/core/event-bus";
import { createGuardrails } from "../../dispatcher/core/guardrails";
import { createProactivePacer } from "../../dispatcher/core/proactive-pacer";
import { createDispatcher } from "../../dispatcher/dispatcher";
import {
  createDefaultAddressedChain,
  type DeferredCall,
  makeDeferredBackendCaller,
  makeLogger,
  permissiveGuardrailsConfig,
} from "../../dispatcher/test-helpers";
import { createTurnLog } from "../../dispatcher/turn/turn";
import type { ScheduleSource } from "../../features/proactive";
import type { OsEventListen, OsEventPayload } from "../../io/window/tauri-listen";
import type { ProactiveSettings } from "../../settings/cues/proactive-settings";
import type { ScheduleSettings } from "../../settings/cues/schedule-settings";
import { wireDispatcherSources } from "./wire-sources";

// The fake Tauri channel every real source subscribes to.
const channel = vi.hoisted(() => {
  const handlers = new Map<string, Set<(e: { payload: OsEventPayload }) => void>>();
  const waiters: Array<{ event: string; count: number; resolve: () => void }> = [];
  const settle = (): void => {
    for (let i = waiters.length - 1; i >= 0; i--) {
      const waiter = waiters[i];
      if ((handlers.get(waiter.event)?.size ?? 0) >= waiter.count) {
        waiters.splice(i, 1);
        waiter.resolve();
      }
    }
  };
  return {
    listen: (async (event: string, handler: (e: { payload: OsEventPayload }) => void) => {
      let set = handlers.get(event);
      if (!set) {
        set = new Set();
        handlers.set(event, set);
      }
      set.add(handler);
      settle();
      return () => {
        set.delete(handler);
      };
    }) as OsEventListen,
    emit: (event: string, payload: unknown) => {
      for (const h of handlers.get(event) ?? []) h({ payload: payload as OsEventPayload });
    },
    /** Resolves once `count` handlers are registered on `event`. */
    waitFor: (event: string, count: number): Promise<void> => {
      if ((handlers.get(event)?.size ?? 0) >= count) return Promise.resolve();
      return new Promise<void>((resolve) => waiters.push({ event, count, resolve }));
    },
    reset: () => {
      handlers.clear();
      waiters.length = 0;
    },
  };
});

vi.mock("../../io/window/tauri-listen", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../io/window/tauri-listen")>();
  return {
    ...actual,
    resolveTauriListen: async () => channel.listen,
    // The real subscribeOsEvent closes over the real resolver, so inject the fake listen directly.
    subscribeOsEvent: (params: Parameters<typeof actual.subscribeOsEvent>[0]) =>
      actual.subscribeOsEvent({ ...params, listen: channel.listen }),
  };
});

const PRESENT_MAX = 10_000;
/** The proactive gap interval: a turn anchors the window for this long. */
const GAP_MS = 5 * 60_000;

const PROACTIVE_SETTINGS: ProactiveSettings = {
  enabled: true,
  entries: [{ id: "check_in", label: "Check-in", context: "ctx", enabled: true, idle_min: 30 }],
};
const SCHEDULE_SETTINGS: ScheduleSettings = {
  enabled: true,
  entries: [{ id: "morning", label: "Morning", context: "ctx", time: "09:00", enabled: true }],
};

const idleTick = (os_idle_ms: number): OsEventPayload => ({
  event_name: "os_idle_tick",
  ts: 0,
  data: { os_idle_ms },
});

/** In-memory localStorage with the milestone already marked fired for 2026-5-15. */
function memoryStorage(seed: Record<string, string>): Storage {
  const backing = new Map(Object.entries(seed));
  return {
    getItem: (key: string) => backing.get(key) ?? null,
    setItem: (key: string, value: string) => void backing.set(key, value),
    removeItem: (key: string) => void backing.delete(key),
    clear: () => backing.clear(),
    key: () => null,
    get length() {
      return backing.size;
    },
  } as Storage;
}

/**
 * The pipeline the way bootstrap composes it: real bus, dispatcher, pacer, guardrails and
 * turn ledger; the proactive, schedule and milestone sources wired by wireDispatcherSources;
 * only the turn runner deferred (a backend call that never answers keeps the turn in flight,
 * as in production). Returns the measured turn-start order and drop log.
 */
function startPipeline(): {
  startOrder: string[];
  drops: Array<{ event_name: string; reason: string }>;
  completeTurn: () => void;
  stop: () => void;
} {
  const bus = createEventBus();
  const pacer = createProactivePacer({ getIntervalMs: () => GAP_MS });
  const callDeferred: DeferredCall[] = [];
  const startOrder: string[] = [];
  const drops: Array<{ event_name: string; reason: string }> = [];
  let schedule: Pick<ScheduleSource, "markSpoken"> | null = null;
  const dispatcher = createDispatcher({
    bus,
    renderer: {
      applyDirective: vi.fn(),
      setPerchTarget: vi.fn(),
      setPeekTarget: vi.fn(),
      playMotion: vi.fn(() => null),
      getCurrentMotion: vi.fn(() => null),
    } as never,
    backendCaller: makeDeferredBackendCaller(callDeferred),
    guardrails: createGuardrails(permissiveGuardrailsConfig(), { now: () => Date.now() }),
    turnLog: createTurnLog(),
    hasOutstandingSpeech: () => false,
    addressedChain: createDefaultAddressedChain(),
    peekConfig: () => ({
      side_out_frac: 0.28,
      side_in_frac: 0.23,
      inset_frac: 0.12,
      mirror_side: "right",
    }),
    pacer,
    logger: makeLogger(),
    onTurnAdmitted: (turn) =>
      startOrder.push(
        [
          turn.trigger.event_name,
          ...((turn.trigger.payload?.waited as BusEnvelope[] | undefined) ?? []).map(
            (e) => e.event_name,
          ),
        ].join(" + "),
      ),
    onTurnDropped: (env, reason) => {
      drops.push({ event_name: env.event_name, reason });
    },
    onTurnSpoken: (env) => schedule?.markSpoken(env),
  });
  dispatcher.start();
  const sources = wireDispatcherSources({
    bus,
    candidates: { held: vi.fn(), end: vi.fn() },
    presenceSettings: { get: () => ({ value: PRESENT_MAX }) },
    proactiveSettings: { get: () => PROACTIVE_SETTINGS },
    scheduleSettings: { get: () => SCHEDULE_SETTINGS },
    agentNotifySettings: { get: () => ({ enabled: false, port: 8770 }) },
    screenSettings: { get: () => ({ enabled: false }) },
    getScreenConfig: () => ({
      prev_dwell_ms: 600000,
      settle_ms: 90000,
      long_session_ms: 2700000,
    }),
    pipelineBusy: { isBusy: () => false, subscribe: () => () => {} },
    pacer,
    hold: { held: () => false, suspended: () => false, subscribe: () => () => {} },
    paceFactor: () => 1,
    onCharacterAddressed: () => () => {},
    onUserTurnRouted: () => () => {},
    submitUser: vi.fn(),
    selfPresetId: "natsume",
    lastTogetherSettings: { get: () => ({ at: null }), record: () => {} },
  });
  schedule = sources.scheduleSource;
  /** Complete the in-flight backend call, freeing the dispatcher's single slot for the next fire. */
  const completeTurn = (): void => {
    callDeferred.shift()?.resolve("ok");
  };
  const stop = (): void => {
    dispatcher.stop();
    pacer.stop();
    for (const source of [
      sources.signalsSource,
      sources.proactiveSource,
      sources.scheduleSource,
      sources.milestoneSource,
      sources.screenSource,
      sources.addressedSource,
      sources.routedUserSource,
    ])
      source.stop();
  };
  return { startOrder, drops, completeTurn, stop };
}

beforeEach(() => {
  vi.useFakeTimers();
  channel.reset();
});
afterEach(() => {
  channel.reset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("a greeting due on the same tick as the idle check-in goes out with it as one turn", async () => {
  // 09:30 — bootstrap. The check-in cue's idle gap and the greeting's day anchor here.
  vi.setSystemTime(new Date(2026, 5, 15, 9, 30));
  // The real milestone source would put a third candidate on this tick; this test is about the
  // two cues, so the day's first activity is already marked fired in storage.
  vi.stubGlobal(
    "localStorage",
    memoryStorage({ "yui.milestone-fired": JSON.stringify({ first_activity: "2026-5-15" }) }),
  );
  const { startOrder, drops, completeTurn, stop } = startPipeline();
  // Wait until every source has subscribed to the fake channel before emitting.
  await channel.waitFor("os_event", 6);
  await channel.waitFor("signals-inbox", 1);
  await vi.advanceTimersByTimeAsync(0);

  // 10:05 — one tick finds both due: the check-in (30 idle minutes elapsed) and the
  // greeting (65 minutes after 09:00, inside the 120-minute window). User present, gap open.
  vi.setSystemTime(new Date(2026, 5, 15, 10, 5));
  channel.emit("os_event", idleTick(500));
  await vi.advanceTimersByTimeAsync(16);

  expect(startOrder).toEqual(["schedule.morning + proactive.check_in"]);
  expect(drops).toEqual([]);

  // The turn ends and the gap opens inside the greeting's window: the greeting does not push again.
  completeTurn();
  await vi.advanceTimersByTimeAsync(6 * 60_000);
  channel.emit("os_event", idleTick(500));
  await vi.advanceTimersByTimeAsync(16);

  expect(startOrder).toEqual(["schedule.morning + proactive.check_in"]);
  stop();
});
