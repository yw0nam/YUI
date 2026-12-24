/** A batched group the decision model promoted leaves alone under the urgent rules. */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { SignalEnvelope, SignalGroup } from "../../../contract";
import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { SignalsBatch } from "../../../io/bridge/inbox/signals-inbox";
import type { OsEventListen, OsEventPayload } from "../../../io/window/tauri-listen";
import { createSignalsSource } from "./signals-source";

const PRESENT_MAX = 10_000;
const OCC = 1_787_449_000_000;

function fakeListen(): { listen: OsEventListen; emit: (p: OsEventPayload) => void } {
  const handlers = new Set<(e: { payload: OsEventPayload }) => void>();
  const listen: OsEventListen = vi.fn(async (_event, h) => {
    handlers.add(h);
    return vi.fn();
  });
  return {
    listen,
    emit: (payload) => {
      for (const h of handlers) h({ payload });
    },
  };
}

function fakeInbox(): {
  onInbox: (cb: (p: SignalsBatch) => void, deps?: { listen?: OsEventListen }) => () => void;
  emit: (p: SignalsBatch) => void;
} {
  let handler: ((p: SignalsBatch) => void) | undefined;
  return {
    onInbox: vi.fn((cb) => {
      handler = cb;
      return vi.fn();
    }),
    emit: (p) => handler?.(p),
  };
}

function controllableBusy(initial: boolean) {
  let busy = initial;
  const subscribers = new Set<(busy: boolean) => void>();
  return {
    isBusy: () => busy,
    subscribe: (cb: (busy: boolean) => void) => {
      subscribers.add(cb);
      return () => {
        subscribers.delete(cb);
      };
    },
    set(next: boolean): void {
      busy = next;
      for (const cb of [...subscribers]) cb(next);
    },
  };
}

function envelope(
  eventId: string,
  occurredAt = OCC,
  over: Partial<SignalEnvelope> = {},
): SignalEnvelope {
  return {
    source: "mail",
    event_type: "mail_received",
    delivery: "batched",
    event_id: eventId,
    occurred_at: occurredAt,
    label: `title ${eventId}`,
    ...over,
  };
}

function group(
  eventId: string,
  over: Partial<SignalEnvelope> = {},
  items = [{ id: eventId }],
): SignalGroup {
  return { envelope: envelope(eventId, over.occurred_at ?? OCC, over), items };
}

const idleTick = (os_idle_ms: number): OsEventPayload => ({
  event_name: "os_idle_tick",
  ts: 0,
  data: { os_idle_ms },
});

function setup(over: { busy?: boolean; onBatchedNews?: (group: SignalGroup) => void } = {}) {
  const pushed: BusEnvelope[] = [];
  const attempts: BusEnvelope[] = [];
  let refuse = false;
  const busy = controllableBusy(over.busy ?? false);
  const { listen, emit: emitIdle } = fakeListen();
  const { onInbox, emit: emitInbox } = fakeInbox();
  const src = createSignalsSource({
    bus: {
      push: (env: BusEnvelope) => {
        attempts.push(env);
        if (refuse) return false;
        pushed.push(env);
        return true;
      },
    },
    present_max_idle_ms: PRESENT_MAX,
    isEnabled: () => true,
    onInbox,
    listen,
    isUrgentPipelineBusy: busy.isBusy,
    subscribeUrgentPipelineBusy: busy.subscribe,
    onBatchedNews: over.onBatchedNews,
  });
  return {
    src,
    pushed,
    attempts,
    busy,
    emitIdle,
    emitInbox,
    emitGroup: (g: SignalGroup) =>
      emitInbox({
        signals: g.items,
        ts: 1000,
        envelope: g.envelope,
        ...(g.plugin ? { plugin: g.plugin } : {}),
      }),
    refuse: (next: boolean) => {
      refuse = next;
    },
  };
}

