/** The signals source hands batched arrivals to the news timing port and takes its promote. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SignalGroup } from "../../contract";
import type { BusEnvelope, EventBus } from "../../dispatcher/core/event-bus";
import type { OsEventListen, OsEventPayload } from "../../io/window/tauri-listen";
import { wireDispatcherSources } from "./wire-sources";

const channel = vi.hoisted(() => {
  const handlers = new Map<string, Set<(e: { payload: OsEventPayload }) => void>>();
  const waiters: Array<{ event: string; count: number; resolve: () => void }> = [];
  const settle = (): void => {
    for (let i = waiters.length - 1; i >= 0; i--) {
      const waiter = waiters[i]!;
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
    subscribeOsEvent: (params: Parameters<typeof actual.subscribeOsEvent>[0]) =>
      actual.subscribeOsEvent({ ...params, listen: channel.listen }),
  };
});

const PRESENT_MAX = 5000;
const OCC = 1_787_449_000_000;

const idleTick = (os_idle_ms: number): OsEventPayload => ({
  event_name: "os_idle_tick",
  ts: 0,
  data: { os_idle_ms },
});

function group(eventId: string, delivery: "batched" | "urgent"): SignalGroup {
  return {
    envelope: {
      source: "mail",
      event_type: "mail_received",
      delivery,
      event_id: eventId,
      occurred_at: OCC,
      label: `title ${eventId}`,
    },
    items: [{ id: eventId }],
  };
}

function emitInbox(g: SignalGroup): void {
  channel.emit("signals-inbox", { signals: g.items, ts: 1000, envelope: g.envelope });
}

describe("wireDispatcherSources — news timing", () => {
  afterEach(() => {
    vi.useRealTimers();
    channel.reset();
  });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 15, 9, 30));
    channel.reset();
  });

  it("hands batched arrivals to the news timing port and promotes a now group as signals.batch", async () => {
    const pushed: BusEnvelope[] = [];
    const onGroup = vi.fn();
    const bindPromote = vi.fn();
    const result = wireDispatcherSources({
      bus: {
        push: (env: BusEnvelope) => {
          pushed.push(env);
          return true;
        },
      } as unknown as EventBus,
      candidates: { held: vi.fn(), end: vi.fn() },
      presenceSettings: { get: () => ({ value: PRESENT_MAX }) },
      proactiveSettings: { get: () => ({ enabled: false, entries: [] }) },
      scheduleSettings: { get: () => ({ enabled: false, entries: [] }) },
      agentNotifySettings: { get: () => ({ enabled: true, port: 8770 }) },
      screenSettings: { get: () => ({ enabled: false }) },
      getScreenConfig: () => ({
        prev_dwell_ms: 600_000,
        settle_ms: 90_000,
        long_session_ms: 2_700_000,
      }),
      pipelineBusy: { isBusy: () => false, subscribe: () => () => {} },
      pacer: { isHolding: () => false, subscribe: () => () => {} },
      hold: { held: () => false, suspended: () => false, subscribe: () => () => {} },
      paceFactor: () => 1,
      onCharacterAddressed: () => () => {},
      onUserTurnRouted: () => () => {},
      submitUser: vi.fn(),
      selfPresetId: "natsume",
      lastTogetherSettings: { get: () => ({ at: null }), record: () => {} },
      noticing: {
        takesOver: () => true,
        quiet: vi.fn(),
        newsTiming: { onGroup, bindPromote },
      },
      subscribeFocusEnded: () => () => {},
    });

    await channel.waitFor("os_event", 8);
    await channel.waitFor("signals-inbox", 1);
    channel.emit("os_event", idleTick(500));

    expect(bindPromote).toHaveBeenCalledOnce();
    const promote = bindPromote.mock.calls[0]![0] as (eventId: string, occurredAt: number) => void;

    const urgent = group("u1", "urgent");
    emitInbox(urgent);
    expect(onGroup).not.toHaveBeenCalled();

    const news = group("b1", "batched");
    emitInbox(news);
    expect(onGroup.mock.calls.map(([g]) => g)).toEqual([news]);
    expect(pushed.filter((e) => e.event_name === "signals.batch")).toEqual([]);

    promote("b1", OCC);
    const batches = pushed.filter((e) => e.event_name === "signals.batch");
    expect(batches).toHaveLength(1);
    expect(batches[0]).toEqual({
      source: "os_event_watcher",
      event_name: "signals.batch",
      ts: expect.any(Number),
      payload: { signals: [news] },
    });
    expect(result.signalsSource.peek()).toEqual([]);

    result.signalsSource.stop();
    result.proactiveSource.stop();
    result.scheduleSource.stop();
    result.milestoneSource.stop();
    result.screenSource.stop();
    result.addressedSource.stop();
    result.routedUserSource.stop();
  });
});
