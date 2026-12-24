/**
 * buffered-inbox-source.test.ts — shared presence-gated core (signals-source
 * configures this core; see buffered-inbox-source.ts).
 *
 * Pins two behaviors on the core itself, previously exercised only indirectly
 * through a consumer's test suite:
 *  1. idle->present edge with no `subscribePipelineBusy` configured: catchup
 *     fires exactly ONCE on the edge, and does NOT re-fire on subsequent present
 *     ticks while the buffer stays empty (edge, not level).
 *  2. catchup flush delivery contract: one catchup contains every buffered item
 *     exactly once, the buffer is empty right after, and an immediately-following
 *     flush trigger with nothing new buffered does not redeliver the prior batch.
 *
 * All deps injected (fakeBus / fakeListen / fakeInbox / fake buffer closures) —
 * no network, no Tauri, no consumer (signals-source) in the loop.
 */

import { describe, expect, it, vi } from "vitest";
import {
  type BusEnvelope,
  createEventBus,
  type EventBus,
} from "../../../dispatcher/core/event-bus";
import type { OsEventListen, OsEventPayload } from "../../../io/window/tauri-listen";
import type { Logger } from "../../../logger";
import { createBufferedInboxSource, type InboxFiring } from "./buffered-inbox-source";

const PRESENT_MAX = 10_000;
const LOW_IDLE = 500; // present
const HIGH_IDLE = PRESENT_MAX + 1; // away

interface FakeItem {
  id: string;
  ts: number;
}

function fakeBus(): { bus: Pick<EventBus, "push">; pushed: BusEnvelope[] } {
  const pushed: BusEnvelope[] = [];
  const bus: Pick<EventBus, "push"> = {
    push: vi.fn((e: BusEnvelope) => {
      pushed.push(e);
      return true;
    }),
  };
  return { bus, pushed };
}

function fakeListen(): { listen: OsEventListen; emit: (p: OsEventPayload) => void } {
  let handler: ((e: { payload: OsEventPayload }) => void) | undefined;
  const listen: OsEventListen = vi.fn(async (_event, h) => {
    handler = h;
    return vi.fn();
  });
  return { listen, emit: (payload) => handler?.({ payload }) };
}

function idleTick(os_idle_ms: number | null, ts = 0): OsEventPayload {
  return { event_name: "os_idle_tick", ts, data: { os_idle_ms } };
}

type OnInboxFn = (cb: (p: FakeItem) => void, deps?: { listen?: OsEventListen }) => () => void;

function fakeInbox(): { onInbox: OnInboxFn; emit: (p: FakeItem) => void } {
  let handler: ((p: FakeItem) => void) | undefined;
  const onInbox: OnInboxFn = vi.fn((cb) => {
    handler = cb;
    return vi.fn();
  });
  return { onInbox, emit: (p) => handler?.(p) };
}

