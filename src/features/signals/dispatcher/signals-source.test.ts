/**
 * signals-source.test.ts — grouped signal delivery and buffering.
 *
 * Covers enveloped groups, batched and urgent routing, independent
 * drop-oldest buffers, arrival-ordered catch-up and drain, lazy timer behavior,
 * envelope drop, and enable/presence/busy/lifecycle transitions. Signal item
 * contents remain opaque. All dependencies are injected; tests use no network or Tauri.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SignalGroup } from "../../../contract";
import type { BusEnvelope, EventBus } from "../../../dispatcher/core/event-bus";
import { composePacedPipelineBusy } from "../../../dispatcher/core/paced-pipeline-busy";
import type { SignalsBatch } from "../../../io/bridge/inbox/signals-inbox";
import type { OsEventListen, OsEventPayload } from "../../../io/window/tauri-listen";
import { createSignalsSource } from "./signals-source";

const PRESENT_MAX = 10_000;
const LOW_IDLE = 500; // present
const HIGH_IDLE = PRESENT_MAX + 1; // away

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
  // The channel broadcasts — every subscriber gets each payload (the source holds two cores).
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

type OnInboxFn = (cb: (p: SignalsBatch) => void, deps?: { listen?: OsEventListen }) => () => void;

function fakeInbox(): { onInbox: OnInboxFn; emit: (p: SignalsBatch) => void } {
  let handler: ((p: SignalsBatch) => void) | undefined;
  const onInbox: OnInboxFn = vi.fn((cb) => {
    handler = cb;
    return vi.fn();
  });
  return { onInbox, emit: (p) => handler?.(p) };
}

function idleTick(os_idle_ms: number | null, ts = 0): OsEventPayload {
  return { event_name: "os_idle_tick", ts, data: { os_idle_ms } };
}

function fakeLull(initial = false) {
  let inLull = initial;
  const cbs = new Set<() => void>();
  return {
    lull: {
      subscribe: (cb: () => void) => {
        cbs.add(cb);
        return () => {
          cbs.delete(cb);
        };
      },
      isInLull: () => inLull,
    },
    start: () => {
      inLull = true;
      for (const cb of cbs) cb();
    },
    end: () => {
      inLull = false;
    },
  };
}

const ENVELOPE = {
  source: "n8n",
  event_type: "workflow_done",
  delivery: "batched" as const,
  event_id: "run-8812",
  occurred_at: 1_787_449_000_000,
};

const envelopeOf = (n: number) => ({ ...ENVELOPE, event_id: `run-${n}` });

function batch(
  items: Array<Record<string, unknown>>,
  ts = 1000,
  ...envelope: [unknown?]
): SignalsBatch {
  return {
    signals: items,
    ts,
    envelope: envelope.length > 0 ? envelope[0] : ENVELOPE,
  } satisfies SignalsBatch;
}

const fromPlugin = (envelope: unknown, items = [{ id: 1 }], plugin = "p"): SignalsBatch => ({
  ...batch(items, 1, envelope),
  plugin,
});

const fired = (pushed: BusEnvelope[]) => pushed.map((e) => [e.event_name, e.payload?.signals]);

describe("signals_source — away: buffer + catch-up (spec §2–3)", () => {
  it("drain returns buffered items in arrival order, clears them, and prevents catch-up on return", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();
    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      onInbox,
      listen,
    });
    await src.start();

    emitIdle(idleTick(HIGH_IDLE));
    emitInbox(batch([{ id: 1 }], 1000, envelopeOf(1)));
    emitInbox(batch([{ id: 2 }, { id: 3 }], 1000, envelopeOf(2)));

    expect(src.drain()).toEqual([
      { envelope: envelopeOf(1), items: [{ id: 1 }] },
      { envelope: envelopeOf(2), items: [{ id: 2 }, { id: 3 }] },
    ]);
    expect(src.drain()).toEqual([]);
    emitIdle(idleTick(LOW_IDLE));
    expect(pushed).toEqual([]);

    src.stop();
  });

  it("peek returns both buffers' groups and removes none of them", async () => {
    const busy = fakePipelineBusy(true);
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();
    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      onInbox,
      listen,
      isUrgentPipelineBusy: busy.isPipelineBusy,
    });
    await src.start();

    emitIdle(idleTick(HIGH_IDLE));
    emitInbox(batch([{ id: 1 }], 1, envelopeOf(1)));
    emitInbox(batch([{ id: 2 }], 2, { ...ENVELOPE, delivery: "urgent", event_id: "u-1" }));

    const urgent = {
      envelope: { ...ENVELOPE, delivery: "urgent" as const, event_id: "u-1" },
      items: [{ id: 2 }],
    };
    const batched = { envelope: envelopeOf(1), items: [{ id: 1 }] };
    expect(src.peek()).toEqual([urgent, batched]);
    expect(src.peek()).toEqual([urgent, batched]);
    expect(src.drain()).toEqual([batched]);
    expect(src.peek()).toEqual([urgent]);
    expect(pushed).toEqual([]);

    src.stop();
  });

  it("away arrivals are buffered; the present tick pushes no batched catch-up, and drain returns them in arrival order", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();

    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      onInbox,
      listen,
    });
    await src.start();

    emitIdle(idleTick(HIGH_IDLE));
    emitInbox(batch([{ id: 1 }], 1000, envelopeOf(1)));
    emitInbox(batch([{ id: 2 }, { id: 3 }], 2000, envelopeOf(2)));
    emitIdle(idleTick(LOW_IDLE));

    expect(pushed).toEqual([]);
    expect(src.drain()).toEqual([
      { envelope: envelopeOf(1), items: [{ id: 1 }] },
      { envelope: envelopeOf(2), items: [{ id: 2 }, { id: 3 }] },
    ]);

    src.stop();
  });

  it("present→present ticks do NOT re-fire an already-cleared buffer (spec §4)", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();

    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      onInbox,
      listen,
    });
    await src.start();

    emitIdle(idleTick(HIGH_IDLE));
    emitInbox(batch([{ id: 1 }]));
    emitIdle(idleTick(LOW_IDLE)); // flush
    const countAfterFlush = pushed.length;
    emitIdle(idleTick(LOW_IDLE)); // second present tick — nothing buffered
    emitIdle(idleTick(LOW_IDLE)); // third
    expect(pushed).toHaveLength(countAfterFlush);

    src.stop();
  });
});

describe("signals_source — overflow past five groups (spec §5)", () => {
  it("keeps five groups with items and the older overflow as source-only titles", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();

    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      onInbox,
      listen,
    });
    await src.start();

    emitIdle(idleTick(HIGH_IDLE));
    // 7 single-item batches, ids 1..7, the oldest first with a label.
    emitInbox(batch([{ id: 1 }], 10, { ...envelopeOf(1), label: "Nightly build" }));
    for (let i = 2; i <= 7; i++) {
      emitInbox(batch([{ id: i }], i * 10, envelopeOf(i)));
    }
    expect(pushed).toHaveLength(0);
    const drained = src.drain();
    expect(drained).toEqual([
      { envelope: { ...envelopeOf(1), label: "Nightly build" }, items: [], overflow: { more: 0 } },
      { envelope: envelopeOf(2), items: [], overflow: { more: 0 } },
      { envelope: envelopeOf(3), items: [{ id: 3 }] },
      { envelope: envelopeOf(4), items: [{ id: 4 }] },
      { envelope: envelopeOf(5), items: [{ id: 5 }] },
      { envelope: envelopeOf(6), items: [{ id: 6 }] },
      { envelope: envelopeOf(7), items: [{ id: 7 }] },
    ]);

    src.stop();
  });

  it("bounds the overflow list at 20 titles and counts the rest", async () => {
    const { bus } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();

    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      onInbox,
      listen,
    });
    await src.start();

    emitIdle(idleTick(HIGH_IDLE));
    for (let i = 1; i <= 26; i++) {
      emitInbox(batch([{ id: i }], i * 10, envelopeOf(i)));
    }
    const drained = src.drain();
    const overflow = drained.filter((group) => group.overflow !== undefined);
    const full = drained.filter((group) => group.overflow === undefined);
    expect(overflow).toHaveLength(20);
    expect(overflow.map((group) => group.envelope.event_id)).toEqual(
      Array.from({ length: 20 }, (_, i) => `run-${i + 2}`),
    );
    expect(overflow[0]!.overflow).toEqual({ more: 1 });
    expect(full.map((group) => group.items[0]!.id)).toEqual([22, 23, 24, 25, 26]);

    src.stop();
  });
});

describe("signals_source — isEnabled gate (spec §6)", () => {
  it("!isEnabled() → inbox arrival is dropped without buffering", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();

    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => false,
      onInbox,
      listen,
    });
    await src.start();

    emitIdle(idleTick(LOW_IDLE));
    emitInbox(batch([{ id: 1 }]));
    expect(pushed).toHaveLength(0);

    emitIdle(idleTick(LOW_IDLE));
    expect(pushed).toHaveLength(0);

    src.stop();
  });

  it("mid-away disable drops the stale buffer, so a later re-enable+return only surfaces new items", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();
    let enabled = true;

    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => enabled,
      onInbox,
      listen,
    });
    await src.start();

    // Away — two batches buffered while enabled.
    emitIdle(idleTick(HIGH_IDLE));
    emitInbox(batch([{ id: 1 }], 1000));
    emitInbox(batch([{ id: 2 }], 2000));
    expect(pushed).toHaveLength(0);

    // Disable mid-away.
    enabled = false;
    emitIdle(idleTick(HIGH_IDLE));

    // Re-enable while still away, then a new batch arrives.
    enabled = true;
    emitInbox(batch([{ id: 3 }], 3000));

    // Return to present — the buffer holds only the new item.
    emitIdle(idleTick(LOW_IDLE));
    expect(pushed).toHaveLength(0);
    expect(src.drain()).toEqual([{ envelope: ENVELOPE, items: [{ id: 3 }] }]);

    src.stop();
  });
});

function fakePipelineBusy(initialBusy: boolean): {
  isPipelineBusy: () => boolean;
  subscribePipelineBusy: (cb: (busy: boolean) => void) => () => void;
  setBusy: (busy: boolean) => void;
} {
  let current = initialBusy;
  // The edge broadcasts — both cores subscribe (paced and raw).
  const subscribers = new Set<(busy: boolean) => void>();
  return {
    isPipelineBusy: () => current,
    subscribePipelineBusy: vi.fn((c: (busy: boolean) => void) => {
      subscribers.add(c);
      return () => {
        subscribers.delete(c);
      };
    }),
    setBusy: (busy: boolean) => {
      current = busy;
      for (const cb of subscribers) cb(busy);
    },
  };
}

describe("signals_source — pipeline-busy buffering (spec §2b/#451)", () => {
  it("a busy→idle edge pushes no batched catch-up, and drain returns the groups in arrival order", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();
    const pipelineBusy = fakePipelineBusy(true);

    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      onInbox,
      listen,
      isPipelineBusy: pipelineBusy.isPipelineBusy,
    });
    await src.start();

    emitIdle(idleTick(LOW_IDLE));
    emitInbox(batch([{ id: 1 }], 1000, envelopeOf(1)));
    emitInbox(batch([{ id: 2 }, { id: 3 }], 2000, envelopeOf(2)));
    pipelineBusy.setBusy(false);

    expect(pushed).toEqual([]);
    expect(src.drain()).toEqual([
      { envelope: envelopeOf(1), items: [{ id: 1 }] },
      { envelope: envelopeOf(2), items: [{ id: 2 }, { id: 3 }] },
    ]);

    src.stop();
  });
});

/** Pacer stub whose hold state the test drives directly. */
function fakePacer(holding: boolean): {
  isHolding: () => boolean;
  subscribe: (cb: (holding: boolean) => void) => () => void;
  setHolding: (holding: boolean) => void;
} {
  let current = holding;
  const subscribers = new Set<(holding: boolean) => void>();
  return {
    isHolding: () => current,
    subscribe: (cb) => {
      subscribers.add(cb);
      return () => {
        subscribers.delete(cb);
      };
    },
    setHolding: (next) => {
      current = next;
      for (const cb of subscribers) cb(next);
    },
  };
}

