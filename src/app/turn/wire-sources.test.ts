import { beforeEach, describe, expect, it, vi } from "vitest";

// Capture the deps each source factory is created with, and record start() calls.
// vi.hoisted so the shared state exists before the hoisted vi.mock factories run.
const { created, started, drainQueue, makeSource } = vi.hoisted(() => {
  const created: Record<string, unknown> = {};
  const started: string[] = [];
  // Groups a test posts to the signals source before a drain — emptied by drain(), as the real one does.
  const drainQueue: unknown[] = [];
  const makeSource = (name: string) => (deps: unknown) => {
    created[name] = deps;
    return {
      start: async () => {
        started.push(name);
      },
      stop: () => {},
      noteInteraction: () => {},
      drain: () => drainQueue.splice(0),
    };
  };
  return { created, started, drainQueue, makeSource };
});

vi.mock("../../features/proactive/dispatcher/proactive-source", () => ({
  createProactiveSource: vi.fn(makeSource("proactive")),
}));

vi.mock("../../features/proactive/dispatcher/schedule-source", () => ({
  createScheduleSource: vi.fn(makeSource("schedule")),
}));

vi.mock("../../features/signals/dispatcher/signals-source", () => ({
  createSignalsSource: vi.fn(makeSource("signals")),
}));

vi.mock("../../features/proactive/dispatcher/screen-source", () => ({
  createScreenSource: vi.fn(makeSource("screen")),
}));

vi.mock("../../features/proactive/dispatcher/milestone-source", () => ({
  createMilestoneSource: vi.fn(makeSource("milestone")),
}));

vi.mock("../../features/addressed/dispatcher/addressed-source", () => ({
  createAddressedSource: vi.fn(makeSource("addressed")),
}));

vi.mock("../../features/unified/dispatcher/routed-user-source", () => ({
  createRoutedUserSource: vi.fn(makeSource("routed")),
}));

import { createScreenKnobSettings, mergeScreen } from "../../settings/capture/screen-settings";
import { createFlagSettings } from "../../settings/persisted-store";
import { wireDispatcherSources } from "./wire-sources";

