/** The real sources wired the way bootstrap does: do-not-disturb and the proactive gap hold the signals inboxes, and the schedule pushes past both for the dispatcher to hold. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SignalGroup } from "../../contract";
import type { BackendCaller } from "../../dispatcher/backend/backend-caller";
import { SPEECH_IDLE_TIMEOUT_MS } from "../../dispatcher/backend/idle-watchdog";
import type { TurnOutcome } from "../../dispatcher/backend/turn-outcome";
import type { BusEnvelope } from "../../dispatcher/core/event-bus";
import { createEventBus } from "../../dispatcher/core/event-bus";
import { createGuardrails } from "../../dispatcher/core/guardrails";
import { createDispatcher } from "../../dispatcher/dispatcher";
import {
  CONFIG,
  createDefaultAddressedChain,
  createTestBackendCaller,
  deltaEvent,
  makeDeferredBackendCaller,
  makeLogger,
  makeTurnOutput,
  permissiveGuardrailsConfig,
  userEnv,
} from "../../dispatcher/test-helpers";
import { createRenderTurn } from "../../dispatcher/turn/render-turn";
import { createTurnLog, type Turn, type TurnLog } from "../../dispatcher/turn/turn";
import { createWebSocketTurns } from "../../dispatcher/turn/websocket-turn";
import { createWindowActiveHours, wireFocusEnded } from "../../features/active-hours";
import type { OsEventListen, OsEventPayload } from "../../io/window/tauri-listen";
import { createActiveHoursSettings } from "../../settings/active-hours/active-hours-settings";
import { createBasePaceSettings } from "../../settings/active-hours/base-pace-settings";
import { createAgentSettings } from "../../settings/backend/agent-settings";
import type { ScheduleSettings } from "../../settings/cues/schedule-settings";
import { createFlagSettings, type PersistedStorage } from "../../settings/persisted-store";
import { createRestSettings } from "../../settings/rest/rest-settings";
import { createProactiveGapStore } from "../../settings/settings-stores";
import { wireDispatcherSources } from "./wire-sources";

// The fake Tauri channel every real source subscribes to.
const channel = vi.hoisted(() => {
  const handlers = new Map<string, Set<(e: { payload: OsEventPayload }) => void>>();
  return {
    listen: (async (event: string, handler: (e: { payload: OsEventPayload }) => void) => {
      let set = handlers.get(event);
      if (!set) {
        set = new Set();
        handlers.set(event, set);
      }
      set.add(handler);
      return () => {
        set.delete(handler);
      };
    }) as OsEventListen,
    emit: (event: string, payload: unknown) => {
      for (const h of handlers.get(event) ?? []) h({ payload: payload as OsEventPayload });
    },
    reset: () => handlers.clear(),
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
const idleTick = (os_idle_ms: number): OsEventPayload => ({
  event_name: "os_idle_tick",
  ts: 0,
  data: { os_idle_ms },
});

beforeEach(() => {
  vi.useFakeTimers();
  channel.reset();
});
afterEach(() => {
  channel.reset();
  vi.useRealTimers();
});

function wireWithDnd(
  dnd: ReturnType<typeof createFlagSettings>,
  scheduleSettings: ScheduleSettings = { enabled: false, entries: [] },
  pacer: { isHolding: () => boolean; subscribe: () => () => void } = {
    isHolding: () => false,
    subscribe: () => () => {},
  },
) {
  const pushed: BusEnvelope[] = [];
  const sources = wireDispatcherSources({
    bus: {
      push: (env: BusEnvelope) => {
        pushed.push(env);
        return true;
      },
    } as never,
    candidates: { held: vi.fn(), end: vi.fn() },
    presenceSettings: { get: () => ({ value: PRESENT_MAX }) },
    proactiveSettings: { get: () => ({ enabled: false, entries: [] }) },
    scheduleSettings: { get: () => scheduleSettings },
    agentNotifySettings: { get: () => ({ enabled: true, port: 8770 }) },
    screenSettings: { get: () => ({ enabled: false }) },
    getScreenConfig: () => ({
      prev_dwell_ms: 600000,
      settle_ms: 90000,
      long_session_ms: 2700000,
    }),
    pipelineBusy: { isBusy: () => false, subscribe: () => () => {} },
    pacer,
    hold: {
      held: () => dnd.get().enabled,
      suspended: () => false,
      subscribe: (cb: () => void) => dnd.subscribe(cb),
    },
    paceFactor: () => 1,
    onCharacterAddressed: () => () => {},
    onUserTurnRouted: () => () => {},
    submitUser: vi.fn(),
    selfPresetId: "natsume",
    lastTogetherSettings: { get: () => ({ at: null }), record: () => {} },
  });
  const stop = (): void => {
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
  return { pushed, stop, sources };
}

it.each([
  ["do-not-disturb", true, false],
  ["the proactive gap", false, true],
])("pushes a due schedule cue once while %s holds, for the dispatcher to hold", async (_hold, dndOn, holding) => {
  vi.setSystemTime(new Date(2026, 5, 15, 9, 30));
  const schedule: ScheduleSettings = {
    enabled: true,
    entries: [{ id: "morning", label: "Morning", context: "ctx", time: "09:00", enabled: true }],
  };
  const { pushed, stop } = wireWithDnd(createFlagSettings(dndOn), schedule, {
    isHolding: () => holding,
    subscribe: () => () => {},
  });
  // Let the fire-and-forget source starts subscribe to the fake channel.
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(0);
  const scheduled = () => pushed.filter((e) => e.event_name.startsWith("schedule."));

  channel.emit("os_event", idleTick(500));
  channel.emit("os_event", idleTick(500));
  expect(scheduled().map((e) => e.event_name)).toEqual(["schedule.morning"]);
  stop();
});

it("buffers an urgent and a batched group while DND is on; turning it off fires the urgent catch-up once and leaves the batched group to the drain", async () => {
  const dnd = createFlagSettings(true);
  const { pushed, stop, sources } = wireWithDnd(dnd);
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(0);
  const envelope = (event_id: string, delivery: "batched" | "urgent") => ({
    source: "n8n",
    event_type: "workflow_done",
    delivery,
    event_id,
    occurred_at: 1_787_449_000_000,
  });

  channel.emit("os_event", idleTick(500));
  channel.emit("signals-inbox", {
    signals: [{ id: 1 }],
    ts: 1000,
    envelope: envelope("u1", "urgent"),
  });
  channel.emit("signals-inbox", {
    signals: [{ id: 2 }],
    ts: 2000,
    envelope: envelope("b2", "batched"),
  });
  expect(pushed).toEqual([]);

  expect(sources.drainSignals()).toEqual([]);

  dnd.setEnabled(false);
  expect(pushed.map((e) => [e.source, e.event_name])).toEqual([
    ["urgent_signal_source", "signals.urgent_catchup"],
  ]);
  expect(sources.drainSignals()).toEqual([
    { envelope: envelope("b2", "batched"), items: [{ id: 2 }] },
  ]);

  // A second DND cycle with an empty buffer fires nothing further.
  dnd.setEnabled(true);
  dnd.setEnabled(false);
  expect(pushed).toHaveLength(1);
  stop();
});

function makeActiveHours() {
  const mem = <T>(): PersistedStorage<T> => {
    let saved: T | null = null;
    return { load: () => saved, save: (s) => (saved = s) };
  };
  const activeHoursSettings = createActiveHoursSettings({ storage: mem() });
  const restSettings = createRestSettings({ storage: mem() });
  const activeHours = createWindowActiveHours({
    activeHoursSettings,
    basePaceSettings: createBasePaceSettings({ storage: mem() }),
    agentSettings: createAgentSettings({ storage: mem() }),
    proactiveGapSettings: createProactiveGapStore(mem()),
    restSettings,
  });
  return { activeHours, activeHoursSettings, restSettings };
}

/** One pet window's dispatcher and sources over the shared active hours, answering each turn with `reply`. */
function makeWindow(
  activeHours: ReturnType<typeof makeActiveHours>["activeHours"],
  opts: {
    bound?: boolean;
    reply?: (turn: Turn, signal: AbortSignal | undefined) => Promise<TurnOutcome>;
    /** The real backend caller over a fake transport, in place of `reply`. */
    caller?: (turnLog: TurnLog) => BackendCaller;
    isPresent?: () => boolean;
    isDeferring?: () => boolean;
    maxPerHour?: number;
  } = {},
) {
  const mainWindow = !opts.bound;
  const stepAside = createFlagSettings(false);
  const hold = {
    held: () => stepAside.get().enabled || activeHours.dnd.get().enabled,
    suspended: () => stepAside.get().enabled,
    subscribe: (cb: () => void) => {
      const stops = [stepAside.subscribe(cb), activeHours.dnd.subscribe(cb)];
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
  const guardrails = permissiveGuardrailsConfig();
  if (opts.maxPerHour !== undefined) {
    guardrails.rate_limit.tier2_max = opts.maxPerHour;
    guardrails.rate_limit.urgent_max = opts.maxPerHour;
  }
  const turnLog = createTurnLog();
  const caller = opts.caller?.(turnLog);
  const bus = createEventBus();
  const calls: Array<{ trigger: BusEnvelope }> = [];
  const backendCaller = makeDeferredBackendCaller([]);
  vi.mocked(backendCaller.call).mockImplementation(async (turn, signal, onErrorDetail) => {
    calls.push({ trigger: turn.trigger });
    if (caller) return caller.call(turn, signal, onErrorDetail);
    return opts.reply?.(turn, signal) ?? "ok";
  });
  let signalsRef: {
    drain(): never[];
    drainUrgent(): never[];
    restore(env: BusEnvelope): void;
  } | null = null;
  const dispatcher = createDispatcher({
    bus,
    renderer: {
      applyDirective: vi.fn(),
      setPerchTarget: vi.fn(),
      setPeekTarget: vi.fn(),
      playMotion: vi.fn(() => null),
    } as never,
    backendCaller,
    guardrails: createGuardrails(guardrails, { now: () => Date.now() }),
    turnLog,
    hasOutstandingSpeech: () => false,
    addressedChain: createDefaultAddressedChain(),
    logger: makeLogger(),
    peekConfig: () => ({
      side_out_frac: 0.28,
      side_in_frac: 0.23,
      inset_frac: 0.12,
      mirror_side: "right",
    }),
    isDndOn: hold.held,
    isSuspended: hold.suspended,
    isDeferringProactive: opts.isDeferring,
    isFocusOn: activeHours.isFocusOn,
    isPresent: opts.isPresent ?? (() => true),
    drainSignals: () => signalsRef?.drain() ?? [],
    drainUrgentSignals: () => signalsRef?.drainUrgent() ?? [],
    restoreSignals: (env: BusEnvelope) => signalsRef?.restore(env),
    onTurnDropped: (env: BusEnvelope) => signalsRef?.restore(env),
  } as never);
  dispatcher.start();
  const stopFocus = wireFocusEnded({ bound: !mainWindow, activeHours, bus });
  const sources = wireDispatcherSources({
    bus,
    candidates: { held: vi.fn(), end: vi.fn() },
    presenceSettings: { get: () => ({ value: PRESENT_MAX }) },
    proactiveSettings: { get: () => ({ enabled: false, entries: [] }) },
    scheduleSettings: { get: () => ({ enabled: false, entries: [] }) },
    agentNotifySettings: { get: () => ({ enabled: true, port: 8770 }) },
    screenSettings: { get: () => ({ enabled: false }) },
    getScreenConfig: () => ({
      prev_dwell_ms: 600000,
      settle_ms: 90000,
      long_session_ms: 2700000,
    }),
    pipelineBusy: {
      isBusy: dispatcher.isPipelineBusy,
      subscribe: dispatcher.subscribePipelineBusy,
    },
    pacer: { isHolding: () => false, subscribe: () => () => {} },
    hold,
    paceFactor: () => 1,
    onCharacterAddressed: () => () => {},
    onUserTurnRouted: () => () => {},
    submitUser: vi.fn(),
    selfPresetId: mainWindow ? "natsume" : "bound_char",
    lastTogetherSettings: { get: () => ({ at: null }), record: () => {} },
    subscribeFocusEnded: activeHours.subscribeFocusEnded,
  });
  signalsRef = sources.signalsSource as never;
  return {
    bus,
    calls,
    dispatcher,
    stepAside,
    turnLog,
    /** Each turn sent, by its event and the ids of the groups it carries. */
    sent: () =>
      calls.map(({ trigger }) => [
        trigger.event_name,
        ((trigger.payload?.signals ?? []) as SignalGroup[]).map((g) => g.envelope.event_id),
      ]),
    stop: () => {
      stopFocus();
      dispatcher.stop();
      sources.signalsSource.stop();
      sources.proactiveSource.stop();
      sources.scheduleSource.stop();
      sources.milestoneSource.stop();
      sources.screenSource.stop();
      sources.addressedSource.stop();
      sources.routedUserSource.stop();
    },
  };
}

it("a user turn in a Focus leaves the urgent and batched signals for one focus.ended turn in main, while a bound window keeps preset-local catch-up", async () => {
  const { activeHours, restSettings } = makeActiveHours();
  const mainWin = makeWindow(activeHours);
  const boundWin = makeWindow(activeHours, { bound: true });
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(0);

  vi.setSystemTime(new Date(2026, 5, 15, 10, 0, 0));
  restSettings.start("focus_25", { now: Date.now() - 24 * 60_000 });
  channel.emit("os_event", idleTick(500));
  const env = (event_id: string, delivery: "urgent" | "batched") => ({
    source: "n8n",
    event_type: "workflow_done",
    delivery,
    event_id,
    occurred_at: 1_787_449_000_000,
  });
  channel.emit("signals-inbox", { signals: [{ id: 1 }], ts: 1000, envelope: env("u1", "urgent") });
  channel.emit("signals-inbox", { signals: [{ id: 2 }], ts: 2000, envelope: env("b2", "batched") });

  mainWin.bus.push({ ...userEnv("hi"), ts: Date.now() });
  await vi.advanceTimersByTimeAsync(30);
  expect(mainWin.calls.map((c) => c.trigger.payload)).toEqual([{ text: "hi" }]);

  vi.advanceTimersByTime(60_000);
  await vi.advanceTimersByTimeAsync(30);

  expect(mainWin.calls.map((c) => c.trigger.event_name)).toEqual([
    "user.text_submitted",
    "focus.ended",
  ]);
  expect(
    (mainWin.calls[1]!.trigger.payload?.signals as Array<{ envelope: { event_id: string } }>).map(
      (g) => g.envelope.event_id,
    ),
  ).toEqual(["u1", "b2"]);
  expect(boundWin.calls.map((c) => c.trigger.event_name).sort()).toEqual([
    "signals.batch",
    "signals.urgent_catchup",
  ]);

  mainWin.stop();
  boundWin.stop();
  activeHours.dispose();
});

describe("a requested reminder on /signals", () => {
  const NOW = new Date(2026, 5, 15, 10, 0).getTime();
  const send = (event_id: string, fields: Record<string, unknown>) =>
    channel.emit("signals-inbox", {
      signals: [{ id: event_id }],
      ts: NOW,
      envelope: {
        source: "agent",
        event_type: "note",
        delivery: "batched",
        event_id,
        occurred_at: NOW,
        ...fields,
      },
    });
  const remind = (event_id: string) => send(event_id, { interruption_level: "time-sensitive" });
  const settle = () => vi.advanceTimersByTimeAsync(50);
  const stops: Array<() => void> = [];

  async function open(opts: Parameters<typeof makeWindow>[1] = {}) {
    vi.setSystemTime(NOW);
    const hours = makeActiveHours();
    const win = makeWindow(hours.activeHours, opts);
    stops.push(win.stop, hours.activeHours.dispose);
    await settle();
    channel.emit("os_event", idleTick(opts.isPresent?.() === false ? PRESENT_MAX + 1 : 500));
    return { ...hours, ...win };
  }

  afterEach(() => {
    for (const stop of stops.splice(0)) stop();
  });

  it.each<
    [string, (w: Awaited<ReturnType<typeof open>>) => void, Parameters<typeof makeWindow>[1]]
  >([
    ["in a Focus", (w) => w.restSettings.start("focus_25"), {}],
    ["in a Rest", (w) => w.restSettings.start("hour"), {}],
    [
      "in an Active hours off span",
      (w) => w.activeHoursSettings.setSpans([{ start: "00:00", end: "00:00", pace: "off" }]),
      {},
    ],
    ["while the user is idle", () => {}, { isPresent: () => false }],
    ["over the hourly cap", () => {}, { maxPerHour: 0 }],
  ])("goes out once and alone %s, while the other groups wait", async (_when, begin, opts) => {
    const w = await open(opts);
    begin(w);
    send("urgent", { delivery: "urgent" });
    send("batched", {});
    await settle();

    remind("r1");
    await settle();
    channel.emit("os_event", idleTick(PRESENT_MAX + 1));
    await settle();

    expect(w.sent()).toEqual([["signals.time_sensitive", ["r1"]]]);
  });

  it("waits while she is stepped aside, and all that wait go out as one turn when she is back, before the urgent groups", async () => {
    const w = await open();
    w.stepAside.setEnabled(true);
    send("urgent", { delivery: "urgent" });
    remind("r1");
    remind("r2");
    channel.emit("os_event", idleTick(500));
    await settle();
    expect(w.sent()).toEqual([]);

    w.stepAside.setEnabled(false);
    await settle();
    expect(w.sent()).toEqual([
      ["signals.time_sensitive", ["r1", "r2"]],
      ["signals.urgent_catchup", ["urgent"]],
    ]);
  });

  it("waits for the running turn to end", async () => {
    let end!: (outcome: TurnOutcome) => void;
    const w = await open({
      reply: (turn) =>
        turn.trigger.event_name === "user.text_submitted"
          ? new Promise((resolve) => {
              end = resolve;
            })
          : Promise.resolve("ok"),
    });
    w.restSettings.start("focus_25");
    w.bus.push({ ...userEnv("hi"), ts: NOW });
    await settle();
    remind("r1");
    await settle();
    expect(w.sent()).toEqual([["user.text_submitted", []]]);

    end("ok");
    await settle();
    expect(w.sent().slice(1)).toEqual([["signals.time_sensitive", ["r1"]]]);
  });

  it("goes out before a closing turn that waits for its retry", async () => {
    const w = await open({
      reply: async (turn) => (turn.trigger.event_name === "focus.ended" ? "network_drop" : "ok"),
    });
    w.restSettings.start("focus_25", { now: NOW - 60_000 });
    w.restSettings.end();
    await settle();
    remind("r1");
    await settle();
    expect(w.sent()).toEqual([
      ["focus.ended", []],
      ["signals.time_sensitive", ["r1"]],
    ]);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(w.sent().slice(2)).toEqual([["focus.ended", []]]);
  });

  it("goes out on the next idle tick after the dispatcher could not start it", async () => {
    let deferring = true;
    const w = await open({ isDeferring: () => deferring });
    remind("r1");
    await settle();
    deferring = false;
    await settle();
    expect(w.sent()).toEqual([]);

    channel.emit("os_event", idleTick(PRESENT_MAX + 1));
    await settle();
    expect(w.sent()).toEqual([["signals.time_sensitive", ["r1"]]]);
  });

  const stop = (w: Awaited<ReturnType<typeof open>>) => w.dispatcher.cancel();
  const message = (w: Awaited<ReturnType<typeof open>>) =>
    void w.bus.push({ ...userEnv("hi"), ts: NOW });
  it.each([
    ["is not sent again when Stop cuts it after it spoke", stop, true, 1],
    ["is not sent again when a user message cuts it after it spoke", message, true, 1],
    ["is sent again when Stop cuts it before it spoke", stop, false, 2],
    ["is sent again when a user message cuts it before it spoke", message, false, 2],
  ] as const)("once started, %s", async (_what, cut, spoke, times) => {
    let first = true;
    const w = await open({
      reply: (turn, signal) => {
        if (!first || turn.trigger.event_name !== "signals.time_sensitive")
          return Promise.resolve("ok");
        first = false;
        return new Promise((resolve) => {
          signal?.addEventListener("abort", () => resolve("superseded_by_user"));
        });
      },
    });
    w.restSettings.start("focus_25");
    remind("r1");
    await settle();
    expect(w.sent()).toEqual([["signals.time_sensitive", ["r1"]]]);

    if (spoke) w.turnLog.setSpokeText(w.turnLog.current()!.id, true);
    cut(w);
    await settle();
    channel.emit("os_event", idleTick(500));
    await settle();

    expect(w.sent().filter(([event]) => event === "signals.time_sensitive")).toHaveLength(times);
  });

  type Window = Awaited<ReturnType<typeof open>>;
  const reminders = (w: Window) =>
    w.sent().filter(([event]) => event === "signals.time_sensitive").length;
  /** Moves the clock on, then lets one idle tick look at what waits. */
  const skip = async (ms: number) => {
    vi.setSystemTime(Date.now() + ms);
    channel.emit("os_event", idleTick(PRESENT_MAX + 1));
    await settle();
  };

  it("is tried again after 30 s, then twice as long each time up to 5 min, while the backend is down, and goes out once it is back", async () => {
    let down = true;
    const w = await open({ reply: async () => (down ? "network_drop" : "ok") });
    for (let i = 0; i < 3; i++) {
      message(w);
      await settle();
    }
    expect(w.dispatcher.state()).toBe("degraded");
    remind("r1");
    await settle();
    const sentAt: number[] = [reminders(w)];
    for (const wait of [30_000, 60_000, 120_000, 240_000, 300_000, 300_000]) {
      await skip(wait - 1_000);
      sentAt.push(reminders(w));
      await skip(1_000);
      sentAt.push(reminders(w));
    }
    expect(sentAt).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7]);
    expect(w.dispatcher.state()).toBe("degraded");

    down = false;
    await skip(300_000);
    expect(reminders(w)).toBe(8);
    expect(w.dispatcher.state()).toBe("running");
    await skip(300_000);
    expect(reminders(w)).toBe(8);
  });

  it("holds back no urgent group and no idle cue when the backend refuses it each time", async () => {
    const w = await open({
      reply: async (turn) =>
        turn.trigger.event_name === "signals.time_sensitive" ? "network_drop" : "ok",
    });
    remind("r1");
    await settle();
    await skip(30_000);
    await skip(60_000);
    expect(reminders(w)).toBe(3);

    w.bus.push({
      source: "timer_scheduler",
      event_name: "proactive.water",
      ts: Date.now(),
      payload: { cue_id: "water", label: "Water" },
    });
    await settle();
    channel.emit("os_event", idleTick(500));
    send("urgent", { delivery: "urgent" });
    await settle();
    expect(
      w
        .sent()
        .map(([event]) => event)
        .filter((event) => event !== "signals.time_sensitive"),
    ).toEqual(["proactive.water", "signals.urgent"]);
  });

  it("holds no other group up while it waits to be tried again, and goes out after any turn that succeeds", async () => {
    let failed = false;
    const w = await open({
      reply: async () => {
        if (failed) return "ok";
        failed = true;
        return "network_drop";
      },
    });
    remind("r1");
    await settle();
    await skip(1_000);
    expect(w.sent()).toEqual([["signals.time_sensitive", ["r1"]]]);

    channel.emit("os_event", idleTick(500));
    send("urgent", { delivery: "urgent" });
    await settle();
    expect(w.sent().slice(1)).toEqual([
      ["signals.urgent", ["urgent"]],
      ["signals.time_sensitive", ["r1"]],
    ]);
  });

  it("does not go out when she steps aside right after it was pushed", async () => {
    const w = await open();
    remind("r1");
    w.stepAside.setEnabled(true);
    await settle();
    expect(w.sent()).toEqual([]);

    w.stepAside.setEnabled(false);
    await settle();
    expect(w.sent()).toEqual([["signals.time_sensitive", ["r1"]]]);
  });

  /** Chat Completions whose first reminder reply streams one delta and then hangs, drops or ends. */
  const overChat = (after: "hangs" | "drops" | "ends") => (turnLog: TurnLog) => {
    let first = true;
    return createTestBackendCaller({
      config: CONFIG,
      renderer: { applyDirective: vi.fn() } as never,
      getApiKey: async () => "k",
      getFetch: async () => undefined,
      turnOutput: makeTurnOutput(),
      reportSpokeText: turnLog.setSpokeText,
      logger: makeLogger(),
      stream: async function* (_config, request) {
        yield deltaEvent("It is three.");
        if (first) {
          first = false;
          if (after === "drops") throw new Error("connection lost");
          if (after === "ends") return;
          await new Promise((resolve) => {
            request.signal?.addEventListener("abort", resolve);
          });
          return;
        }
        yield { type: "completed", envelope: { speech_text: "It is three." } };
      },
    });
  };

  it.each<[string, (w: Window) => unknown]>([
    ["Stop", stop],
    ["a user message", message],
    [
      "a step aside",
      async (w) => {
        w.stepAside.setEnabled(true);
        w.dispatcher.cancel({ keepWaiting: true });
        await settle();
        w.stepAside.setEnabled(false);
      },
    ],
  ])("over Chat Completions, is not sent again when %s cuts it after its first words", async (_what, cut) => {
    const w = await open({ caller: overChat("hangs") });
    w.restSettings.start("focus_25");
    remind("r1");
    await settle();
    expect(reminders(w)).toBe(1);

    await cut(w);
    await settle();
    await skip(30_000);
    expect(reminders(w)).toBe(1);
  });

  it.each([
    ["goes quiet", "hangs"],
    ["ends without completing", "ends"],
  ] as const)("over Chat Completions, is said once when the reply %s after its words", async (_what, after) => {
    const w = await open({ caller: overChat(after) });
    remind("r1");
    await settle();
    await vi.advanceTimersByTimeAsync(SPEECH_IDLE_TIMEOUT_MS);
    expect(w.dispatcher.inFlight()).toBeNull();

    await skip(30_000);
    expect(reminders(w)).toBe(1);
  });

  it("over Chat Completions, is sent again when the connection drops after its first words", async () => {
    const w = await open({ caller: overChat("drops") });
    remind("r1");
    await settle();
    expect(reminders(w)).toBe(1);

    await skip(30_000);
    expect(reminders(w)).toBe(2);
    await skip(60_000);
    expect(reminders(w)).toBe(2);
  });

  function overWebSocket() {
    const turns = createWebSocketTurns();
    const sentIds: string[] = [];
    let ready = true;
    let say!: (turnId: string) => void;
    const caller = (turnLog: TurnLog) => {
      const turnOutput = makeTurnOutput();
      const renderTurn = createRenderTurn({
        turnOutput,
        webSocketTurns: turns,
        reportSpokeText: (id, spoke) => turnLog.setSpokeText(Number(id), spoke),
        logger: makeLogger(),
      });
      say = (turn_id) =>
        void renderTurn.render({
          type: "render",
          turn_id,
          source: "agent",
          segments: [{ speech: "It is three." }],
        });
      return createTestBackendCaller({
        config: { ...CONFIG, chat_api: "websocket" },
        renderer: { applyDirective: vi.fn() } as never,
        getApiKey: async () => "k",
        getFetch: async () => undefined,
        turnOutput,
        webSocketTurn: (frame) => {
          if (ready) sentIds.push(frame.turn_id);
          return ready;
        },
        onWebSocketTurnSent: turns.opened,
        onWebSocketTurnCut: () => turns.cut(),
        webSocketTurns: turns,
        onWebSocketClientNotReady: () => () => {},
        logger: makeLogger(),
      });
    };
    return {
      caller,
      turns,
      last: () => sentIds.at(-1)!,
      say: (turnId: string) => say(turnId),
      setReady: (next: boolean) => {
        ready = next;
      },
    };
  }

  it.each([
    ["after its words does not send it again", true, 1],
    ["instead of its words sends it again", false, 2],
  ])("over WebSocket, an error %s", async (_what, spoke, times) => {
    const socket = overWebSocket();
    const w = await open({ caller: socket.caller });
    remind("r1");
    await settle();
    if (spoke) socket.say(socket.last());
    socket.turns.failed(socket.last(), "the model stopped");
    socket.turns.ended(socket.last());
    await settle();
    await skip(30_000);

    expect(reminders(w)).toBe(times);
  });

  it.each([
    ["before its words sends it again", false, 2],
    ["after its words does not send it again", true, 1],
  ])("over WebSocket, a barge-in %s", async (_what, spoke, times) => {
    const socket = overWebSocket();
    const w = await open({ caller: socket.caller });
    remind("r1");
    await settle();
    if (spoke) socket.say(socket.last());
    socket.turns.cut();
    await settle();

    expect(reminders(w)).toBe(times);
  });

  it("over WebSocket, is kept when it never reached the backend after a turn that spoke", async () => {
    const socket = overWebSocket();
    const w = await open({ caller: socket.caller });
    message(w);
    await settle();
    socket.say(socket.last());
    // The user speaks again while a reminder is still on the bus behind her running reply.
    message(w);
    w.bus.push({
      source: "urgent_signal_source",
      event_name: "signals.time_sensitive",
      ts: Date.now(),
      dnd_override: true,
      payload: {
        signals: [
          {
            envelope: {
              source: "agent",
              event_type: "note",
              delivery: "batched",
              interruption_level: "time-sensitive",
              event_id: "r1",
              occurred_at: NOW,
            },
            items: [],
          },
        ],
      },
    });
    await settle();
    expect(reminders(w)).toBe(0);
    socket.say(socket.last());
    socket.setReady(false);
    socket.turns.ended(socket.last());
    await settle();
    expect(reminders(w)).toBe(1);

    socket.setReady(true);
    await skip(30_000);
    expect(w.sent().at(-1)).toEqual(["signals.time_sensitive", ["r1"]]);
  });
});