describe("signals_source — global pacer composed into the busy predicate (#689)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function startPaced() {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();
    const pipelineBusy = fakePipelineBusy(false);
    const pacer = fakePacer(true);
    // The same composition bootstrap hands the buffered-inbox sources.
    const paced = composePacedPipelineBusy({
      pipelineBusy: {
        isBusy: pipelineBusy.isPipelineBusy,
        subscribe: pipelineBusy.subscribePipelineBusy,
      },
      hold: pacer,
    });
    const lull = fakeLull();
    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      onInbox,
      listen,
      isPipelineBusy: paced.isBusy,
      subscribePipelineBusy: paced.subscribe,
      lull: lull.lull,
    });
    return { pushed, emitIdle, emitInbox, pacer, src, lull };
  }

  it("holds batched groups while the pacer holds and sends them at the hold's end only while still in that lull", async () => {
    const s = startPaced();
    await s.src.start();

    s.emitIdle(idleTick(LOW_IDLE)); // present
    s.emitInbox(batch([{ id: 1 }], 1000));
    s.lull.start();
    expect(s.pushed).toEqual([]);

    s.pacer.setHolding(false);
    expect(s.pushed.map((e) => [e.event_name, e.payload?.signals])).toEqual([
      ["signals.batch", [{ envelope: ENVELOPE, items: [{ id: 1 }] }]],
    ]);

    // A lull that ends before the hold does not send at the hold's end.
    s.pacer.setHolding(true);
    s.emitInbox(batch([{ id: 2 }], 2000, envelopeOf(2)));
    s.lull.start();
    s.lull.end();
    s.pacer.setHolding(false);
    expect(s.pushed).toHaveLength(1);
    s.src.stop();
  });

  it("fires nothing on the window-open edge when the buffer is empty", async () => {
    const s = startPaced();
    await s.src.start();

    s.emitIdle(idleTick(LOW_IDLE));
    s.pacer.setHolding(false);

    expect(s.pushed).toHaveLength(0);
    s.src.stop();
  });
});

