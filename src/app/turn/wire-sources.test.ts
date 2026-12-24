import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SignalEnvelope, SignalGroup } from "../../contract";
import type { BusEnvelope, EventBus } from "../../dispatcher/core/event-bus";
import type { CharacterAddressed, UserTurnRouted } from "../../io/bridge/settings-bridge";
import type { OsEventListen, OsEventPayload } from "../../io/window/tauri-listen";
import { createScreenKnobSettings, mergeScreen } from "../../settings/capture/screen-settings";
import type { ProactiveSettings } from "../../settings/cues/proactive-settings";
import type { ScheduleSettings } from "../../settings/cues/schedule-settings";
import { createFlagSettings } from "../../settings/persisted-store";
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

const PRESENT_MAX = 5000;
const SCREEN_CONFIG = {
  prev_dwell_ms: 600000,
  settle_ms: 90000,
  long_session_ms: 2700000,
};

const proactiveCue = (id: string, idle_min: number): ProactiveSettings["entries"][number] => ({
  id,
  label: id,
  context: "ctx",
  idle_min,
  enabled: true,
});

const scheduledCue = (id: string, time: string): ScheduleSettings["entries"][number] => ({
  id,
  label: id,
  context: "ctx",
  time,
  enabled: true,
});

const idleTick = (os_idle_ms: number, frontmost_app?: string): OsEventPayload => ({
  event_name: "os_idle_tick",
  ts: 0,
  data: { os_idle_ms, ...(frontmost_app ? { frontmost_app } : {}) },
});

function signalEnvelope(event_id: string, delivery: "batched" | "urgent"): SignalEnvelope {
  return {
    source: "n8n",
    event_type: "workflow_done",
    delivery,
    event_id,
    occurred_at: 1_787_449_000_000,
  };
}

function signalGroup(
  event_id: string,
  delivery: "batched" | "urgent",
  items: Array<Record<string, unknown>> = [{ id: 1 }],
): SignalGroup {
  return { envelope: signalEnvelope(event_id, delivery), items };
}

function emitInbox(group: SignalGroup): void {
  channel.emit("signals-inbox", { signals: group.items, ts: 1000, envelope: group.envelope });
}

type WiredSources = ReturnType<typeof wireDispatcherSources>;
const active: WiredSources[] = [];

function stopAll(): void {
  for (const sources of active.splice(0)) {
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
  }
}

/** Pacer stub whose hold state the test drives directly. */
function fakePacer(holding = false) {
  let current = holding;
  const subscribers = new Set<(holding: boolean) => void>();
  return {
    isHolding: () => current,
    subscribe: (cb: (holding: boolean) => void) => {
      subscribers.add(cb);
      return () => {
        subscribers.delete(cb);
      };
    },
    setHolding(next: boolean): void {
      current = next;
      for (const cb of subscribers) cb(next);
    },
  };
}

/** Pipeline-busy stub whose state the test drives directly. */
function controllableBusy(initial = false) {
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
      for (const cb of subscribers) cb(next);
    },
  };
}

function wire(over: Partial<Parameters<typeof wireDispatcherSources>[0]> = {}) {
  const pushed: BusEnvelope[] = [];
  let onAddressed: ((event: CharacterAddressed) => void) | null = null;
  let onRouted: ((event: UserTurnRouted) => void) | null = null;
  let onFocusEnded: (() => void) | null = null;
  const submitUser = vi.fn();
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
    getScreenConfig: () => SCREEN_CONFIG,
    pipelineBusy: { isBusy: () => false, subscribe: () => () => {} },
    pacer: fakePacer(),
    hold: { held: () => false, suspended: () => false, subscribe: () => () => {} },
    paceFactor: () => 1,
    onCharacterAddressed: (cb) => {
      onAddressed = cb;
      return () => {
        onAddressed = null;
      };
    },
    onUserTurnRouted: (cb) => {
      onRouted = cb;
      return () => {
        onRouted = null;
      };
    },
    submitUser,
    selfPresetId: "natsume",
    lastTogetherSettings: { get: () => ({ at: null }), record: () => {} },
    subscribeFocusEnded: (cb) => {
      onFocusEnded = cb;
      return () => {
        onFocusEnded = null;
      };
    },
    ...over,
  });
  active.push(result);
  return {
    result,
    pushed,
    submitUser,
    triggerAddressed: (event: CharacterAddressed) => onAddressed?.(event),
    triggerRouted: (event: UserTurnRouted) => onRouted?.(event),
    triggerFocusEnded: () => onFocusEnded?.(),
  };
}

