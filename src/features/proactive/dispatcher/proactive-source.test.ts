/**
 * proactive-source.test.ts — idle-gap proactive firing source.
 *
 * Locks behavior over the shared `os_event` channel (bare `os_idle_tick`):
 *  - present (idle ≤ present_max) + gap ≥ cue.idle_min*60000 → fire, then re-fire every cue.idle_min.
 *  - away / null idle → ignore (presence alone does NOT reset the gap).
 *  - noteInteraction() resets the timer + clears the per-cue schedules.
 *  - multiple thresholds fire as the gap grows; overlapping cues push longest-idle_min first.
 *  - isEnabled()/per-cue enabled gate firing only.
 *  - off-Tauri degrade + start idempotency.
 */

import { describe, expect, it, vi } from "vitest";
import type { BusEnvelope, EventBus } from "../../../dispatcher/core/event-bus";
import type { OsEventListen, OsEventPayload } from "../../../io/window/tauri-listen";
import type { ProactiveCue } from "../../../settings/cues/proactive-settings";
import { createProactiveSource } from "./proactive-source";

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

function fakeListen(): {
  listen: OsEventListen;
  emit: (p: OsEventPayload) => void;
  unlisten: ReturnType<typeof vi.fn>;
} {
  let handler: ((e: { payload: OsEventPayload }) => void) | undefined;
  const unlisten = vi.fn();
  const listen: OsEventListen = vi.fn(async (_event, h) => {
    handler = h;
    return unlisten;
  });
  return {
    listen,
    emit: (payload) => handler?.({ payload }),
    unlisten,
  };
}

function idleTick(os_idle_ms: number | null, ts = 0): OsEventPayload {
  return { event_name: "os_idle_tick", ts, data: { os_idle_ms } };
}

const PRESENT_MAX = 10_000;
const MIN = 60_000;

function cue(over: Partial<ProactiveCue> = {}): ProactiveCue {
  return {
    id: "mid_check",
    label: "슬슬 체크",
    context: "ctx",
    idle_min: 10,
    enabled: true,
    ...over,
  };
}

describe("proactive_source — re-fires every idle_min while present", () => {
  it("fires at the threshold, then again each period", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    let t = 0;
    const src = createProactiveSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      getCues: () => [cue({ idle_min: 10 })],
      isEnabled: () => true,
      listen,
      now: () => t,
    });
    await src.start(); // lastInteractionTs = 0

    // before threshold → no fire.
    t = 10 * MIN - 1;
    emit(idleTick(500));
    expect(pushed).toHaveLength(0);

    // at threshold → fire.
    t = 10 * MIN;
    emit(idleTick(500));
    expect(pushed).toHaveLength(1);

    // mid-period (one period not yet elapsed since last fire) → no-op.
    t = 15 * MIN;
    emit(idleTick(500));
    expect(pushed).toHaveLength(1);

    // one full period after the first fire → re-fire.
    t = 20 * MIN;
    emit(idleTick(500));
    expect(pushed).toHaveLength(2);

    // another period → re-fire again.
    t = 30 * MIN;
    emit(idleTick(500));
    expect(pushed).toHaveLength(3);
  });
});

describe("proactive_source — gating", () => {
  it("skips when away (idle > present_max)", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    let t = 0;
    const src = createProactiveSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      getCues: () => [cue({ idle_min: 10 })],
      isEnabled: () => true,
      listen,
      now: () => t,
    });
    await src.start();
    t = 20 * MIN;
    emit(idleTick(PRESENT_MAX + 1));
    expect(pushed).toHaveLength(0);
  });

  it("skips when idle is null", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    let t = 0;
    const src = createProactiveSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      getCues: () => [cue({ idle_min: 10 })],
      isEnabled: () => true,
      listen,
      now: () => t,
    });
    await src.start();
    t = 20 * MIN;
    emit(idleTick(null));
    expect(pushed).toHaveLength(0);
  });

  it("isEnabled() = false → no fire", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    let t = 0;
    const src = createProactiveSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      getCues: () => [cue({ idle_min: 10 })],
      isEnabled: () => false,
      listen,
      now: () => t,
    });
    await src.start();
    t = 20 * MIN;
    emit(idleTick(500));
    expect(pushed).toHaveLength(0);
  });

  it("per-cue enabled:false → that cue does not fire", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    let t = 0;
    const src = createProactiveSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      getCues: () => [cue({ idle_min: 10, enabled: false })],
      isEnabled: () => true,
      listen,
      now: () => t,
    });
    await src.start();
    t = 20 * MIN;
    emit(idleTick(500));
    expect(pushed).toHaveLength(0);
  });
});