describe("signals_source — urgent delivery class", () => {
  const URGENT_ENVELOPE = { ...ENVELOPE, delivery: "urgent" as const, event_id: "run-urgent-1" };

  /** Wires one source the way wire-sources.ts does: paced busy for the batched core, raw for urgent. */
  function setupUrgentDelivery(pacerHolding: boolean) {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();
    const pipelineBusy = fakePipelineBusy(false);
    const pacer = fakePacer(pacerHolding);
    const paced = composePacedPipelineBusy({
      pipelineBusy: {
        isBusy: pipelineBusy.isPipelineBusy,
        subscribe: pipelineBusy.subscribePipelineBusy,
      },
      hold: pacer,
    });
    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      onInbox,
      listen,
      isPipelineBusy: paced.isBusy,
      isUrgentPipelineBusy: pipelineBusy.isPipelineBusy,
      subscribeUrgentPipelineBusy: pipelineBusy.subscribePipelineBusy,
    });
    return { src, pushed, emitIdle, emitInbox, pipelineBusy };
  }

  const urgentArrival = [{ envelope: URGENT_ENVELOPE, items: [{ id: 1 }] }];

  it("an urgent-delivery envelope validates and fires at once as signals.urgent under urgent_signal_source", async () => {
    const s = setupUrgentDelivery(true);
    await s.src.start();

    s.emitIdle(idleTick(LOW_IDLE)); // present, pipeline idle, pacer holding
    s.emitInbox(batch([{ id: 1 }], 1000, URGENT_ENVELOPE));

    expect(
      s.pushed.map((e) => ({
        source: e.source,
        event_name: e.event_name,
        signals: (e.payload as { signals: unknown[] }).signals,
      })),
    ).toEqual([
      { source: "urgent_signal_source", event_name: "signals.urgent", signals: urgentArrival },
    ]);

    s.src.stop();
  });

  it("three urgent-delivery groups during a busy pipeline fire as one signals.urgent_catchup on the busy→idle edge, while the buffered batched group stays for drain", async () => {
    const s = setupUrgentDelivery(false);
    await s.src.start();

    s.emitIdle(idleTick(LOW_IDLE)); // present
    s.pipelineBusy.setBusy(true); // raw busy — both instances buffer
    for (const id of [1, 2, 3]) {
      s.emitInbox(batch([{ id }], id, { ...URGENT_ENVELOPE, event_id: `run-urgent-${id}` }));
    }
    s.emitInbox(batch([{ id: 9 }], 9)); // batched — buffered by the paced busy state
    expect(s.pushed).toHaveLength(0);

    s.pipelineBusy.setBusy(false); // raw busy→idle edge reaches both instances

    expect(s.pushed.map((e) => e.event_name)).toEqual(["signals.urgent_catchup"]);
    const urgentCatchup = s.pushed[0]!;
    expect(urgentCatchup.source).toBe("urgent_signal_source");
    expect(
      (urgentCatchup.payload as { signals: Array<{ items: Array<{ id: number }> }> }).signals.map(
        (g) => g.items[0].id,
      ),
    ).toEqual([1, 2, 3]);
    expect(s.src.drain()).toEqual([{ envelope: ENVELOPE, items: [{ id: 9 }] }]);

    s.src.stop();
  });

  it("drain returns batched groups only and leaves an urgent-delivery group to its own catch-up", async () => {
    const s = setupUrgentDelivery(false);
    await s.src.start();

    s.emitIdle(idleTick(HIGH_IDLE)); // away
    s.emitInbox(batch([{ id: 1 }], 1000, URGENT_ENVELOPE));
    s.emitInbox(batch([{ id: 2 }], 2000));

    expect(s.src.drain()).toEqual([{ envelope: ENVELOPE, items: [{ id: 2 }] }]);

    // the urgent-delivery group survives the drain and fires on its own return-to-present edge
    s.emitIdle(idleTick(LOW_IDLE));
    expect(s.pushed.map((e) => e.event_name)).toEqual(["signals.urgent_catchup"]);
    expect(s.pushed[0].source).toBe("urgent_signal_source");

    s.src.stop();
  });
});

describe("signals_source — malformed payload (spec §7)", () => {
  it("null or undefined payload does not crash", async () => {
    const { bus } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();

    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      onInbox,
      listen,
    });
    await src.start();

    emitIdle(idleTick(LOW_IDLE));
    expect(() => emitInbox(null as unknown as SignalsBatch)).not.toThrow();
    expect(() => emitInbox(undefined as unknown as SignalsBatch)).not.toThrow();
    expect(() => emitInbox({} as unknown as SignalsBatch)).not.toThrow();

    src.stop();
  });
});

describe("signals_source — lifecycle (spec §8)", () => {
  it("start() is idempotent (calling twice does not double-subscribe)", async () => {
    const { bus } = fakeBus();
    const { listen } = fakeListen();
    const { onInbox } = fakeInbox();

    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      onInbox,
      listen,
    });
    await expect(src.start()).resolves.toBeUndefined();
    await expect(src.start()).resolves.toBeUndefined();
    expect(vi.mocked(onInbox)).toHaveBeenCalledTimes(1);

    src.stop();
  });

  it("stop() is safe off-Tauri (listen: undefined) and safe to call twice", async () => {
    const { bus } = fakeBus();
    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      listen: undefined,
    });
    await expect(src.start()).resolves.toBeUndefined();
    expect(() => src.stop()).not.toThrow();
    expect(() => src.stop()).not.toThrow();
  });
});

