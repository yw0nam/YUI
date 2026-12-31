/**
 * milestone-source.test.ts — once-per-day client clock facts.
 *
 * Locks behavior over the shared `os_event` channel (bare `os_idle_tick`):
 *  - first present tick of the local day → one `time_milestone.first_activity` envelope.
 *  - later ticks the same day → nothing, and the signal buffers stay untouched.
 *  - persisted day mark survives a restart; a crossed midnight re-arms the milestone.
 *  - away / null idle / isEnabled() false → no fire and no drain.
 *  - a bus-rejected push leaves the day unmarked; a failed or empty drain still fires.
 *  - off-Tauri degrade + start idempotency.
 */

import { describe, expect, it, vi } from "vitest";
import type { SignalGroup } from "../../../contract";
import type { BusEnvelope, EventBus } from "../../../dispatcher/core/event-bus";
import type { OsEventListen, OsEventPayload } from "../../../io/window/tauri-listen";
import type { PersistedStorage } from "../../../settings/persisted-store";
import type { LastTogetherStore } from "../../../settings/presence/last-together-settings";
import { createMilestoneSource } from "./milestone-source";

/** `accepts` answers per push, so a test can make the bus reject the first candidate. */
function fakeBus(accepts: () => boolean = () => true): {
  bus: Pick<EventBus, "push">;
  pushed: BusEnvelope[];
} {
  const pushed: BusEnvelope[] = [];
  const bus: Pick<EventBus, "push"> = {
    push: vi.fn((e: BusEnvelope) => {
      pushed.push(e);
      return accepts();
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

function idleTick(os_idle_ms: number | null | undefined, ts = 0): OsEventPayload {
  return { event_name: "os_idle_tick", ts, data: { os_idle_ms } };
}

function fakeLastTogether(initial: { at: number | null } = { at: null }): {
  store: Pick<LastTogetherStore, "get" | "record">;
  saved: number[];
} {
  const saved: number[] = [];
  const store: Pick<LastTogetherStore, "get" | "record"> = {
    get: () => ({ at: saved.at(-1) ?? initial.at }),
    record: (now) => {
      saved.push(now);
    },
  };
  return { store, saved };
}

function fakeFiredStorage(initial: Record<string, string> = {}): {
  storage: PersistedStorage<Record<string, string>>;
  save: ReturnType<typeof vi.fn>;
} {
  let fired = { ...initial };
  const save = vi.fn((next: Record<string, string>) => {
    fired = { ...next };
  });
  return { storage: { load: () => ({ ...fired }), save }, save };
}

const PRESENT_MAX = 10_000;

/** epoch ms for a given local date/time. */
function at(y: number, mo: number, d: number, h: number, mi: number): number {
  return new Date(y, mo, d, h, mi, 0, 0).getTime();
}

function group(id: string): SignalGroup {
  return {
    envelope: {
      source: "n8n",
      event_type: "daily_briefing",
      delivery: "batched",
      event_id: id,
      occurred_at: 1_787_449_000_000,
    },
    items: [{ skill: "yui-daily-briefing" }],
  };
}

describe("milestone_source — first present tick of the day", () => {
  it("pushes one time_milestone.first_activity envelope carrying the drained groups", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    const { storage, save } = fakeFiredStorage();
    const groups = [group("daily-briefing:2026-09-11")];
    const drainSignals = vi.fn(() => groups);
    const t = at(2026, 5, 15, 8, 12);
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      lastTogether: fakeLastTogether().store,
      isEnabled: () => true,
      drainSignals,
      firedStorage: storage,
      listen,
      now: () => t,
    });
    await src.start();

    emit(idleTick(500));

    expect(pushed).toEqual([
      {
        source: "os_event_watcher",
        event_name: "time_milestone.first_activity",
        ts: t,
        payload: {
          name: "first_activity",
          local_time: "08:12",
          last_together: null,
          signals: groups,
        },
      },
    ]);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ first_activity: "2026-5-15" });
  });
});

describe("milestone_source — corrupt fired-day load", () => {
  it("drops a non-string stored entry when it saves the day's mark", async () => {
    const { bus } = fakeBus();
    const { listen, emit } = fakeListen();
    const { storage, save } = fakeFiredStorage({ corrupt: 123 as unknown as string });
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      lastTogether: fakeLastTogether().store,
      isEnabled: () => true,
      drainSignals: () => [],
      firedStorage: storage,
      listen,
      now: () => at(2026, 5, 15, 8, 12),
    });
    await src.start();

    emit(idleTick(500));

    expect(save).toHaveBeenCalledWith({ first_activity: "2026-5-15" });
  });
});