describe("proactive_source — noteInteraction resets", () => {
  it("noteInteraction() resets timer + clears schedules → period restarts from new anchor", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    let t = 0;
    const src = createProactiveSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      getCues: () => [cue({ idle_min: 10 })],
      isEnabled: () => true,
      listen,
      now: () => t,
    });
    await src.start();

    t = 10 * MIN;
    emit(idleTick(500));
    expect(pushed).toHaveLength(1);

    // user interacts at t=10min → reset gap + clear latch.
    src.noteInteraction();

    t = 10 * MIN + (10 * MIN - 1);
    emit(idleTick(500));
    expect(pushed).toHaveLength(1); // not yet

    t = 10 * MIN + 10 * MIN;
    emit(idleTick(500));
    expect(pushed).toHaveLength(2);
  });

  it("noteInteraction(ts) uses an explicit timestamp", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    let t = 0;
    const src = createProactiveSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      getCues: () => [cue({ idle_min: 10 })],
      isEnabled: () => true,
      listen,
      now: () => t,
    });
    await src.start();

    src.noteInteraction(5 * MIN);
    t = 15 * MIN - 1;
    emit(idleTick(500));
    expect(pushed).toHaveLength(0);

    t = 15 * MIN;
    emit(idleTick(500));
    expect(pushed).toHaveLength(1);
  });
});

describe("proactive_source — multiple thresholds", () => {
  it("each threshold fires as its gap is reached", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    let t = 0;
    const cues = [
      cue({ id: "short_break", idle_min: 5 }),
      cue({ id: "mid_check", idle_min: 10 }),
      cue({ id: "long_focus", idle_min: 30 }),
    ];
    const src = createProactiveSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      getCues: () => cues,
      isEnabled: () => true,
      listen,
      now: () => t,
    });
    await src.start();

    // only short_break has reached its period.
    t = 5 * MIN;
    emit(idleTick(500));
    expect(pushed.map((e) => e.event_name)).toEqual(["proactive.short_break"]);

    // short_break re-fires (10min - 5min last fire = one period), mid_check first-fires.
    // longest idle_min within the same tick is pushed first.
    t = 10 * MIN;
    emit(idleTick(500));
    expect(pushed.map((e) => e.event_name)).toEqual([
      "proactive.short_break",
      "proactive.mid_check",
      "proactive.short_break",
    ]);
  });

  it("overlapping cues in one tick push longest idle_min first", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    let t = 0;
    // intentionally NOT in idle_min order — source must sort.
    const cues = [
      cue({ id: "short_break", idle_min: 5 }),
      cue({ id: "mid_check", idle_min: 10 }),
      cue({ id: "long_focus", idle_min: 30 }),
    ];
    const src = createProactiveSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      getCues: () => cues,
      isEnabled: () => true,
      listen,
      now: () => t,
    });
    await src.start();

    // t=30min: all three have reached their period simultaneously (anchor = 0).
    t = 30 * MIN;
    emit(idleTick(500));
    expect(pushed.map((e) => e.event_name)).toEqual([
      "proactive.long_focus",
      "proactive.mid_check",
      "proactive.short_break",
    ]);
    // every envelope in the tick shares the single tickNow timestamp.
    expect(pushed.every((e) => e.ts === 30 * MIN)).toBe(true);
  });
});

describe("proactive_source — payload shape", () => {
  it("emits the timer_scheduler proactive.<id> envelope", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    let t = 0;
    const src = createProactiveSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      getCues: () => [cue({ id: "mid_check", label: "체크", context: "ctx", idle_min: 10 })],
      isEnabled: () => true,
      listen,
      now: () => t,
    });
    await src.start();

    t = 12 * MIN;
    emit(idleTick(500));

    const e = pushed[0];
    expect(e.source).toBe("timer_scheduler");
    expect(e.event_name).toBe("proactive.mid_check");
    expect(e.ts).toBe(t);
    expect(e.payload?.cue_id).toBe("mid_check");
    expect(e.payload?.label).toBe("체크");
    expect(e.payload?.context).toBe("ctx");
    expect(e.payload?.gap_ms).toBe(12 * MIN);
  });
});

describe("proactive_source — live getCues edits", () => {
  it("applies cues added after start at fire time", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    let t = 0;
    const cues: ProactiveCue[] = [];
    const src = createProactiveSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      getCues: () => cues,
      isEnabled: () => true,
      listen,
      now: () => t,
    });
    await src.start();

    t = 20 * MIN;
    emit(idleTick(500));
    expect(pushed).toHaveLength(0);

    cues.push(cue({ id: "mid_check", idle_min: 10 }));
    emit(idleTick(500));
    expect(pushed).toHaveLength(1);
    expect(pushed[0].event_name).toBe("proactive.mid_check");
  });
});

describe("proactive_source — start idempotency", () => {
  it("subscribes once even when start() is called twice", async () => {
    const { bus } = fakeBus();
    const { listen } = fakeListen();
    const src = createProactiveSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      getCues: () => [cue()],
      isEnabled: () => true,
      listen,
    });
    await src.start();
    await src.start();
    expect(listen).toHaveBeenCalledTimes(1);
  });
});

describe("proactive_source — off-Tauri degrade", () => {
  it("start() with no resolvable listen does not throw, stop() is safe", async () => {
    const { bus, pushed } = fakeBus();
    const src = createProactiveSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      getCues: () => [cue()],
      isEnabled: () => true,
      listen: undefined,
    });
    await expect(src.start()).resolves.toBeUndefined();
    expect(() => src.stop()).not.toThrow();
    expect(pushed).toHaveLength(0);
  });
});