describe("signals_source — delivery envelopes", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup(
    options: {
      enabled?: () => boolean;
      busy?: ReturnType<typeof fakePipelineBusy>;
      urgentBusy?: ReturnType<typeof fakePipelineBusy>;
      timeSensitiveBusy?: ReturnType<typeof fakePipelineBusy>;
    } = {},
  ) {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();
    const lull = fakeLull();
    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: options.enabled ?? (() => true),
      onInbox,
      listen,
      isPipelineBusy: options.busy?.isPipelineBusy,
      subscribePipelineBusy: options.busy?.subscribePipelineBusy,
      isUrgentPipelineBusy: options.urgentBusy?.isPipelineBusy,
      subscribeUrgentPipelineBusy: options.urgentBusy?.subscribePipelineBusy,
      isTimeSensitivePipelineBusy: options.timeSensitiveBusy?.isPipelineBusy,
      lull: lull.lull,
    });
    return { src, pushed, emitIdle, emitInbox, onInbox, lull };
  }

  it.each([
    ["missing field", { ...ENVELOPE, source: undefined }],
    ["wrong type", { ...ENVELOPE, event_id: 7 }],
    ["unknown delivery", { ...ENVELOPE, delivery: "later" }],
    ["non-object", "bad"],
    ["non-finite occurred_at", { ...ENVELOPE, occurred_at: Number.POSITIVE_INFINITY }],
    ["out-of-range occurred_at", { ...ENVELOPE, occurred_at: 8.64e15 + 1 }],
    ["non-string label", { ...ENVELOPE, label: 7 }],
    ["immediate delivery", { ...ENVELOPE, delivery: "immediate" }],
    ["unknown interruption_level", { ...ENVELOPE, interruption_level: "critical" }],
    ["null", null],
    ["absent", undefined],
  ])("%s envelope drops the group and warns once", async (_name, invalid) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitInbox(batch([{ kept: true }, { more: true }], 1, invalid));
    expect(s.pushed).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("[YUI][signals-source] envelope_invalid", {
      dropped_items: 2,
    });
    warn.mockRestore();
  });

  it("a disabled source drops an invalid envelope without a warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const s = setup({ enabled: () => false });
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitInbox(batch([{ a: 1 }], 1, "bad"));
    expect(s.pushed).toHaveLength(0);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("batched delivery waits for a lull and sends all pending groups once", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitInbox(batch([{ id: 1 }], 1, ENVELOPE));
    s.emitInbox(batch([{ id: 2 }], 2, { ...ENVELOPE, event_id: "run-2" }));
    expect(s.pushed).toEqual([]);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(s.pushed).toEqual([]);
    s.lull.start();
    expect(s.pushed).toHaveLength(1);
    expect(s.pushed[0].event_name).toBe("signals.batch");
    expect(s.pushed[0]!.payload!.signals).toHaveLength(2);
    s.lull.end();
    s.emitInbox(batch([{ id: 3 }], 3, { ...ENVELOPE, event_id: "run-3" }));
    expect(s.pushed).toHaveLength(1);
    s.lull.start();
    expect(s.pushed).toHaveLength(2);
  });

  it("a bound that passes while the user is away waits for the return", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(HIGH_IDLE));
    s.emitInbox(batch([{ id: 1 }], 1, envelopeOf(1)));
    s.emitInbox(batch([{ id: 2 }], 2, envelopeOf(2)));
    s.emitInbox(batch([{ id: 3 }], 3, envelopeOf(3)));
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(s.pushed).toEqual([]);
    s.emitIdle(idleTick(LOW_IDLE));
    expect(fired(s.pushed)).toEqual([
      [
        "signals.batch",
        [
          { envelope: envelopeOf(1), items: [{ id: 1 }] },
          { envelope: envelopeOf(2), items: [{ id: 2 }] },
          { envelope: envelopeOf(3), items: [{ id: 3 }] },
        ],
      ],
    ]);
    expect(s.src.drain()).toEqual([]);
  });

  it("a bound that passes while busy sends at the hold's end", async () => {
    const busy = fakePipelineBusy(true);
    const s = setup({ busy });
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitInbox(batch([{ id: 1 }], 1, ENVELOPE));

    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(s.pushed).toEqual([]);

    busy.setBusy(false);
    expect(fired(s.pushed)).toEqual([
      ["signals.batch", [{ envelope: ENVELOPE, items: [{ id: 1 }] }]],
    ]);
    expect(s.src.drain()).toEqual([]);
  });

  it("an empty enveloped batch remains a content-less group", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitInbox(batch([], 1, ENVELOPE));
    s.lull.start();
    expect(fired(s.pushed)).toEqual([["signals.batch", [{ envelope: ENVELOPE, items: [] }]]]);
  });

  it("an urgent group removes its same-id group from the batched buffer, so the next batch carries nothing for it", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(HIGH_IDLE));
    s.emitInbox(fromPlugin({ ...ENVELOPE, event_id: "x" }));
    s.emitInbox(fromPlugin({ ...ENVELOPE, delivery: "urgent", event_id: "x" }));
    expect(s.src.drain()).toEqual([]);
    s.emitIdle(idleTick(LOW_IDLE));
    await vi.advanceTimersByTimeAsync(300_000);
    expect(fired(s.pushed)).toEqual([
      [
        "signals.urgent_catchup",
        [
          {
            envelope: { ...ENVELOPE, delivery: "urgent", event_id: "x" },
            items: [{ id: 1 }],
            plugin: "p",
          },
        ],
      ],
    ]);
  });

  it("a batched group removes its same-id group from the urgent buffer before it catches up", async () => {
    const urgentBusy = fakePipelineBusy(true);
    const s = setup({ urgentBusy });
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitInbox(fromPlugin({ ...ENVELOPE, delivery: "urgent", event_id: "x" }));
    s.emitInbox(fromPlugin({ ...ENVELOPE, event_id: "x" }));
    expect(s.src.peek()).toEqual([
      { envelope: { ...ENVELOPE, event_id: "x" }, items: [{ id: 1 }], plugin: "p" },
    ]);
    urgentBusy.setBusy(false);
    expect(s.pushed).toEqual([]);
    s.lull.start();
    expect(fired(s.pushed)).toEqual([
      [
        "signals.batch",
        [{ envelope: { ...ENVELOPE, event_id: "x" }, items: [{ id: 1 }], plugin: "p" }],
      ],
    ]);
  });

  it("a waiting requested reminder replaces its same-id group in another buffer, and a later unmarked group replaces it", async () => {
    const s = setup({ timeSensitiveBusy: fakePipelineBusy(true) });
    await s.src.start();
    const waiting = () => s.src.peek().map(({ envelope }) => envelope);
    const marked = { ...ENVELOPE, interruption_level: "time-sensitive" };
    s.emitInbox(batch([{ id: 1 }]));
    s.emitInbox(batch([{ id: 2 }], 2, marked));
    expect(waiting()).toEqual([marked]);
    expect(s.src.drain()).toEqual([]);
    expect(s.src.drainUrgent()).toEqual([]);

    s.emitInbox(batch([{ id: 3 }], 3, { ...ENVELOPE, delivery: "urgent" }));
    expect(waiting()).toEqual([{ ...ENVELOPE, delivery: "urgent" }]);
  });

  it("turning External signals off drops a waiting requested reminder without a plugin on the next tick", async () => {
    let enabled = true;
    const s = setup({ enabled: () => enabled, timeSensitiveBusy: fakePipelineBusy(true) });
    await s.src.start();
    const marked = { ...ENVELOPE, interruption_level: "time-sensitive" };
    s.emitInbox(batch([{ id: 1 }], 1, marked));
    s.emitInbox(fromPlugin(marked));
    expect(s.src.drain()).toEqual([]);
    expect(s.src.peek()).toHaveLength(2);

    enabled = false;
    s.emitIdle(idleTick(LOW_IDLE));
    expect(s.src.peek()).toEqual([{ envelope: marked, items: [{ id: 1 }], plugin: "p" }]);
  });

  it("a same-id group from another plugin stays in its buffer while the same plugin's group is removed", async () => {
    const urgentBusy = fakePipelineBusy(true);
    const s = setup({ urgentBusy });
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitInbox(fromPlugin({ ...ENVELOPE, event_id: "x" }));
    s.emitInbox(fromPlugin({ ...ENVELOPE, event_id: "x" }, [{ id: 1 }], "q"));
    s.emitInbox(fromPlugin({ ...ENVELOPE, delivery: "urgent", event_id: "x" }));
    expect(s.src.peek()).toEqual([
      {
        envelope: { ...ENVELOPE, delivery: "urgent", event_id: "x" },
        items: [{ id: 1 }],
        plugin: "p",
      },
      { envelope: { ...ENVELOPE, event_id: "x" }, items: [{ id: 1 }], plugin: "q" },
    ]);
    urgentBusy.setBusy(false);
    expect(fired(s.pushed)).toEqual([
      [
        "signals.urgent_catchup",
        [
          {
            envelope: { ...ENVELOPE, delivery: "urgent", event_id: "x" },
            items: [{ id: 1 }],
            plugin: "p",
          },
        ],
      ],
    ]);
    expect(s.src.drain()).toEqual([
      { envelope: { ...ENVELOPE, event_id: "x" }, items: [{ id: 1 }], plugin: "q" },
    ]);
  });

  it("a repeated event id replaces the buffered group in place, keeping its position", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitInbox(batch([{ id: 1 }], 1, { ...ENVELOPE, event_id: "a" }));
    s.emitInbox(batch([{ id: 2 }], 2, { ...ENVELOPE, event_id: "b" }));
    s.emitInbox(batch([{ id: 3 }], 3, { ...ENVELOPE, event_id: "a" }));
    s.lull.start();
    expect(s.pushed.map((e) => e.payload?.signals)).toEqual([
      [
        { envelope: { ...ENVELOPE, event_id: "a" }, items: [{ id: 3 }] },
        { envelope: { ...ENVELOPE, event_id: "b" }, items: [{ id: 2 }] },
      ],
    ]);
  });

  it("a repeated event id replaces the buffered urgent group in the urgent buffer", async () => {
    const busy = fakePipelineBusy(true);
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();
    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      onInbox,
      listen,
      isUrgentPipelineBusy: busy.isPipelineBusy,
      subscribeUrgentPipelineBusy: busy.subscribePipelineBusy,
    });
    await src.start();
    emitIdle(idleTick(LOW_IDLE));
    const urgent = { ...ENVELOPE, delivery: "urgent" as const };
    emitInbox(batch([{ id: 1 }], 1, { ...urgent, event_id: "x" }));
    emitInbox(batch([{ id: 2 }], 2, { ...urgent, event_id: "y" }));
    emitInbox(batch([{ id: 3 }], 3, { ...urgent, event_id: "x" }));
    busy.setBusy(false);
    expect(pushed.map((e) => e.event_name)).toEqual(["signals.urgent_catchup"]);
    expect(pushed[0]!.payload!.signals).toEqual([
      { envelope: { ...urgent, event_id: "x" }, items: [{ id: 3 }] },
      { envelope: { ...urgent, event_id: "y" }, items: [{ id: 2 }] },
    ]);
  });

  it.each([
    ["130 characters is cut to 119 plus an ellipsis", "x".repeat(130), `${"x".repeat(119)}…`],
    ["130 astral characters count as code points", "😀".repeat(130), `${"😀".repeat(119)}…`],
    ["exactly 120 characters is kept", "x".repeat(120), "x".repeat(120)],
  ])("label: %s", async (_name, label, delivered) => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitInbox(batch([{ id: 1 }], 1, { ...ENVELOPE, label }));
    s.lull.start();
    expect(s.pushed.map((e) => e.payload?.signals)).toEqual([
      [{ envelope: { ...ENVELOPE, label: delivered }, items: [{ id: 1 }] }],
    ]);
  });

  it("the bound counts from the first waiting group and overflow keeps the oldest as titles", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    for (let id = 8; id <= 14; id++) {
      s.emitInbox(batch([{ id }], id, { ...ENVELOPE, event_id: `run-${id}` }));
      await vi.advanceTimersByTimeAsync(1_000);
    }
    await vi.advanceTimersByTimeAsync(30 * 60_000 - 7_000 - 1);
    expect(s.pushed).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    const envelope = (id: number) => ({ ...ENVELOPE, event_id: `run-${id}` });
    expect(s.pushed.map((e) => [e.event_name, e.payload?.signals])).toEqual([
      [
        "signals.batch",
        [
          { envelope: envelope(8), items: [], overflow: { more: 0 } },
          { envelope: envelope(9), items: [], overflow: { more: 0 } },
          { envelope: envelope(10), items: [{ id: 10 }] },
          { envelope: envelope(11), items: [{ id: 11 }] },
          { envelope: envelope(12), items: [{ id: 12 }] },
          { envelope: envelope(13), items: [{ id: 13 }] },
          { envelope: envelope(14), items: [{ id: 14 }] },
        ],
      ],
    ]);
  });

  it("drain empties the batch buffer, clears the timer, and suppresses later firing", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(HIGH_IDLE));
    s.emitInbox(batch([{ id: 1 }], 1, envelopeOf(1)));
    s.emitInbox(batch([{ id: 2 }], 2, ENVELOPE));
    s.emitInbox(batch([{ id: 3 }], 3, envelopeOf(3)));
    expect(s.src.drain().map((g) => g.items[0])).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    s.emitIdle(idleTick(LOW_IDLE));
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(s.pushed).toEqual([]);
  });

  it("disable blocks timer fire, idle cleanup clears it, and re-enable starts clean", async () => {
    let enabled = true;
    const s = setup({ enabled: () => enabled });
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitInbox(batch([{ id: 1 }], 1, ENVELOPE));
    enabled = false;
    await vi.advanceTimersByTimeAsync(300_000);
    expect(s.pushed).toEqual([]);
    s.emitIdle(idleTick(LOW_IDLE));
    enabled = true;
    s.emitIdle(idleTick(HIGH_IDLE));
    s.emitIdle(idleTick(LOW_IDLE));
    expect(s.pushed).toEqual([]);
  });

  it("stop clears the timer, restart re-arms retained batches, and start is idempotent", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitInbox(batch([{ id: 1 }], 1, ENVELOPE));
    s.src.stop();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(s.pushed).toEqual([]);
    await s.src.start();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    expect(vi.mocked(s.onInbox)).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(24 * 60_000 + 59_000);
    expect(s.pushed).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(s.pushed.map((e) => e.event_name)).toEqual(["signals.batch"]);
  });

  function offerThread(s: ReturnType<typeof setup>, i: number, plugin?: string): void {
    s.src.offer({
      envelope: {
        ...ENVELOPE,
        event_type: "thread.input_required",
        event_id: `thread:t${i}`,
        label: `Title ${i}`,
      },
      items: [{ id: i }],
      ...(plugin === undefined ? {} : { plugin }),
    });
  }

  it("does not count a held Thread group toward the bound of a later group", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.src.hold("thread:t1");
    offerThread(s, 1);
    await vi.advanceTimersByTimeAsync(31 * 60_000);
    expect(s.pushed).toEqual([]);

    s.emitInbox(batch([{ id: 2 }], 2, { ...ENVELOPE, event_id: "run-2" }));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(s.pushed).toEqual([]);
    await vi.advanceTimersByTimeAsync(29 * 60_000 + 58_000);
    expect(s.pushed).toEqual([]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(s.pushed.map((e) => [e.event_name, e.payload?.signals])).toEqual([
      ["signals.batch", [{ envelope: { ...ENVELOPE, event_id: "run-2" }, items: [{ id: 2 }] }]],
    ]);
  });

  it("keeps the first arrival as the bound when a group is restored or updated", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitInbox(batch([{ id: 1 }], 1, { ...ENVELOPE, event_id: "a" }));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    s.lull.start();
    expect(s.pushed.map((e) => e.event_name)).toEqual(["signals.batch"]);
    s.lull.end();
    s.src.restore(s.pushed[0]!);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(s.pushed).toHaveLength(1);
    s.emitInbox(batch([{ id: 2 }], 2, { ...ENVELOPE, event_id: "a" }));
    await vi.advanceTimersByTimeAsync(10 * 60_000 - 1);
    expect(s.pushed).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.pushed).toHaveLength(2);
    expect(s.pushed[1]!.payload).toEqual({
      signals: [{ envelope: { ...ENVELOPE, event_id: "a" }, items: [{ id: 2 }] }],
    });
  });

  it("withdrawing an overflow title keeps the count left off the list and an update counts once", async () => {
    const s = setup();
    await s.src.start();
    for (let i = 1; i <= 26; i++) offerThread(s, i);
    s.src.withdraw("thread:t5", "thread.input_required");
    offerThread(s, 5);

    const drained = s.src.drain();
    const titles = drained.filter((group) => group.overflow !== undefined);
    const full = drained.filter((group) => group.overflow === undefined);
    expect(titles).toHaveLength(20);
    expect(titles[0]!.overflow).toEqual({ more: 1 });
    expect(full.map((group) => group.items[0]!.id)).toEqual([23, 24, 25, 26, 5]);
  });

  it("purging a gated overflow title keeps the count left off the list", async () => {
    let enabled = true;
    const s = setup({ enabled: () => enabled });
    await s.src.start();
    for (let i = 1; i <= 26; i++) offerThread(s, i, i === 5 ? undefined : "p");
    enabled = false;
    s.emitIdle(idleTick(HIGH_IDLE));
    enabled = true;

    const drained = s.src.drain();
    const titles = drained.filter((group) => group.overflow !== undefined);
    expect(titles).toHaveLength(19);
    expect(titles[0]!.overflow).toEqual({ more: 1 });
  });

  it("restoring overflow titles keeps the count left off and the first arrival time", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    for (let i = 1; i <= 26; i++) offerThread(s, i);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    s.lull.start();
    expect(s.pushed).toHaveLength(1);
    s.lull.end();
    s.src.restore(s.pushed[0]!);

    await vi.advanceTimersByTimeAsync(19 * 60_000 + 59_000);
    expect(s.pushed).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(s.pushed).toHaveLength(2);
    const restored = s.pushed[1]!.payload!.signals as SignalGroup[];
    const titles = restored.filter((group) => group.overflow !== undefined);
    expect(titles).toHaveLength(20);
    expect(titles[0]!.overflow).toEqual({ more: 1 });
  });

  it("restoring keeps the count left off when the first title was updated while its turn was out", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    for (let i = 1; i <= 26; i++) offerThread(s, i);
    s.lull.start();
    s.lull.end();
    const first = (s.pushed[0]!.payload!.signals as SignalGroup[])[0]!;
    s.src.offer({ ...first, items: [{ id: "newer" }], overflow: undefined });
    s.src.restore(s.pushed[0]!);

    const titles = s.src.drain().filter((group) => group.overflow !== undefined);
    const more = titles.reduce((total, group) => total + group.overflow!.more, 0);
    expect(titles.length + more).toBe(21);
  });

  it("fireHeld of an overflow title keeps the left-off count for the titles left behind", async () => {
    const s = setup();
    await s.src.start();
    for (let i = 1; i <= 26; i++) offerThread(s, i);
    expect(s.src.fireHeld(["thread:t5"])).toBe(true);
    const sent = s.pushed[0]!.payload!.signals as SignalGroup[];
    expect(sent).toHaveLength(1);
    expect(sent[0]!.items).toEqual([]);
    expect(sent[0]!.overflow).toEqual({ more: 0 });

    const drained = s.src.drain();
    const titles = drained.filter((group) => group.overflow !== undefined);
    expect(titles).toHaveLength(19);
    expect(titles[0]!.overflow).toEqual({ more: 1 });
  });

  it("a bound send the dispatcher hands back goes out again a minute later while the user works on", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    offerThread(s, 1);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(s.pushed).toHaveLength(1);
    s.src.restore(s.pushed[0]!);

    await vi.advanceTimersByTimeAsync(55_000);
    s.emitIdle(idleTick(LOW_IDLE));
    offerThread(s, 2);
    expect(s.pushed).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(s.pushed).toHaveLength(2);
  });

  it("a held title stays behind while the count left off the list goes with the others, once", async () => {
    const s = setup();
    await s.src.start();
    s.src.hold("thread:t10");
    for (let i = 1; i <= 26; i++) offerThread(s, i);

    const more = (groups: SignalGroup[]) =>
      groups.reduce((total, group) => total + (group.overflow?.more ?? 0), 0);
    const first = s.src.drain();
    expect(first).toHaveLength(24);
    expect(more(first)).toBe(1);
    s.src.release("thread:t10");
    const second = s.src.drain();
    expect(second.map((group) => group.envelope.event_id)).toEqual(["thread:t10"]);
    expect(more(second)).toBe(0);
  });

  it("a withdrawn Thread and a purged group leave the count left off the list", async () => {
    let enabled = true;
    const s = setup({ enabled: () => enabled });
    await s.src.start();
    for (let i = 1; i <= 28; i++) offerThread(s, i, i === 2 || i > 3 ? "p" : undefined);
    s.src.withdraw("thread:t1", "thread.input_required");
    enabled = false;
    s.emitIdle(idleTick(HIGH_IDLE));

    const titles = s.src.drain().filter((group) => group.overflow !== undefined);
    expect(titles).toHaveLength(20);
    expect(titles[0]!.overflow).toEqual({ more: 1 });
  });

  it("a restored group does not retry on every tick; it waits for the next lull", async () => {
    const s = setup();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.src.offer({ envelope: ENVELOPE, items: [{ id: 1 }] });
    s.lull.start();
    expect(s.pushed).toHaveLength(1);
    s.src.restore(s.pushed[0]!);
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitIdle(idleTick(LOW_IDLE));
    expect(s.pushed).toHaveLength(1);
    s.lull.end();
    s.lull.start();
    expect(s.pushed).toHaveLength(2);
  });
});