describe("milestone_source — once-per-day mark", () => {
  it("a second present tick the same day fires nothing and drains nothing", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    const { storage } = fakeFiredStorage();
    const drainSignals = vi.fn(() => []);
    let t = at(2026, 5, 15, 8, 12);
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      lastTogether: fakeLastTogether().store,
      isEnabled: () => true,
      drainSignals,
      firedStorage: storage,
      listen,
      now: () => t,
    });
    await src.start();

    emit(idleTick(500));
    t = at(2026, 5, 15, 9, 30);
    emit(idleTick(500));

    expect(pushed).toHaveLength(1);
    expect(drainSignals).toHaveBeenCalledTimes(1);
  });

  it("a same-day restart reads the persisted mark and stays silent", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    const { storage } = fakeFiredStorage({ first_activity: "2026-5-15" });
    const drainSignals = vi.fn(() => []);
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      lastTogether: fakeLastTogether().store,
      isEnabled: () => true,
      drainSignals,
      firedStorage: storage,
      listen,
      now: () => at(2026, 5, 15, 8, 12),
    });
    await src.start();

    emit(idleTick(500));

    expect(pushed).toHaveLength(0);
    expect(drainSignals).not.toHaveBeenCalled();
  });

  it("one instance running across midnight fires again on the first present tick after it", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    const { storage } = fakeFiredStorage();
    let t = at(2026, 5, 15, 23, 50);
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      lastTogether: fakeLastTogether().store,
      isEnabled: () => true,
      drainSignals: () => [],
      firedStorage: storage,
      listen,
      now: () => t,
    });
    await src.start();

    emit(idleTick(500));
    expect(pushed).toHaveLength(1);

    t = at(2026, 5, 16, 0, 5);
    emit(idleTick(500));

    expect(pushed).toHaveLength(2);
    expect(pushed[1].payload?.local_time).toBe("00:05");
  });
});

describe("milestone_source — bus rejection", () => {
  it("leaves the day unmarked when the bus rejects the candidate, and retries next tick", async () => {
    let accepted = false;
    const { bus, pushed } = fakeBus(() => accepted);
    const { listen, emit } = fakeListen();
    const { storage, save } = fakeFiredStorage();
    let t = at(2026, 5, 15, 8, 12);
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      lastTogether: fakeLastTogether().store,
      isEnabled: () => true,
      drainSignals: () => [],
      firedStorage: storage,
      listen,
      now: () => t,
    });
    await src.start();

    emit(idleTick(500));
    expect(pushed).toHaveLength(1);
    expect(save).not.toHaveBeenCalled();

    accepted = true;
    t = at(2026, 5, 15, 8, 30);
    emit(idleTick(500));

    expect(pushed).toHaveLength(2);
    expect(pushed[1].payload?.local_time).toBe("08:30");
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ first_activity: "2026-5-15" });
  });
});

describe("milestone_source — drained groups", () => {
  it("omits the signals key when no group was buffered", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      lastTogether: fakeLastTogether().store,
      isEnabled: () => true,
      drainSignals: () => [],
      firedStorage: fakeFiredStorage().storage,
      listen,
      now: () => at(2026, 5, 15, 8, 12),
    });
    await src.start();

    emit(idleTick(500));

    expect(pushed[0].payload).toEqual({
      name: "first_activity",
      local_time: "08:12",
      last_together: null,
    });
  });

  it("still fires, without signals, when the drain throws", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    const drainSignals = vi.fn((): SignalGroup[] => {
      throw new Error("buffer unreachable");
    });
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      lastTogether: fakeLastTogether().store,
      isEnabled: () => true,
      drainSignals,
      firedStorage: fakeFiredStorage().storage,
      listen,
      now: () => at(2026, 5, 15, 8, 12),
    });
    await src.start();

    expect(() => emit(idleTick(500))).not.toThrow();
    expect(drainSignals).toHaveBeenCalledTimes(1);
    expect(pushed).toHaveLength(1);
    expect(pushed[0].payload).toEqual({
      name: "first_activity",
      local_time: "08:12",
      last_together: null,
    });
  });
});