type Handler = (e: { payload: OsEventPayload }) => void;

/** A listen whose every call stays pending until the test resolves it. */
function deferredListen(): {
  listen: OsEventListen;
  calls: { handler: Handler; resolve: (unlisten: () => void | Promise<void>) => void }[];
} {
  const calls: { handler: Handler; resolve: (unlisten: () => void | Promise<void>) => void }[] = [];
  const listen: OsEventListen = vi.fn(
    (_event, handler) =>
      new Promise<() => void>((resolve) => {
        calls.push({ handler, resolve: (unlisten) => resolve(unlisten as () => void) });
      }),
  );
  return { listen, calls };
}

function lifecycleSource(listen: OsEventListen) {
  const { bus, pushed } = fakeBus();
  const clock = { t: 0 };
  const src = createProactiveSource({
    bus,
    presentMaxIdleMs: () => PRESENT_MAX,
    getCues: () => [cue({ idle_min: 10 })],
    isEnabled: () => true,
    listen,
    now: () => clock.t,
  });
  return { src, pushed, clock };
}

describe("proactive_source — start/stop lifecycle races", () => {
  it("concurrent start() calls share one subscription", async () => {
    const { listen, calls } = deferredListen();
    const { src } = lifecycleSource(listen);

    let settled = 0;
    const both = Promise.all([src.start(), src.start()]).then(() => {
      settled += 1;
    });
    await Promise.resolve();
    expect(settled).toBe(0);

    for (const call of calls) call.resolve(vi.fn());
    await both;

    expect(listen).toHaveBeenCalledTimes(1);
  });

  it("stop() while start() is pending releases the late subscription and ignores its ticks", async () => {
    const { listen, calls } = deferredListen();
    const { src, pushed, clock } = lifecycleSource(listen);
    const unlisten = vi.fn();

    const started = src.start();
    src.stop();
    calls[0]?.resolve(unlisten);
    await started;
    clock.t = 20 * MIN;
    calls[0]?.handler({ payload: idleTick(500) });

    expect(unlisten).toHaveBeenCalledTimes(1);
    expect(pushed).toEqual([]);
  });

  it.each([
    { order: "first listen resolves first", firstFirst: true },
    { order: "second listen resolves first", firstFirst: false },
  ])("start, stop, start keeps only the second subscription ($order)", async ({ firstFirst }) => {
    const { listen, calls } = deferredListen();
    const { src, pushed, clock } = lifecycleSource(listen);
    const unlisten1 = vi.fn();
    const unlisten2 = vi.fn();

    const p1 = src.start();
    src.stop();
    const p2 = src.start();
    if (firstFirst) {
      calls[0]?.resolve(unlisten1);
      calls[1]?.resolve(unlisten2);
    } else {
      calls[1]?.resolve(unlisten2);
      calls[0]?.resolve(unlisten1);
    }
    await Promise.all([p1, p2]);
    clock.t = 20 * MIN;

    expect(unlisten1).toHaveBeenCalledTimes(1);
    expect(unlisten2).not.toHaveBeenCalled();
    calls[0]?.handler({ payload: idleTick(500) });
    expect(pushed).toEqual([]);
    calls[1]?.handler({ payload: idleTick(500) });
    expect(pushed.map((e) => e.event_name)).toEqual(["proactive.mid_check"]);
  });

  it("a rejecting async unlisten on stop() raises no unhandled rejection", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      // A plain function: a vi.fn would observe the rejected promise and mark it handled.
      const rejecting = () => Promise.reject(new Error("ipc failed"));
      const { src } = lifecycleSource(
        vi.fn(async () => rejecting as unknown as () => void) as unknown as OsEventListen,
      );
      await src.start();
      src.stop();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});

describe("proactive_source — noticing handoff", () => {
  it("hands a due cue to noticing instead of the bus, keeps it consumed, and resumes the bus once inactive", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    let t = 0;
    let active = true;
    const onDueCue = vi.fn();
    const src = createProactiveSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      getCues: () => [cue({ idle_min: 10 })],
      isEnabled: () => true,
      isNoticingActive: () => active,
      onDueCue,
      listen,
      now: () => t,
    });
    await src.start();

    t = 10 * MIN;
    emit(idleTick(500));
    expect([pushed.length, onDueCue.mock.calls.length]).toEqual([0, 1]);

    // The handoff consumes the cue like a bus fire does, so a tick just after waits.
    t = 10 * MIN + 1_000;
    emit(idleTick(500));
    expect([pushed.length, onDueCue.mock.calls.length]).toEqual([0, 1]);

    t = 20 * MIN;
    emit(idleTick(500));
    expect([pushed.length, onDueCue.mock.calls.length]).toEqual([0, 2]);

    active = false;
    t = 30 * MIN;
    emit(idleTick(500));
    expect(pushed.map((e) => e.event_name)).toEqual(["proactive.mid_check"]);
  });
});