describe("signals_source — a plugin updates a held group", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const URGENT = { ...ENVELOPE, delivery: "urgent" as const };
  const arrived = (envelope: unknown, items = [{ id: 1 }], plugin = "p"): SignalsBatch => ({
    signals: items,
    envelope,
    ts: 1,
    plugin,
  });
  const updated = (envelope: unknown, items: unknown[], plugin = "p"): SignalsBatch => ({
    signals: items as SignalsBatch["signals"],
    envelope,
    ts: 1,
    plugin,
    update: true,
  });

  function start() {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();
    const lull = fakeLull();
    const onArrival = vi.fn();
    const onUpdate = vi.fn();
    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      onInbox,
      listen,
      onArrival,
      onUpdate,
      lull: lull.lull,
    });
    return { src, pushed, emitIdle, emitInbox, lull, onArrival, onUpdate };
  }

  it.each([
    ["no items does not fire", [], []],
    [
      "one item fires with that item only",
      [{ id: 2 }],
      [
        [
          "signals.urgent_catchup",
          [{ envelope: { ...URGENT, event_id: "u-1" }, items: [{ id: 2 }], plugin: "p" }],
        ],
      ],
    ],
  ])("while away, an urgent group updated to %s on return", async (_name, items, expected) => {
    const s = start();
    await s.src.start();
    s.emitIdle(idleTick(HIGH_IDLE));
    s.emitInbox(arrived({ ...URGENT, event_id: "u-1" }));
    s.emitInbox(updated({ ...URGENT, event_id: "u-1" }, items));
    s.emitIdle(idleTick(LOW_IDLE));

    expect(fired(s.pushed)).toEqual(expected);
    expect(s.onArrival).toHaveBeenCalledOnce();
    expect(s.onUpdate).toHaveBeenCalledOnce();
    s.src.stop();
  });

  it.each([
    ["an urgent group moves to the batched ones", "urgent", "batched"],
    ["a batched group stays one", "batched", "urgent"],
  ] as const)("an update never raises delivery: %s", async (_name, sent, next) => {
    const s = start();
    await s.src.start();
    s.emitIdle(idleTick(HIGH_IDLE));
    s.emitInbox(arrived({ ...ENVELOPE, event_id: "d", delivery: sent }));
    s.emitInbox(updated({ ...ENVELOPE, event_id: "d", delivery: next }, [{ id: 2 }]));

    expect(s.src.drainUrgent()).toEqual([]);
    expect(s.src.drain()).toEqual([
      {
        envelope: { ...ENVELOPE, event_id: "d", delivery: "batched" },
        items: [{ id: 2 }],
        plugin: "p",
      },
    ]);
    s.src.stop();
  });

  it("a restored urgent group stays batched once an update made it so, whatever the next one says", async () => {
    const s = start();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitInbox(arrived({ ...URGENT, event_id: "f" }));
    const sent = s.pushed[0]!;
    s.emitInbox(updated({ ...URGENT, event_id: "f", delivery: "batched" }, [{ id: 2 }]));
    s.emitInbox(updated({ ...URGENT, event_id: "f" }, [{ id: 3 }]));
    s.src.restore(sent);

    expect(s.src.drainUrgent()).toEqual([]);
    expect(s.src.drain()).toEqual([
      {
        envelope: { ...URGENT, event_id: "f", delivery: "batched" },
        items: [{ id: 3 }],
        plugin: "p",
      },
    ]);
    s.src.stop();
  });

  it("a group taken back after its title was left off leaves the count of them", async () => {
    const s = start();
    await s.src.start();
    s.emitIdle(idleTick(HIGH_IDLE));
    for (let n = 1; n <= 26; n++) s.emitInbox(arrived({ ...ENVELOPE, event_id: `r-${n}` }));
    s.emitInbox(updated({ ...ENVELOPE, event_id: "r-1" }, []));

    const sent = s.src.drain();
    expect(sent).toHaveLength(25);
    expect(sent[0]!.overflow).toEqual({ more: 0 });
    s.src.stop();
  });

  it("while away, an update that calls its group time-sensitive leaves it waiting", async () => {
    const s = start();
    await s.src.start();
    s.emitIdle(idleTick(HIGH_IDLE));
    s.emitInbox(arrived({ ...URGENT, event_id: "u-3" }));
    s.emitInbox(
      updated({ ...URGENT, event_id: "u-3", interruption_level: "time-sensitive" }, [{ id: 2 }]),
    );
    s.emitIdle(idleTick(HIGH_IDLE));

    expect(s.pushed).toEqual([]);
    expect(s.src.drainUrgent()).toEqual([
      { envelope: { ...URGENT, event_id: "u-3" }, items: [{ id: 2 }], plugin: "p" },
    ]);
    s.src.stop();
  });

  it("an update for a group that is not held pushes nothing", async () => {
    const s = start();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitInbox(updated({ ...URGENT, event_id: "ghost" }, [{ id: 9 }]));
    s.emitIdle(idleTick(LOW_IDLE));

    expect(s.pushed).toEqual([]);
    expect(s.src.peek()).toEqual([]);
    expect(s.onArrival).not.toHaveBeenCalled();
    expect(s.onUpdate.mock.calls).toEqual([
      [{ envelope: { ...URGENT, event_id: "ghost" }, items: [{ id: 9 }], plugin: "p" }],
    ]);
    s.src.stop();
  });

  it.each([
    [
      "items",
      {},
      [{ id: 2 }],
      [{ envelope: { ...ENVELOPE, event_id: "a" }, items: [{ id: 2 }], plugin: "p" }],
    ],
    [
      "a time-sensitive level, which it does not take",
      { interruption_level: "time-sensitive" },
      [{ id: 2 }],
      [{ envelope: { ...ENVELOPE, event_id: "a" }, items: [{ id: 2 }], plugin: "p" }],
    ],
    ["no items", {}, [], []],
  ])("a restored group follows its update with %s", async (_name, level, nextItems, expected) => {
    const s = start();
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitInbox(arrived({ ...ENVELOPE, event_id: "a" }));
    s.lull.start();
    s.lull.end();
    const sent = s.pushed[0]!;
    s.emitInbox(updated({ ...ENVELOPE, event_id: "a", ...level }, nextItems));
    s.src.restore(sent);

    expect(s.src.drain()).toEqual(expected);
    expect(s.onArrival).toHaveBeenCalledOnce();
    s.src.stop();
  });
});