describe("wireDispatcherSources", () => {
  beforeEach(() => {
    for (const k of Object.keys(created)) delete created[k];
    started.length = 0;
    drainQueue.length = 0;
  });

  const screenConfig = {
    prev_dwell_ms: 600000,
    settle_ms: 90000,
    long_session_ms: 2700000,
  };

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

  it("creates and starts all six utterance sources", () => {
    const bus = {} as never;
    const pipelineBusy = { isBusy: () => false, subscribe: vi.fn(() => vi.fn()) };
    const result = wireDispatcherSources({
      bus,
      candidates: { held: vi.fn(), end: vi.fn() },
      presenceSettings: { get: () => ({ value: 5000 }) },
      proactiveSettings: { get: () => ({ enabled: true, entries: [] }) },
      scheduleSettings: { get: () => ({ enabled: false, entries: [] }) },
      agentNotifySettings: { get: () => ({ enabled: true, port: 8770 }) },
      screenSettings: { get: () => ({ enabled: false }) },
      getScreenConfig: () => screenConfig,
      pipelineBusy,
      pacer: fakePacer(),
      hold: { held: () => false, subscribe: () => () => {} },
      paceFactor: () => 1,
      onCharacterAddressed: () => () => {},
      onUserTurnRouted: () => () => {},
      submitUser: vi.fn(),
      selfPresetId: "natsume",
      lastTogetherSettings: { get: () => ({ at: null }), record: () => {} },
    });

    expect(Object.keys(result).sort()).toEqual([
      "addressedSource",
      "drainSignals",
      "milestoneSource",
      "proactiveSource",
      "routedUserSource",
      "scheduleSource",
      "screenSource",
      "signalsSource",
    ]);
    // Each source is started (fire-and-forget) so candidate events flow once wired.
    expect(started.sort()).toEqual([
      "addressed",
      "milestone",
      "proactive",
      "routed",
      "schedule",
      "screen",
      "signals",
    ]);
    // The dispatcher threshold is read from the presence store at creation time.
    expect((created.proactive as { present_max_idle_ms: number }).present_max_idle_ms).toBe(5000);
    // isEnabled reads live from the per-feature store.
    expect((created.schedule as { isEnabled: () => boolean }).isEnabled()).toBe(false);
    expect((created.signals as { isEnabled: () => boolean }).isEnabled()).toBe(true);
    // pipelineBusy reaches the signals source (not proactive/schedule).
    const signalsDeps = created.signals as {
      subscribeUrgentPipelineBusy: (cb: (busy: boolean) => void) => void;
    };
    signalsDeps.subscribeUrgentPipelineBusy(vi.fn());
    expect(pipelineBusy.subscribe).toHaveBeenCalled();
    expect((created.proactive as { isPipelineBusy?: unknown }).isPipelineBusy).toBeUndefined();
    expect(result.signalsSource.drain()).toEqual([]);
  });

  it("gates the milestone source on the schedule setting, read live", () => {
    const schedule = { enabled: false, entries: [] };
    wireDispatcherSources({
      bus: {} as never,
      candidates: { held: vi.fn(), end: vi.fn() },
      presenceSettings: { get: () => ({ value: 5000 }) },
      proactiveSettings: { get: () => ({ enabled: true, entries: [] }) },
      scheduleSettings: { get: () => schedule },
      agentNotifySettings: { get: () => ({ enabled: true, port: 8770 }) },
      screenSettings: { get: () => ({ enabled: false }) },
      getScreenConfig: () => screenConfig,
      pipelineBusy: { isBusy: () => false, subscribe: vi.fn(() => vi.fn()) },
      pacer: fakePacer(),
      hold: { held: () => false, subscribe: () => () => {} },
      paceFactor: () => 1,
      onCharacterAddressed: () => () => {},
      onUserTurnRouted: () => () => {},
      submitUser: vi.fn(),
      selfPresetId: "natsume",
      lastTogetherSettings: { get: () => ({ at: null }), record: () => {} },
    });

    const milestone = created.milestone as {
      present_max_idle_ms: number;
      isEnabled: () => boolean;
    };
    expect(milestone.present_max_idle_ms).toBe(5000);
    expect(milestone.isEnabled()).toBe(false);
    schedule.enabled = true;
    expect(milestone.isEnabled()).toBe(true);
  });

  it("hands the milestone source a drain that empties the signals buffers", () => {
    const result = wireDispatcherSources({
      bus: {} as never,
      candidates: { held: vi.fn(), end: vi.fn() },
      presenceSettings: { get: () => ({ value: 5000 }) },
      proactiveSettings: { get: () => ({ enabled: true, entries: [] }) },
      scheduleSettings: { get: () => ({ enabled: true, entries: [] }) },
      agentNotifySettings: { get: () => ({ enabled: true, port: 8770 }) },
      screenSettings: { get: () => ({ enabled: false }) },
      getScreenConfig: () => screenConfig,
      pipelineBusy: { isBusy: () => false, subscribe: vi.fn(() => vi.fn()) },
      pacer: fakePacer(),
      hold: { held: () => false, subscribe: () => () => {} },
      paceFactor: () => 1,
      onCharacterAddressed: () => () => {},
      onUserTurnRouted: () => () => {},
      submitUser: vi.fn(),
      selfPresetId: "natsume",
      lastTogetherSettings: { get: () => ({ at: null }), record: () => {} },
    });

    const group = { items: [{ skill: "yui-daily-briefing" }] };
    drainQueue.push(group);
    const milestone = created.milestone as { drainSignals: () => unknown[] };

    expect(milestone.drainSignals()).toEqual([group]);
    // The groups rode the milestone turn, so the signals source has nothing left to deliver.
    expect(result.signalsSource.drain()).toEqual([]);
  });

  it("hands the gestures a drain that leaves the signals buffered while DND is on", () => {
    const dnd = createFlagSettings(true);
    const hold = {
      held: () => dnd.get().enabled,
      subscribe: (cb: () => void) => dnd.subscribe(cb),
    };
    const result = wireDispatcherSources({
      bus: {} as never,
      candidates: { held: vi.fn(), end: vi.fn() },
      presenceSettings: { get: () => ({ value: 5000 }) },
      proactiveSettings: { get: () => ({ enabled: true, entries: [] }) },
      scheduleSettings: { get: () => ({ enabled: true, entries: [] }) },
      agentNotifySettings: { get: () => ({ enabled: true, port: 8770 }) },
      screenSettings: { get: () => ({ enabled: false }) },
      getScreenConfig: () => screenConfig,
      pipelineBusy: { isBusy: () => false, subscribe: vi.fn(() => vi.fn()) },
      pacer: fakePacer(),
      hold,
      paceFactor: () => 1,
      onCharacterAddressed: () => () => {},
      onUserTurnRouted: () => () => {},
      submitUser: vi.fn(),
      selfPresetId: "natsume",
      lastTogetherSettings: { get: () => ({ at: null }), record: () => {} },
    });
    const group = { items: [{ id: 1 }] };
    drainQueue.push(group);

    // The gesture turn still fires; the held signals wait for the catch-up.
    expect(result.drainSignals()).toEqual([]);
    dnd.setEnabled(false);
    expect(result.drainSignals()).toEqual([group]);
  });

  it("gates the screen source on its own flag and re-anchors idle cues on a fire", () => {
    const result = wireDispatcherSources({
      bus: {} as never,
      candidates: { held: vi.fn(), end: vi.fn() },
      presenceSettings: { get: () => ({ value: 5000 }) },
      proactiveSettings: { get: () => ({ enabled: true, entries: [] }) },
      scheduleSettings: { get: () => ({ enabled: false, entries: [] }) },
      agentNotifySettings: { get: () => ({ enabled: true, port: 8770 }) },
      screenSettings: { get: () => ({ enabled: true }) },
      getScreenConfig: () => screenConfig,
      pipelineBusy: { isBusy: () => false, subscribe: vi.fn(() => vi.fn()) },
      pacer: fakePacer(),
      hold: { held: () => false, subscribe: () => () => {} },
      paceFactor: () => 1,
      onCharacterAddressed: () => () => {},
      onUserTurnRouted: () => () => {},
      submitUser: vi.fn(),
      selfPresetId: "natsume",
      lastTogetherSettings: { get: () => ({ at: null }), record: () => {} },
    });

    const screen = created.screen as {
      present_max_idle_ms: number;
      isEnabled: () => boolean;
      getConfig: () => typeof screenConfig;
      noteInteraction: () => void;
    };
    expect(screen.present_max_idle_ms).toBe(5000);
    expect(screen.isEnabled()).toBe(true);
    expect(screen.getConfig()).toEqual(screenConfig);
    // A screen fire re-anchors the idle gap so proactive cues do not pile on.
    expect(screen.noteInteraction).toBe(result.proactiveSource.noteInteraction);
    // Any handle is the behaviour here: the exact source is the mock factory's own
    // return, unreachable from the test; its wiring is pinned via created.screen above.
    expect(result.screenSource).toBeDefined();
  });

  it("hands the screen source knob overrides layered on the bundled thresholds, read live", () => {
    const knobs = createScreenKnobSettings();
    wireDispatcherSources({
      bus: {} as never,
      candidates: { held: vi.fn(), end: vi.fn() },
      presenceSettings: { get: () => ({ value: 5000 }) },
      proactiveSettings: { get: () => ({ enabled: true, entries: [] }) },
      scheduleSettings: { get: () => ({ enabled: false, entries: [] }) },
      agentNotifySettings: { get: () => ({ enabled: true, port: 8770 }) },
      screenSettings: { get: () => ({ enabled: true }) },
      getScreenConfig: () => mergeScreen(screenConfig, knobs.get()),
      pipelineBusy: { isBusy: () => false, subscribe: vi.fn(() => vi.fn()) },
      pacer: fakePacer(),
      hold: { held: () => false, subscribe: () => () => {} },
      paceFactor: () => 1,
      onCharacterAddressed: () => () => {},
      onUserTurnRouted: () => () => {},
      submitUser: vi.fn(),
      selfPresetId: "natsume",
      lastTogetherSettings: { get: () => ({ at: null }), record: () => {} },
    });

    const screen = created.screen as { getConfig: () => typeof screenConfig };
    expect(screen.getConfig()).toEqual(screenConfig);

    knobs.set({ settle_ms: 30_000 });
    expect(screen.getConfig().settle_ms).toBe(30_000);
    expect(screen.getConfig().prev_dwell_ms).toBe(screenConfig.prev_dwell_ms);
  });

  function wireWithPacer(pacer: ReturnType<typeof fakePacer>) {
    return wireDispatcherSources({
      bus: {} as never,
      candidates: { held: vi.fn(), end: vi.fn() },
      presenceSettings: { get: () => ({ value: 5000 }) },
      proactiveSettings: { get: () => ({ enabled: true, entries: [] }) },
      scheduleSettings: { get: () => ({ enabled: false, entries: [] }) },
      agentNotifySettings: { get: () => ({ enabled: true, port: 8770 }) },
      screenSettings: { get: () => ({ enabled: true }) },
      getScreenConfig: () => screenConfig,
      pipelineBusy: { isBusy: () => false, subscribe: vi.fn(() => vi.fn()) },
      pacer,
      hold: { held: () => false, subscribe: () => () => {} },
      paceFactor: () => 1,
      onCharacterAddressed: () => () => {},
      onUserTurnRouted: () => () => {},
      submitUser: vi.fn(),
      selfPresetId: "natsume",
      lastTogetherSettings: { get: () => ({ at: null }), record: () => {} },
    });
  }

  // The batch timer holds its items instead of skipping them, so the pacer reaches it as busy.
  it("composes the pacer into the busy predicate the signals source receives", () => {
    const pacer = fakePacer(false);
    wireWithPacer(pacer);

    const source = created.signals as { isPipelineBusy: () => boolean };

    expect(source.isPipelineBusy()).toBe(false);
    pacer.setHolding(true);
    expect(source.isPipelineBusy()).toBe(true);
    pacer.setHolding(false);
    expect(source.isPipelineBusy()).toBe(false);
  });

  it("hands the signals source the raw busy predicate for its urgent instance beside the paced one", () => {
    const pacer = fakePacer(false);
    wireWithPacer(pacer);

    const source = created.signals as {
      isPipelineBusy: () => boolean;
      isUrgentPipelineBusy: () => boolean;
      subscribeUrgentPipelineBusy: (cb: (busy: boolean) => void) => () => void;
    };
    const edges: boolean[] = [];
    source.subscribeUrgentPipelineBusy((busy) => edges.push(busy));

    pacer.setHolding(true);
    // The paced predicate reads the hold as busy; the raw one the urgent instance takes does not.
    expect(source.isPipelineBusy()).toBe(true);
    expect(source.isUrgentPipelineBusy()).toBe(false);
    expect(edges).toEqual([]);
  });
});