/** Wait until every real source has subscribed to the fake Tauri channel. */
async function ready(): Promise<void> {
  await channel.waitFor("os_event", 8);
  await channel.waitFor("signals-inbox", 1);
}

describe("wireDispatcherSources", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 15, 9, 30));
    channel.reset();
  });
  afterEach(() => {
    stopAll();
    channel.reset();
    vi.useRealTimers();
  });

  it("creates and starts every source, reading presence and live settings", async () => {
    const { result, pushed, submitUser, triggerAddressed, triggerRouted } = wire({
      proactiveSettings: { get: () => ({ enabled: true, entries: [proactiveCue("check_in", 1)] }) },
      scheduleSettings: {
        get: () => ({ enabled: true, entries: [scheduledCue("morning", "09:00")] }),
      },
    });

    expect(Object.keys(result).sort()).toEqual([
      "addressedSource",
      "drainSignals",
      "lull",
      "milestoneSource",
      "proactiveSource",
      "routedUserSource",
      "scheduleSource",
      "screenSource",
      "signalsSource",
    ]);
    expect(result.drainSignals()).toEqual([]);
    await ready();

    // One minute on. An away tick (> present_max_idle_ms) still offers the schedule cue;
    // proactive and milestone stay silent because the presence threshold was read as 5000.
    vi.advanceTimersByTime(60_000);
    channel.emit("os_event", idleTick(PRESENT_MAX + 1000));
    expect(pushed.map((e) => e.event_name)).toEqual(["schedule.morning"]);

    // A present tick fires the due proactive cue and the day's first-activity milestone.
    channel.emit("os_event", idleTick(500));
    expect(pushed.map((e) => e.event_name).sort()).toEqual([
      "proactive.check_in",
      "schedule.morning",
      "time_milestone.first_activity",
    ]);

    // A batched inbox group reaches the signals source and leaves through drainSignals.
    const group = signalGroup("b1", "batched");
    emitInbox(group);
    expect(result.drainSignals()).toEqual([group]);

    // Bridge events for this preset reach the addressed source and the routed-user source.
    triggerAddressed({
      from: "hitomi",
      name: "Hitomi",
      to: "natsume",
      text: "morning",
      ts: 1000,
    });
    expect(pushed.at(-1)).toEqual({
      source: "addressed_source",
      event_name: "addressed.character",
      ts: 1000,
      payload: { from: "hitomi", name: "Hitomi", line: "morning" },
    });
    triggerRouted({ sendId: "s1", to: "natsume", text: "hello" });
    expect(submitUser).toHaveBeenCalledTimes(1);
    expect(submitUser.mock.calls[0]?.[0]).toBe("hello");
    expect(submitUser.mock.calls[0]?.[2]).toMatchObject({ sendId: "s1" });
  });

  it("gates the milestone source on the schedule setting, read live", async () => {
    const schedule: ScheduleSettings = { enabled: false, entries: [] };
    const { pushed } = wire({ scheduleSettings: { get: () => schedule } });
    await ready();

    channel.emit("os_event", idleTick(500));
    expect(pushed).toEqual([]);

    schedule.enabled = true;
    channel.emit("os_event", idleTick(500));
    expect(pushed).toEqual([
      {
        source: "os_event_watcher",
        event_name: "time_milestone.first_activity",
        ts: new Date(2026, 5, 15, 9, 30).getTime(),
        payload: {
          name: "first_activity",
          local_time: "09:30",
          last_together: null,
        },
      },
    ]);
  });

  it("hands the milestone source a drain that empties the signals buffers", async () => {
    const { result, pushed } = wire({
      scheduleSettings: { get: () => ({ enabled: true, entries: [] }) },
    });
    await ready();
    const group = signalGroup("b1", "batched", [{ skill: "yui-daily-briefing" }]);
    emitInbox(group);

    channel.emit("os_event", idleTick(500));

    expect(pushed).toEqual([
      {
        source: "os_event_watcher",
        event_name: "time_milestone.first_activity",
        ts: new Date(2026, 5, 15, 9, 30).getTime(),
        payload: {
          name: "first_activity",
          local_time: "09:30",
          last_together: null,
          signals: [group],
        },
      },
    ]);
    // The groups rode the milestone turn, so the signals source has nothing left to deliver.
    expect(result.signalsSource.drain()).toEqual([]);
  });

  it("hands the gestures a drain that leaves the signals buffered while DND is on", async () => {
    const dnd = createFlagSettings(true);
    const hold = {
      held: () => dnd.get().enabled,
      suspended: () => false,
      subscribe: (cb: () => void) => dnd.subscribe(cb),
    };
    const { result } = wire({ hold });
    await ready();
    const group = signalGroup("b1", "batched", [{ id: 1 }]);
    result.signalsSource.offer(group);

    // The gesture turn still fires; the held signals wait for the catch-up.
    expect(result.drainSignals()).toEqual([]);
    dnd.setEnabled(false);
    expect(result.drainSignals()).toEqual([group]);
    dnd.dispose();
  });

  it("gates the screen source on its own flag and re-anchors idle cues on a fire", async () => {
    const screenSettings = { enabled: false };
    const { pushed } = wire({
      proactiveSettings: {
        get: () => ({ enabled: true, entries: [proactiveCue("check_in", 30)] }),
      },
      screenSettings: { get: () => screenSettings },
    });
    await ready();
    const names = () => pushed.map((e) => e.event_name);

    // A switch while the screen source is off is consumed without firing.
    channel.emit("os_event", idleTick(500, "A"));
    vi.advanceTimersByTime(600_000);
    channel.emit("os_event", idleTick(500, "B"));
    vi.advanceTimersByTime(90_000);
    channel.emit("os_event", idleTick(500, "B"));
    expect(names()).toEqual([]);

    // Once its own flag is on, the next settled switch fires and re-anchors the proactive gap.
    screenSettings.enabled = true;
    vi.advanceTimersByTime(600_000);
    channel.emit("os_event", idleTick(500, "C"));
    vi.advanceTimersByTime(90_000);
    channel.emit("os_event", idleTick(500, "C"));
    expect(pushed).toHaveLength(1);
    expect(pushed[0]).toMatchObject({
      source: "screen_watcher",
      event_name: "proactive.screen_app_switched",
      payload: { transition: "app_switched", app: "C", from_app: "B" },
    });

    // The 30-minute idle cue was anchored at wire time (09:30) and would fire at 10:00;
    // the screen fire at 09:53 re-anchors it to 10:23.
    vi.advanceTimersByTime(7 * 60_000);
    channel.emit("os_event", idleTick(500, "C"));
    expect(names()).toEqual(["proactive.screen_app_switched"]);
    vi.advanceTimersByTime(23 * 60_000);
    channel.emit("os_event", idleTick(500, "C"));
    expect(names()).toEqual(["proactive.screen_app_switched", "proactive.check_in"]);
  });

  it("hands the screen transitions and due idle cues to noticing while it takes over", async () => {
    const notice = { takingOver: true, quiet: vi.fn() };
    const { pushed } = wire({
      proactiveSettings: {
        get: () => ({ enabled: true, entries: [proactiveCue("check_in", 30)] }),
      },
      screenSettings: { get: () => ({ enabled: true }) },
      noticing: {
        active: () => notice.takingOver,
        takesOver: () => notice.takingOver,
        cueAskable: () => notice.takingOver,
        quiet: notice.quiet,
      } as never,
    });
    await ready();

    // A settled app switch is off while noticing takes over.
    channel.emit("os_event", idleTick(500, "A"));
    vi.advanceTimersByTime(600_000);
    channel.emit("os_event", idleTick(500, "B"));
    vi.advanceTimersByTime(90_000);
    channel.emit("os_event", idleTick(500, "B"));
    expect(pushed.filter((e) => e.event_name.startsWith("proactive.screen"))).toEqual([]);

    // A due idle cue is handed to noticing instead of the bus.
    vi.advanceTimersByTime(30 * 60_000 - 690_000);
    channel.emit("os_event", idleTick(500, "B"));
    expect(notice.quiet).toHaveBeenCalledWith(
      expect.objectContaining({ id: "check_in", label: "check_in", context: "ctx" }),
    );
    expect(pushed.some((e) => e.event_name === "proactive.check_in")).toBe(false);
  });

  it("leaves due idle cues alone while the character's own idle-cue switch is off, even while noticing takes over", async () => {
    const notice = { takingOver: true, quiet: vi.fn() };
    const { pushed } = wire({
      proactiveSettings: {
        get: () => ({ enabled: false, entries: [proactiveCue("check_in", 30)] }),
      },
      noticing: {
        takesOver: () => notice.takingOver,
        cueAskable: () => true,
        quiet: notice.quiet,
      } as never,
    });
    await ready();

    vi.advanceTimersByTime(30 * 60_000);
    channel.emit("os_event", idleTick(500, "A"));
    expect(notice.quiet).not.toHaveBeenCalled();
    expect(pushed).toEqual([]);
  });

  it("leaves the screen transitions, due idle cues and batched groups alone while noticing is active but does not take over", async () => {
    const notice = { takingOver: false, quiet: vi.fn() };
    const { pushed } = wire({
      proactiveSettings: {
        get: () => ({ enabled: true, entries: [proactiveCue("check_in", 30)] }),
      },
      screenSettings: { get: () => ({ enabled: true }) },
      noticing: {
        active: () => true,
        takesOver: () => notice.takingOver,
        cueAskable: () => notice.takingOver,
        quiet: notice.quiet,
      } as never,
    });
    await ready();

    channel.emit("os_event", idleTick(500, "A"));
    vi.advanceTimersByTime(600_000);
    channel.emit("os_event", idleTick(500, "B"));
    vi.advanceTimersByTime(90_000);
    channel.emit("os_event", idleTick(500, "B"));
    expect(pushed.filter((e) => e.event_name === "proactive.screen_app_switched")).toHaveLength(1);

    // The screen fire re-anchored the idle-cue gap.
    vi.advanceTimersByTime(30 * 60_000);
    channel.emit("os_event", idleTick(500, "B"));
    expect(notice.quiet).not.toHaveBeenCalled();
    expect(pushed.some((e) => e.event_name === "proactive.check_in")).toBe(true);

    emitInbox(signalGroup("b1", "batched"));
    vi.advanceTimersByTime(300_000);
    expect(pushed.some((e) => e.event_name === "signals.batch")).toBe(true);
  });

  it("hands the screen source knob overrides layered on the bundled thresholds, read live", async () => {
    const knobs = createScreenKnobSettings();
    const { pushed } = wire({
      screenSettings: { get: () => ({ enabled: true }) },
      getScreenConfig: () => mergeScreen(SCREEN_CONFIG, knobs.get()),
    });
    await ready();

    // 09:31: a one-minute departure is below the bundled prev_dwell_ms, so the settled switch fires nothing.
    channel.emit("os_event", idleTick(500, "A"));
    vi.advanceTimersByTime(60_000);
    channel.emit("os_event", idleTick(500, "B"));
    vi.advanceTimersByTime(90_000);
    channel.emit("os_event", idleTick(500, "B"));
    expect(pushed).toEqual([]);

    // 09:42:30: B did outlast prev_dwell_ms; the bundled 90 s settle is not reached at 30 s.
    vi.advanceTimersByTime(600_000);
    channel.emit("os_event", idleTick(500, "C"));
    vi.advanceTimersByTime(30_000);
    channel.emit("os_event", idleTick(500, "C"));
    expect(pushed).toEqual([]);

    // A knob override lowers settle_ms to 30 s and the next tick reads it live.
    knobs.set({ settle_ms: 30_000 });
    channel.emit("os_event", idleTick(500, "C"));
    expect(pushed).toHaveLength(1);
    expect(pushed[0]).toMatchObject({
      event_name: "proactive.screen_app_switched",
      payload: { transition: "app_switched", app: "C", from_app: "B" },
    });
    knobs.dispose();
  });

  // The paced predicate holds buffered batched groups across a lull until the pacer releases.
  it.each([
    ["a free pacer lets a focus lull send at once", false],
    ["a holding pacer holds a focus lull until its end", true],
  ])("%s", async (_name, holding) => {
    const pacer = fakePacer(holding);
    const { result, pushed, triggerFocusEnded } = wire({ pacer });
    await ready();
    channel.emit("os_event", idleTick(500));
    const group = signalGroup("b1", "batched", [{ id: 1 }]);
    result.signalsSource.offer(group);

    triggerFocusEnded();
    if (holding) {
      expect(pushed).toEqual([]);
      pacer.setHolding(false);
    }
    expect(pushed.map((e) => [e.event_name, e.payload?.signals])).toEqual([
      ["signals.batch", [group]],
    ]);
  });

  it("OS idle ticks reach the lull and a waiting group goes out; a typing tick closes the lull before the source sees it", async () => {
    const { result, pushed } = wire({
      presenceSettings: { get: () => ({ value: 180_000 }) },
    });
    await ready();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(0);
    channel.emit("os_event", idleTick(0));
    const group = signalGroup("b1", "batched", [{ id: 1 }]);
    result.signalsSource.offer(group);
    await vi.advanceTimersByTimeAsync(30_000);
    channel.emit("os_event", idleTick(30_000));
    await vi.advanceTimersByTimeAsync(30_000);
    channel.emit("os_event", idleTick(60_000));
    expect(result.lull.isInLull()).toBe(true);
    expect(pushed.map((e) => [e.event_name, e.payload?.signals])).toEqual([
      ["signals.batch", [group]],
    ]);

    const givenBack = signalGroup("b2", "batched", [{ id: 2 }]);
    result.signalsSource.restore({
      source: "timer_scheduler",
      event_name: "signals.batch",
      ts: Date.now(),
      payload: { signals: [givenBack] },
    });
    await vi.advanceTimersByTimeAsync(5_000);
    channel.emit("os_event", idleTick(500));
    expect(result.lull.isInLull()).toBe(false);
    expect(pushed).toHaveLength(1);
  });

  // The paced predicate reads the pacer as busy; the raw one the urgent instance takes does not.
  it("hands the signals source the raw busy predicate for its urgent instance beside the paced one", async () => {
    const pacer = fakePacer(false);
    const pipelineBusy = controllableBusy(false);
    const { pushed } = wire({ pacer, pipelineBusy });
    await ready();
    channel.emit("os_event", idleTick(500));
    const urgentIds = () =>
      pushed.map((e) => (e.payload?.signals as SignalGroup[]).map((g) => g.envelope.event_id));
    const names = () => pushed.map((e) => e.event_name);

    // A proactive-gap hold alone does not hold urgent signals.
    pacer.setHolding(true);
    emitInbox(signalGroup("u1", "urgent"));
    expect(names()).toEqual(["signals.urgent"]);
    expect(urgentIds()).toEqual([["u1"]]);
    expect(pushed[0]?.source).toBe("urgent_signal_source");

    // Pipeline busy does hold the next urgent group, and a pacer release is not its catch-up edge.
    pipelineBusy.set(true);
    emitInbox(signalGroup("u2", "urgent"));
    expect(names()).toEqual(["signals.urgent"]);
    pacer.setHolding(false);
    expect(names()).toEqual(["signals.urgent"]);

    pipelineBusy.set(false);
    expect(names()).toEqual(["signals.urgent", "signals.urgent_catchup"]);
    expect(urgentIds()).toEqual([["u1"], ["u2"]]);
  });

  it("hands a due idle cue to noticing with the cue while the character's own cue switch is on", async () => {
    const quiet = vi.fn();
    const { pushed } = wire({
      proactiveSettings: {
        get: () => ({ enabled: true, entries: [proactiveCue("check_in", 30)] }),
      },
      noticing: { takesOver: () => true, cueAskable: () => true, quiet } as never,
    });
    await ready();

    vi.advanceTimersByTime(30 * 60_000);
    channel.emit("os_event", idleTick(500, "A"));

    expect(quiet).toHaveBeenCalledWith(
      expect.objectContaining({ id: "check_in", label: "check_in", context: "ctx" }),
    );
    expect(pushed.some((e) => e.event_name === "proactive.check_in")).toBe(false);
  });

  it("leaves a due idle cue alone when the character's own cue switch is off, even while noticing takes over", async () => {
    const quiet = vi.fn();
    const { pushed } = wire({
      proactiveSettings: {
        get: () => ({ enabled: false, entries: [proactiveCue("check_in", 30)] }),
      },
      noticing: { takesOver: () => true, cueAskable: () => true, quiet } as never,
    });
    await ready();

    vi.advanceTimersByTime(30 * 60_000);
    channel.emit("os_event", idleTick(500, "A"));

    expect(quiet).not.toHaveBeenCalled();
    expect(pushed).toEqual([]);
  });
});