describe("signals_source — onArrival", () => {
  async function started(isEnabled: () => boolean, onArrival: (group: unknown) => void) {
    const { bus } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();
    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled,
      onInbox,
      listen,
      onArrival,
    });
    await src.start();
    return { src, emitIdle, emitInbox };
  }

  it("reports a group arriving while present and one arriving while away", async () => {
    const onArrival = vi.fn();
    const { src, emitIdle, emitInbox } = await started(() => true, onArrival);

    emitIdle(idleTick(LOW_IDLE));
    emitInbox(batch([{ id: 1 }], 1000, envelopeOf(1)));
    emitIdle(idleTick(HIGH_IDLE));
    emitInbox(batch([{ id: 2 }], 1000, envelopeOf(2)));

    expect(onArrival.mock.calls).toEqual([
      [{ envelope: envelopeOf(1), items: [{ id: 1 }] }],
      [{ envelope: envelopeOf(2), items: [{ id: 2 }] }],
    ]);

    src.stop();
  });

  it("reports nothing while the source is disabled", async () => {
    const onArrival = vi.fn();
    const { src, emitInbox } = await started(() => false, onArrival);

    emitInbox(batch([{ id: 1 }]));

    expect(onArrival).not.toHaveBeenCalled();

    src.stop();
  });
});