function makeLog(): Logger {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

function item(id: string, ts: number): FakeItem {
  return { id, ts };
}

/** Minimal buffer: a plain array in arrival order, closed over by the config. */
function fakeBuffer(): {
  bufferAdd: (p: FakeItem) => void;
  nothingLeaves: () => boolean;
  removeCarried: () => void;
  buildCatchup: () => InboxFiring;
  snapshot: () => FakeItem[];
} {
  const buffer: FakeItem[] = [];
  return {
    bufferAdd: (p) => buffer.push(p),
    nothingLeaves: () => buffer.length === 0,
    removeCarried: () => {
      buffer.length = 0;
    },
    buildCatchup: () => ({
      event_name: "test.catchup",
      payload: { count: buffer.length, items: buffer.map((p) => ({ id: p.id, ts: p.ts })) },
    }),
    snapshot: () => [...buffer],
  };
}

function buildLive(p: FakeItem): InboxFiring {
  return { event_name: "test.live", payload: { id: p.id, ts: p.ts } };
}

describe("buffered_inbox_source — idle->present edge without subscribePipelineBusy", () => {
  it("buffer fills while away; presence returns -> catchup fires exactly ONCE on the edge, not on later present ticks", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();
    const buf = fakeBuffer();

    const src = createBufferedInboxSource<FakeItem>({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      onInbox,
      listen,
      log: makeLog(),
      parse: (p) => p,
      buildLive,
      bufferAdd: buf.bufferAdd,
      catchup: {
        nothingLeaves: buf.nothingLeaves,
        removeCarried: buf.removeCarried,
        build: buf.buildCatchup,
      },
      // subscribePipelineBusy intentionally omitted — pins the edge path when no
      // busy->idle flush is wired at all (isPipelineBusy absent = never busy).
    });
    await src.start();

    // Away — arrivals buffer, nothing pushed.
    emitIdle(idleTick(HIGH_IDLE));
    emitInbox(item("a", 1000));
    emitInbox(item("b", 2000));
    expect(pushed).toHaveLength(0);
    expect(buf.snapshot()).toHaveLength(2);

    // idle->present edge: exactly one catchup.
    emitIdle(idleTick(LOW_IDLE));
    expect(pushed).toHaveLength(1);
    expect(pushed[0].event_name).toBe("test.catchup");
    expect(buf.snapshot()).toHaveLength(0);

    // Subsequent present ticks (level, not edge) — buffer stays empty, no re-fire.
    emitIdle(idleTick(LOW_IDLE));
    emitIdle(idleTick(LOW_IDLE));
    expect(pushed).toHaveLength(1);

    src.stop();
  });

  it("away->present->away->present with nothing new buffered on the second edge fires no second catchup", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();
    const buf = fakeBuffer();

    const src = createBufferedInboxSource<FakeItem>({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      onInbox,
      listen,
      log: makeLog(),
      parse: (p) => p,
      buildLive,
      bufferAdd: buf.bufferAdd,
      catchup: {
        nothingLeaves: buf.nothingLeaves,
        removeCarried: buf.removeCarried,
        build: buf.buildCatchup,
      },
    });
    await src.start();

    emitIdle(idleTick(HIGH_IDLE));
    emitInbox(item("a", 1000));
    emitIdle(idleTick(LOW_IDLE)); // first edge -> one catchup
    expect(pushed).toHaveLength(1);

    // Leave and return again with nothing new buffered.
    emitIdle(idleTick(HIGH_IDLE));
    emitIdle(idleTick(LOW_IDLE)); // second edge, empty buffer -> no re-fire
    expect(pushed).toHaveLength(1);

    src.stop();
  });
});

describe("buffered_inbox_source — catchup flush delivery contract", () => {
  it("one catchup contains all buffered items exactly once; buffer is empty after the flush", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();
    const buf = fakeBuffer();

    const src = createBufferedInboxSource<FakeItem>({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      onInbox,
      listen,
      log: makeLog(),
      parse: (p) => p,
      buildLive,
      bufferAdd: buf.bufferAdd,
      catchup: {
        nothingLeaves: buf.nothingLeaves,
        removeCarried: buf.removeCarried,
        build: buf.buildCatchup,
      },
    });
    await src.start();

    emitIdle(idleTick(HIGH_IDLE));
    emitInbox(item("a", 1000));
    emitInbox(item("b", 2000));
    emitInbox(item("c", 3000));
    expect(pushed).toHaveLength(0);

    emitIdle(idleTick(LOW_IDLE));
    expect(pushed).toHaveLength(1);
    const p = pushed[0].payload as { count: number; items: FakeItem[] };
    expect(p.count).toBe(3);
    expect(p.items.map((i) => i.id)).toEqual(["a", "b", "c"]);
    // No duplicates.
    expect(new Set(p.items.map((i) => i.id)).size).toBe(3);
    // Buffer emptied by the flush.
    expect(buf.snapshot()).toHaveLength(0);

    src.stop();
  });

  it("an immediately-following flush trigger with an empty buffer does not redeliver the prior batch", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();
    const buf = fakeBuffer();

    const src = createBufferedInboxSource<FakeItem>({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      onInbox,
      listen,
      log: makeLog(),
      parse: (p) => p,
      buildLive,
      bufferAdd: buf.bufferAdd,
      catchup: {
        nothingLeaves: buf.nothingLeaves,
        removeCarried: buf.removeCarried,
        build: buf.buildCatchup,
      },
    });
    await src.start();

    emitIdle(idleTick(HIGH_IDLE));
    emitInbox(item("a", 1000));
    emitInbox(item("b", 2000));

    emitIdle(idleTick(LOW_IDLE)); // flush #1
    expect(pushed).toHaveLength(1);
    const firstIds = (pushed[0].payload as { items: FakeItem[] }).items.map((i) => i.id);
    expect(firstIds).toEqual(["a", "b"]);

    // Immediately trigger another flush condition (away, then present again)
    // with nothing new buffered — must not redeliver "a"/"b".
    emitIdle(idleTick(HIGH_IDLE));
    emitIdle(idleTick(LOW_IDLE)); // flush #2 attempt

    expect(pushed).toHaveLength(1); // still just the one catchup
    src.stop();
  });
});