describe("signals source — promoted news", () => {
  afterEach(() => vi.useRealTimers());

  it("sends a promoted group alone as signals.batch when the urgent rules allow", async () => {
    const s = setup({ busy: true });
    await s.src.start();
    s.emitIdle(idleTick(500));
    const g = group("b1");
    s.emitGroup(g);
    s.src.promote("b1", OCC);
    expect(s.pushed).toEqual([]);
    expect(s.src.peek()).toEqual([g]);

    s.busy.set(false);
    expect(s.pushed).toHaveLength(1);
    expect(s.pushed[0]).toEqual({
      source: "urgent_signal_source",
      event_name: "signals.batch",
      ts: expect.any(Number),
      payload: { signals: [g] },
    });
    expect(s.pushed[0]?.payload?.signals).toEqual([
      { envelope: envelope("b1"), items: [{ id: "b1" }] },
    ]);
    expect(s.src.peek()).toEqual([]);
    s.src.stop();
  });

  it("loses promotion and waits instead of leaving under the urgent rules", async () => {
    const s = setup({ busy: true });
    expect(s.src.unpromoteAll).toBeTypeOf("function");
    await s.src.start();
    s.emitIdle(idleTick(500));
    const g = group("b1");
    s.emitGroup(g);
    s.src.promote("b1", OCC);
    expect(s.pushed).toEqual([]);

    s.src.unpromoteAll();
    s.busy.set(false);
    expect(s.pushed).toEqual([]);
    expect(s.src.peek()).toEqual([g]);
    s.src.stop();
  });

  it("holds a promoted group while away and sends it on the next present tick", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(PRESENT_MAX + 1));
    const g = group("b1");
    s.emitGroup(g);
    s.src.promote("b1", OCC);
    expect(s.pushed).toEqual([]);

    s.emitIdle(idleTick(500));
    expect(s.pushed.map((e) => [e.source, e.event_name])).toEqual([
      ["urgent_signal_source", "signals.batch"],
    ]);
    expect(s.src.peek()).toEqual([]);
    s.src.stop();
  });

  it("keeps a promoted group after a refused push or restore, tries a restored one again a minute later, and never sends it twice", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(500));
    const g = group("b1");
    s.emitGroup(g);
    s.refuse(true);
    s.src.promote("b1", OCC);
    expect(s.attempts).toHaveLength(1);
    expect(s.pushed).toEqual([]);
    expect(s.src.peek()).toEqual([g]);

    s.refuse(false);
    s.emitIdle(idleTick(500));
    expect(s.pushed).toHaveLength(1);
    expect(s.src.peek()).toEqual([]);

    s.src.restore({
      source: "timer_scheduler",
      event_name: "signals.batch",
      ts: 1000,
      payload: { signals: [g] },
    });
    expect(s.src.peek()).toEqual([g]);
    s.emitIdle(idleTick(500));
    vi.setSystemTime(Date.now() + 55_000);
    s.emitIdle(idleTick(500));
    expect(s.pushed).toHaveLength(1);
    vi.setSystemTime(Date.now() + 5_000);
    s.emitIdle(idleTick(500));
    expect(s.pushed).toHaveLength(2);
    expect(s.pushed.map((e) => (e.payload?.signals as SignalGroup[]).length)).toEqual([1, 1]);
    expect(s.src.peek()).toEqual([]);
    s.src.stop();
  });

  it("does not promote a held Thread group past its hold and sends it on release", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(500));
    const g = group("t1", { event_type: "thread_update" });
    s.src.hold("t1");
    s.src.offer(g);
    s.src.promote("t1", OCC);
    expect(s.pushed).toEqual([]);

    s.src.release("t1");
    expect(s.pushed).toHaveLength(1);
    expect(s.pushed[0]?.payload?.signals).toEqual([g]);
    expect(s.src.peek()).toEqual([]);
    s.src.stop();
  });

  it("promotes an overflow title with its occurred_at and delivery unchanged", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(500));
    for (let i = 1; i <= 6; i++) s.emitGroup(group(`b${i}`, { occurred_at: OCC + i }));
    s.src.promote("b1", OCC + 1);

    expect(s.pushed).toHaveLength(1);
    const sent = (s.pushed[0]?.payload?.signals as SignalGroup[])[0]!;
    expect(sent.envelope).toEqual(envelope("b1", OCC + 1));
    expect(sent.items).toEqual([]);
    expect(sent.overflow).toEqual({ more: 0 });
    expect(s.src.peek().map((g) => g.envelope.event_id)).toEqual(["b2", "b3", "b4", "b5", "b6"]);
    s.src.stop();
  });

  it("promotes only the state still buffered with the same occurred_at", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(500));
    s.emitGroup(group("b1", { occurred_at: OCC }));
    s.emitGroup(group("b1", { occurred_at: OCC + 1, label: "newer" }));
    s.src.promote("b1", OCC);
    expect(s.pushed).toEqual([]);

    s.src.promote("b1", OCC + 1);
    expect(s.pushed).toHaveLength(1);
    expect((s.pushed[0]?.payload?.signals as SignalGroup[])[0]?.envelope).toEqual(
      envelope("b1", OCC + 1, { label: "newer" }),
    );
    s.src.stop();
  });

  it("tells the news listener when a batched group arrives or changes state", async () => {
    const onBatchedNews = vi.fn();
    const s = setup({ onBatchedNews });
    await s.src.start();
    s.emitIdle(idleTick(PRESENT_MAX + 1));
    const first = group("b1");
    s.emitGroup(first);
    const newer = group("b1", { label: "newer label" });
    s.emitGroup(newer);
    s.emitGroup(group("u1", { delivery: "urgent" }));
    const thread = group("t1", { event_type: "thread_update" });
    s.src.offer(thread);

    expect(onBatchedNews.mock.calls.map(([g]) => g)).toEqual([first, newer, thread]);
    s.src.stop();
  });

  it("never sends an urgent group twice when its catch-up leaves beside a promoted group", async () => {
    const s = setup({ busy: true });
    await s.src.start();
    s.emitIdle(idleTick(500));
    const urgent = group("u1", { delivery: "urgent" });
    const news = group("b1");
    s.emitGroup(urgent);
    s.emitGroup(news);
    s.src.promote("b1", OCC);
    expect(s.pushed).toEqual([]);

    s.busy.set(false);
    expect(
      s.pushed.map((e) => [
        e.event_name,
        (e.payload?.signals as SignalGroup[]).map((g) => g.envelope.event_id),
      ]),
    ).toEqual([
      ["signals.urgent_catchup", ["u1"]],
      ["signals.batch", ["b1"]],
    ]);
    expect(s.src.peek()).toEqual([]);
    s.src.stop();
  });
});