describe("signals_source — offer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  async function started(isEnabled: () => boolean) {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox } = fakeInbox();
    const onArrival = vi.fn();
    const lull = fakeLull();
    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled,
      onInbox,
      listen,
      onArrival,
      lull: lull.lull,
    });
    await src.start();
    emitIdle(idleTick(LOW_IDLE));
    return { src, pushed, onArrival, lull };
  }

  it("an offered batched group goes out in the batch turn, label cut, without an arrival report", async () => {
    const { src, pushed, onArrival, lull } = await started(() => true);
    src.offer({ envelope: { ...ENVELOPE, label: "x".repeat(130) }, items: [{ id: 1 }] });
    lull.start();
    expect(pushed.map((e) => [e.event_name, e.payload?.signals])).toEqual([
      [
        "signals.batch",
        [{ envelope: { ...ENVELOPE, label: `${"x".repeat(119)}…` }, items: [{ id: 1 }] }],
      ],
    ]);
    expect(onArrival).not.toHaveBeenCalled();
  });

  it("an offered group is dropped while signals are disabled", async () => {
    const { src, pushed } = await started(() => false);
    src.offer({ envelope: ENVELOPE, items: [{ id: 1 }] });
    await vi.advanceTimersByTimeAsync(300_000);
    expect(pushed).toEqual([]);
    expect(src.drain()).toEqual([]);
  });
});

describe("signals_source — a reacting Thread's group", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const group = (event_id: string, event_type = "thread.input_required"): SignalGroup => ({
    envelope: { ...ENVELOPE, event_id, event_type },
    items: [{ thread_id: event_id }],
  });

  async function started(isEnabled: () => boolean = () => true) {
    const pushed: BusEnvelope[] = [];
    let accepting = true;
    const bus: Pick<EventBus, "push"> = {
      push: vi.fn((e: BusEnvelope) => {
        pushed.push(e);
        return accepting;
      }),
    };
    const busy = fakePipelineBusy(true);
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox } = fakeInbox();
    const lull = fakeLull();
    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled,
      onInbox,
      listen,
      now: () => 7,
      isPipelineBusy: busy.isPipelineBusy,
      subscribePipelineBusy: busy.subscribePipelineBusy,
      lull: lull.lull,
    });
    await src.start();
    return {
      src,
      pushed,
      busy,
      emitIdle,
      lull,
      accept: (next: boolean) => {
        accepting = next;
      },
    };
  }

  const sent = (pushed: BusEnvelope[]) =>
    pushed.map((e) => [
      e.event_name,
      (e.payload?.signals as SignalGroup[]).map((g) => g.envelope.event_id),
    ]);

  it("a held group stays out of a lull and drain, while the unheld groups go", async () => {
    const s = await started();
    s.emitIdle(idleTick(LOW_IDLE));
    s.src.hold("thread:t1");
    s.src.offer(group("thread:t1"));
    s.src.offer(group("run-1"));
    s.busy.setBusy(false);
    s.src.offer(group("run-2"));
    s.lull.start();
    expect(sent(s.pushed)).toEqual([["signals.batch", ["run-1", "run-2"]]]);
    s.lull.end();
    s.src.offer(group("run-3"));
    expect(s.src.drain()).toEqual([group("run-3")]);
  });

  it("fireHeld sends the held Thread groups as one signals.batch turn while she is away, and the third group stays", async () => {
    let enabled = true;
    const s = await started(() => enabled);
    s.src.hold("thread:t1");
    s.src.hold("thread:t2");
    s.src.offer(group("run-1"));
    s.src.offer(group("thread:t1"));
    s.src.offer(group("thread:t2"));
    expect(s.src.fireHeld(["thread:t1", "thread:t2"])).toBe(true);
    enabled = false;
    expect(s.src.fireHeld(["thread:t1", "thread:t2"])).toBe(false);
    expect(s.pushed).toEqual([
      {
        source: "os_event_watcher",
        event_name: "signals.batch",
        ts: 7,
        payload: { signals: [group("thread:t1"), group("thread:t2")] },
      },
    ]);
    enabled = true;
    expect(s.src.drain()).toEqual([group("run-1")]);
  });

  it("fireHeld with byUser pushes dnd_override on the envelope, without it the envelope stays bare", async () => {
    const s = await started();
    s.src.hold("thread:t1");
    s.src.hold("thread:t2");
    s.src.offer(group("thread:t1"));
    s.src.offer(group("thread:t2"));
    expect(s.src.fireHeld(["thread:t1"], true)).toBe(true);
    expect(s.src.fireHeld(["thread:t2"])).toBe(true);
    expect(s.pushed).toEqual([
      {
        source: "os_event_watcher",
        event_name: "signals.batch",
        ts: 7,
        payload: { signals: [group("thread:t1")] },
        dnd_override: true,
      },
      {
        source: "os_event_watcher",
        event_name: "signals.batch",
        ts: 7,
        payload: { signals: [group("thread:t2")] },
      },
    ]);
  });

  it("a fired Thread group restored behind five newer groups leaves on the next drain as a title", async () => {
    const s = await started();
    s.src.hold("thread:t1");
    s.src.offer(group("thread:t1"));
    s.src.fireHeld(["thread:t1"]);
    for (let i = 2; i <= 6; i++) s.src.offer(group(`thread:t${i}`));
    s.src.restore(s.pushed[0]!);

    expect(s.src.drain().map((g) => g.envelope.event_id)).toEqual(
      [1, 2, 3, 4, 5, 6].map((i) => `thread:t${i}`),
    );
  });

  it("a refused fireHeld push leaves both held groups buffered for the next reaction", async () => {
    const s = await started();
    s.emitIdle(idleTick(LOW_IDLE));
    s.src.hold("thread:t1");
    s.src.hold("thread:t2");
    s.src.offer(group("thread:t1"));
    s.src.offer(group("thread:t2"));
    s.accept(false);
    expect(s.src.fireHeld(["thread:t1", "thread:t2"])).toBe(false);
    s.accept(true);
    s.src.release("thread:t1");
    s.src.release("thread:t2");
    expect(sent(s.pushed)).toEqual([["signals.batch", ["thread:t1", "thread:t2"]]]);
    expect(s.src.drain()).toEqual([group("thread:t1"), group("thread:t2")]);
  });

  it("a fired Thread group the dispatcher restores leaves on the next drain, while a newer group of that Thread stays held", async () => {
    const s = await started();
    s.src.hold("thread:t1");
    s.src.offer(group("thread:t1"));
    expect(s.src.fireHeld(["thread:t1"])).toBe(true);
    s.src.restore(s.pushed[0]!);
    expect(s.src.drain()).toEqual([group("thread:t1")]);

    s.src.offer(group("thread:t1"));
    expect(s.src.drain()).toEqual([]);
  });

  it("a group buffered while fireHeld pushes stays buffered after the push", async () => {
    const late = group("run-late");
    let src: ReturnType<typeof createSignalsSource> | undefined;
    const bus: Pick<EventBus, "push"> = {
      push: vi.fn(() => {
        src?.offer(late);
        return true;
      }),
    };
    src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      onInbox: fakeInbox().onInbox,
      listen: fakeListen().listen,
    });
    await src.start();
    src.hold("thread:t1");
    src.offer(group("thread:t1"));
    expect(src.fireHeld(["thread:t1"])).toBe(true);
    expect(src.drain()).toEqual([late]);
  });

  it("release returns a held group to the next drain", async () => {
    const s = await started();
    s.emitIdle(idleTick(LOW_IDLE));
    s.src.hold("thread:t1");
    s.src.offer(group("thread:t1"));
    expect(s.src.drain()).toEqual([]);
    s.src.release("thread:t1");
    expect(s.src.drain()).toEqual([group("thread:t1")]);
  });

  it("withdraw drops the buffered thread.input_required group and keeps a thread.failed group with that event id", async () => {
    const s = await started();
    s.emitIdle(idleTick(LOW_IDLE));
    s.src.offer(group("thread:t1"));
    s.src.offer(group("thread:t2", "thread.failed"));
    s.src.withdraw("thread:t1", "thread.input_required");
    s.src.withdraw("thread:t2", "thread.input_required");
    expect(s.src.drain()).toEqual([group("thread:t2", "thread.failed")]);
  });
});