describe("milestone_source — last together", () => {
  it("carries the stored at from before this tick on the fired payload", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    const storedAt = at(2026, 5, 14, 22, 3);
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      drainSignals: () => [],
      lastTogether: fakeLastTogether({ at: storedAt }).store,
      firedStorage: fakeFiredStorage().storage,
      listen,
      now: () => at(2026, 5, 15, 8, 12),
    });
    await src.start();

    emit(idleTick(500));

    expect(pushed[0].payload).toEqual({
      name: "first_activity",
      local_time: "08:12",
      last_together: storedAt,
    });
  });

  it("fires with last_together null when nothing is stored yet", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      drainSignals: () => [],
      lastTogether: fakeLastTogether().store,
      firedStorage: fakeFiredStorage().storage,
      listen,
      now: () => at(2026, 5, 15, 8, 12),
    });
    await src.start();

    emit(idleTick(500));

    expect(pushed[0].payload).toEqual({
      name: "first_activity",
      local_time: "08:12",
      last_together: null,
    });
  });

  it("records on present ticks and not on absent ticks", async () => {
    const { bus } = fakeBus();
    const { listen, emit } = fakeListen();
    const { store, saved } = fakeLastTogether();
    let t = at(2026, 5, 15, 8, 12);
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      drainSignals: () => [],
      lastTogether: store,
      firedStorage: fakeFiredStorage().storage,
      listen,
      now: () => t,
    });
    await src.start();

    emit(idleTick(500));
    t += 30_000;
    emit(idleTick(500));
    t += 31_000;
    emit(idleTick(500));
    emit(idleTick(PRESENT_MAX + 1));
    emit(idleTick(null));

    expect(saved).toEqual([
      at(2026, 5, 15, 8, 12),
      at(2026, 5, 15, 8, 12) + 30_000,
      at(2026, 5, 15, 8, 12) + 61_000,
    ]);
  });

  it("carries the day's pre-write at when the first push is rejected and retried", async () => {
    let accepted = false;
    const { bus, pushed } = fakeBus(() => accepted);
    const { listen, emit } = fakeListen();
    const storedAt = at(2026, 5, 14, 22, 3);
    const { store } = fakeLastTogether({ at: storedAt });
    let t = at(2026, 5, 15, 8, 12);
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => true,
      drainSignals: () => [],
      lastTogether: store,
      firedStorage: fakeFiredStorage().storage,
      listen,
      now: () => t,
    });
    await src.start();

    emit(idleTick(500));
    accepted = true;
    t = at(2026, 5, 15, 8, 30);
    emit(idleTick(500));

    expect(pushed[1].payload?.last_together).toBe(storedAt);
  });

  it("carries the day's pre-write at when the schedule turns on mid-day", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    const storedAt = at(2026, 5, 14, 22, 3);
    const { store } = fakeLastTogether({ at: storedAt });
    let enabled = false;
    let t = at(2026, 5, 15, 8, 0);
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      isEnabled: () => enabled,
      drainSignals: () => [],
      lastTogether: store,
      firedStorage: fakeFiredStorage().storage,
      listen,
      now: () => t,
    });
    await src.start();

    emit(idleTick(500));
    enabled = true;
    t = at(2026, 5, 15, 11, 0);
    emit(idleTick(500));

    expect(pushed[0].payload?.last_together).toBe(storedAt);
  });
});

describe("milestone_source — presence gate", () => {
  const cases: Array<[string, number | null | undefined, number]> = [
    ["idle exactly at the threshold", PRESENT_MAX, 1],
    ["idle one millisecond above the threshold", PRESENT_MAX + 1, 0],
    ["null idle", null, 0],
    ["undefined idle", undefined, 0],
  ];

  it.each(cases)("%s → %i push", async (_name, idle, expected) => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    const { storage } = fakeFiredStorage();
    const drainSignals = vi.fn(() => []);
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      lastTogether: fakeLastTogether().store,
      isEnabled: () => true,
      drainSignals,
      firedStorage: storage,
      listen,
      now: () => at(2026, 5, 15, 8, 12),
    });
    await src.start();

    emit(idleTick(idle));

    expect(pushed).toHaveLength(expected);
    expect(drainSignals).toHaveBeenCalledTimes(expected);
  });
});

describe("milestone_source — enable gate", () => {
  it("isEnabled() false → no fire, no drain, no persist", async () => {
    const { bus, pushed } = fakeBus();
    const { listen, emit } = fakeListen();
    const { storage, save } = fakeFiredStorage();
    const drainSignals = vi.fn(() => []);
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      lastTogether: fakeLastTogether().store,
      isEnabled: () => false,
      drainSignals,
      firedStorage: storage,
      listen,
      now: () => at(2026, 5, 15, 8, 12),
    });
    await src.start();

    emit(idleTick(500));

    expect(pushed).toHaveLength(0);
    expect(drainSignals).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
});

describe("milestone_source — lifecycle", () => {
  it("start() with no resolvable listen does not throw, stop() is safe", async () => {
    const { bus, pushed } = fakeBus();
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      lastTogether: fakeLastTogether().store,
      isEnabled: () => true,
      drainSignals: () => [],
      firedStorage: fakeFiredStorage().storage,
      listen: undefined,
    });

    await expect(src.start()).resolves.toBeUndefined();
    expect(() => src.stop()).not.toThrow();
    expect(pushed).toHaveLength(0);
  });

  it("subscribes once even when start() is called twice, and stop() unlistens", async () => {
    const { bus } = fakeBus();
    const { listen, unlisten } = fakeListen();
    const src = createMilestoneSource({
      bus,
      presentMaxIdleMs: () => PRESENT_MAX,
      lastTogether: fakeLastTogether().store,
      isEnabled: () => true,
      drainSignals: () => [],
      firedStorage: fakeFiredStorage().storage,
      listen,
    });

    await src.start();
    await src.start();
    expect(listen).toHaveBeenCalledTimes(1);

    src.stop();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });
});