it("retains a refused catch-up and flushes on the next edge", async () => {
  const { bus, pushed } = fakeBus();
  vi.mocked(bus.push).mockReturnValueOnce(false);
  const { listen, emit: emitIdle } = fakeListen();
  const { onInbox, emit: emitInbox } = fakeInbox();
  const buf = fakeBuffer();
  const src = createBufferedInboxSource<FakeItem>({
    bus,
    presentMaxIdleMs: () => PRESENT_MAX,
    onInbox,
    listen,
    log: makeLog(),
    parse: (p) => p,
    buildLive,
    bufferAdd: buf.bufferAdd,
    catchup: {
      nothingLeaves: buf.nothingLeaves,
      removeCarried: buf.removeCarried,
      build: buf.buildCatchup,
    },
  });
  await src.start();
  emitIdle(idleTick(HIGH_IDLE));
  emitInbox(item("a", 1000));
  emitIdle(idleTick(LOW_IDLE));
  expect(buf.snapshot()).toEqual([{ id: "a", ts: 1000 }]);
  emitIdle(idleTick(HIGH_IDLE));
  emitIdle(idleTick(LOW_IDLE));
  expect(buf.snapshot()).toEqual([]);
  expect(pushed.at(-1)?.payload).toEqual({ count: 1, items: [{ id: "a", ts: 1000 }] });
  src.stop();
});

it("retains a catch-up that evicts itself at capacity and flushes on the next edge", async () => {
  const bus = createEventBus();
  for (let i = 0; i < 100; i++)
    bus.push({ source: "user_input_source", event_name: "user.text_submitted", ts: Date.now() });
  const { listen, emit: emitIdle } = fakeListen();
  const { onInbox, emit: emitInbox } = fakeInbox();
  const buf = fakeBuffer();
  const src = createBufferedInboxSource<FakeItem>({
    bus,
    presentMaxIdleMs: () => PRESENT_MAX,
    onInbox,
    listen,
    log: makeLog(),
    parse: (p) => p,
    buildLive,
    bufferAdd: buf.bufferAdd,
    catchup: {
      nothingLeaves: buf.nothingLeaves,
      removeCarried: buf.removeCarried,
      build: () => ({ ...buf.buildCatchup(), event_name: "signals.batch" }),
    },
  });
  await src.start();
  emitIdle(idleTick(HIGH_IDLE));
  emitInbox(item("a", 1000));
  emitIdle(idleTick(LOW_IDLE));
  expect(buf.snapshot()).toEqual([{ id: "a", ts: 1000 }]);
  for (let i = 0; i < 100; i++) bus.pop();
  emitIdle(idleTick(HIGH_IDLE));
  emitIdle(idleTick(LOW_IDLE));
  expect(buf.snapshot()).toEqual([]);
  expect(bus.snapshot().at(-1)?.payload).toEqual({ count: 1, items: [{ id: "a", ts: 1000 }] });
  src.stop();
});