describe("signals_source — a plugin's group is ungated", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const URGENT = { ...ENVELOPE, delivery: "urgent" as const };

  function setup(isEnabled: () => boolean, busy?: ReturnType<typeof fakePipelineBusy>) {
    const { bus, pushed } = fakeBus();
    const { listen, emit: emitIdle } = fakeListen();
    const { onInbox, emit: emitInbox } = fakeInbox();
    const src = createSignalsSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled,
      onInbox,
      listen,
      isPipelineBusy: busy?.isPipelineBusy,
    });
    return { src, pushed, emitIdle, emitInbox };
  }

  it("while off, a plugin's urgent group fires live when present and catches up on return when away, and a group without a plugin is dropped", async () => {
    const s = setup(() => false);
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    s.emitInbox(fromPlugin({ ...URGENT, event_id: "p-1" }));
    s.emitInbox(batch([{ id: 2 }], 1, { ...URGENT, event_id: "http-1" }));
    s.emitIdle(idleTick(HIGH_IDLE));
    s.emitInbox(fromPlugin({ ...URGENT, event_id: "p-2" }));
    s.emitInbox(batch([{ id: 3 }], 1, { ...URGENT, event_id: "http-2" }));
    s.emitIdle(idleTick(LOW_IDLE));
    expect(fired(s.pushed)).toEqual([
      [
        "signals.urgent",
        [
          {
            envelope: { ...URGENT, event_id: "p-1" },
            items: [{ id: 1 }],
            plugin: "p",
          },
        ],
      ],
      [
        "signals.urgent_catchup",
        [
          {
            envelope: { ...URGENT, event_id: "p-2" },
            items: [{ id: 1 }],
            plugin: "p",
          },
        ],
      ],
    ]);
  });

  it("turning off while away purges the gated groups of both buffers on the next tick, and only the plugin's batched group stays for drain", async () => {
    let enabled = true;
    const s = setup(() => enabled);
    await s.src.start();
    s.emitIdle(idleTick(HIGH_IDLE));
    s.emitInbox(batch([{ id: 1 }], 1, envelopeOf(1)));
    s.emitInbox(batch([{ id: 3 }], 1, { ...URGENT, event_id: "http-3" }));
    s.emitInbox(fromPlugin(envelopeOf(2), [{ id: 2 }]));
    enabled = false;
    s.emitIdle(idleTick(HIGH_IDLE));
    enabled = true;
    s.emitIdle(idleTick(LOW_IDLE));
    expect(s.pushed).toEqual([]);
    expect(s.src.drain()).toEqual([{ envelope: envelopeOf(2), items: [{ id: 2 }], plugin: "p" }]);
  });

  it("while off, drain takes only the plugin's group and the gated group stays buffered until a tick", async () => {
    let enabled = true;
    const s = setup(() => enabled);
    await s.src.start();
    s.emitInbox(batch([{ id: 1 }], 1, envelopeOf(1)));
    s.emitInbox(fromPlugin(envelopeOf(2), [{ id: 2 }]));
    enabled = false;
    expect(s.src.drain()).toEqual([{ envelope: envelopeOf(2), items: [{ id: 2 }], plugin: "p" }]);
    enabled = true;
    expect(s.src.drain()).toEqual([{ envelope: envelopeOf(1), items: [{ id: 1 }] }]);
  });

  it("while off, restore of a dropped turn restores only the plugin's group", async () => {
    let enabled = false;
    const s = setup(() => enabled);
    await s.src.start();
    const gated = { envelope: envelopeOf(1), items: [{ id: 1 }] };
    const ungated = {
      envelope: envelopeOf(2),
      items: [{ id: 2 }],
      plugin: "p",
    };
    s.src.restore({
      source: "timer_scheduler",
      event_name: "signals.batch",
      ts: 1,
      payload: { signals: [gated, ungated] },
    });
    enabled = true;
    expect(s.src.drain()).toEqual([ungated]);
  });

  it("withdraw removes the buffered Thread group and keeps a plugin's group with the same event id and event type", async () => {
    const s = setup(() => true);
    await s.src.start();
    const thread: SignalGroup = {
      envelope: { ...ENVELOPE, event_id: "thread:t1", event_type: "thread.input_required" },
      items: [{ thread_id: "t1" }],
    };
    s.emitInbox(fromPlugin(thread.envelope, [{ id: 2 }]));
    s.src.offer(thread);
    s.src.withdraw("thread:t1", "thread.input_required");
    expect(s.src.drain()).toEqual([{ envelope: thread.envelope, items: [{ id: 2 }], plugin: "p" }]);
  });

  it("a plugin's group with a held Thread group's event id is neither held nor fired with it, and both stay buffered", async () => {
    const s = setup(() => true, fakePipelineBusy(true));
    await s.src.start();
    s.emitIdle(idleTick(LOW_IDLE));
    const thread: SignalGroup = {
      envelope: {
        ...ENVELOPE,
        event_id: "thread:t1",
        event_type: "thread.input_required",
      },
      items: [{ thread_id: "t1" }],
    };
    s.src.hold("thread:t1");
    s.src.offer(thread);
    s.emitInbox(fromPlugin(thread.envelope, [{ id: 2 }]));
    expect(s.src.fireHeld(["thread:t1"])).toBe(true);
    expect(fired(s.pushed)).toEqual([["signals.batch", [thread]]]);
    expect(s.src.drain()).toEqual([{ envelope: thread.envelope, items: [{ id: 2 }], plugin: "p" }]);
  });
});
