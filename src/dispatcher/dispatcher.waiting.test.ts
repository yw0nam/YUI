/**
 * dispatcher.waiting.test.ts — self-started candidates that cannot speak now wait in the
 * waiting list, and go out together at the next free slot or ride the user's turn.
 */

import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import type { PeekConfig } from "../config/validators/avatar/types";
import type { SignalGroup } from "../contract";
import type { BackendCaller } from "./backend/backend-caller";
import { createAddressedChain } from "./core/addressed-chain";
import { type BusEnvelope, createEventBus, type EventBus } from "./core/event-bus";
import { createGuardrails, type GuardrailsConfig } from "./core/guardrails";
import { createProactivePacer } from "./core/proactive-pacer";
import { createDispatcher, type Dispatcher, type DispatcherDeps } from "./dispatcher";
import {
  createDefaultAddressedChain,
  type DeferredCall,
  makeDeferredBackendCaller,
  makeLogger,
  NOW,
  permissiveGuardrailsConfig,
  realGuardrailsConfig,
  SIGNAL_ENVELOPE,
  userEnv,
} from "./test-helpers";
import { createTurnLog, type TurnLog } from "./turn/turn";

const PEEK_CONFIG: PeekConfig = {
  side_out_frac: 0.28,
  side_in_frac: 0.23,
  inset_frac: 0.12,
  mirror_side: "right",
};

const hhmm = (ts: number): string => {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

const scheduleCue = (): BusEnvelope => ({
  source: "timer_scheduler",
  event_name: "schedule.lunch",
  ts: NOW,
  payload: { cue_id: "lunch", label: "Lunch", time: hhmm(NOW) },
});
const firstMeeting = (): BusEnvelope => ({
  source: "os_event_watcher",
  event_name: "time_milestone.first_activity",
  ts: NOW + 1,
  payload: { name: "first_activity", local_time: hhmm(NOW), last_together: null },
});
const idleCue = (ts = NOW + 2): BusEnvelope => ({
  source: "timer_scheduler",
  event_name: "proactive.stretch",
  ts,
  payload: { cue_id: "stretch", label: "stretch" },
});
const gestureCue = (): BusEnvelope => ({
  source: "os_event_watcher",
  event_name: "proactive.touch_chest",
  ts: NOW,
  payload: { cue_id: "touch_chest", label: "chest poked" },
});
const addressedLine = (ts: number): BusEnvelope => ({
  source: "addressed_source",
  event_name: "addressed.character",
  ts,
  payload: { from: "perlica", name: "Perlica", line: "natsume, you took my chair" },
});
const group: SignalGroup = { envelope: SIGNAL_ENVELOPE, items: [{ text: "done" }] };

let bus: EventBus;
let turnLog: TurnLog;
let callDeferred: DeferredCall[];
let backendCaller: BackendCaller;
let dispatcher: Dispatcher;
let dndOn: boolean;
let present: boolean;
let speaking: boolean;
let buffered: SignalGroup[];
let urgentBuffered: SignalGroup[];
let drainSignals: Mock<() => SignalGroup[]>;
let drainUrgentSignals: Mock<() => SignalGroup[]>;
let onTurnSpoken: Mock<(env: BusEnvelope) => void>;

function make(
  guardrails: GuardrailsConfig = permissiveGuardrailsConfig(),
  extra: Partial<DispatcherDeps> = {},
): Dispatcher {
  dispatcher = createDispatcher({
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
    hasOutstandingSpeech: () => speaking,
    addressedChain: createDefaultAddressedChain(),
    logger: makeLogger(),
    peekConfig: () => PEEK_CONFIG,
    isDndOn: () => dndOn,
    isPresent: () => present,
    drainSignals,
    drainUrgentSignals,
    // The buffer takes restored groups back.
    restoreSignals: (env) => {
      for (const g of (env.payload?.signals as SignalGroup[]) ?? []) {
        const buffer = g.envelope.delivery === "urgent" ? urgentBuffered : buffered;
        if (!buffer.includes(g)) buffer.push(g);
      }
    },
    onTurnSpoken,
    ...extra,
  } as DispatcherDeps);
  dispatcher.start();
  return dispatcher;
}

const triggerOf = (call: number): BusEnvelope =>
  vi.mocked(backendCaller.call).mock.calls[call]![0].trigger;
const waitedOf = (trigger: BusEnvelope): string[] =>
  ((trigger.payload?.waited as BusEnvelope[] | undefined) ?? []).map((e) => e.event_name);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  bus = createEventBus();
  turnLog = createTurnLog();
  callDeferred = [];
  backendCaller = makeDeferredBackendCaller(callDeferred);
  dndOn = false;
  present = true;
  speaking = false;
  buffered = [];
  urgentBuffered = [];
  drainSignals = vi.fn(() => buffered.splice(0));
  drainUrgentSignals = vi.fn(() => urgentBuffered.splice(0));
  onTurnSpoken = vi.fn();
});
afterEach(() => {
  dispatcher.stop();
  vi.useRealTimers();
});

describe("dispatcher — waiting list", () => {
  it("holds a schedule cue, the first meeting and an idle cue during DND, and sends them as one turn once DND ends and the user is present", async () => {
    dndOn = true;
    const d = make();
    for (const e of [scheduleCue(), firstMeeting(), idleCue()]) bus.push(e);
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).not.toHaveBeenCalled();

    dndOn = false;
    present = false;
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).not.toHaveBeenCalled();

    present = true;
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).toHaveBeenCalledOnce();
    const trigger = triggerOf(0);
    expect(trigger.event_name).toBe("time_milestone.first_activity");
    expect(waitedOf(trigger)).toEqual(["schedule.lunch", "proactive.stretch"]);
    expect(d.recentDrops()).toEqual([]);

    callDeferred[0]!.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);
    expect(onTurnSpoken).toHaveBeenCalledWith(trigger);
  });

  it("lets a user turn during DND carry the schedule cue and the buffered signal groups, and drops the idle cue", async () => {
    dndOn = true;
    const d = make();
    buffered = [group];
    bus.push(scheduleCue());
    bus.push(idleCue());
    await vi.advanceTimersByTimeAsync(20);
    expect(drainSignals).not.toHaveBeenCalled();

    bus.push({ ...userEnv("hi"), ts: NOW + 3 });
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    const trigger = triggerOf(0);
    expect(trigger.event_name).toBe("user.text_submitted");
    expect(waitedOf(trigger)).toEqual(["schedule.lunch"]);
    expect(trigger.payload?.signals).toEqual([group]);
    expect(d.recentDrops()).toEqual([
      expect.objectContaining({ event_name: "proactive.stretch", reason: "waiting_expired" }),
    ]);
  });

  it("lets a user turn in a Focus leave the schedule cue and the signal groups waiting, and drops the idle cue", async () => {
    dndOn = true;
    const d = make(permissiveGuardrailsConfig(), { isFocusOn: () => true });
    buffered = [group];
    bus.push(scheduleCue());
    bus.push(idleCue());
    await vi.advanceTimersByTimeAsync(20);

    bus.push({ ...userEnv("hi"), ts: NOW + 3 });
    await vi.advanceTimersByTimeAsync(20);

    expect(triggerOf(0).payload).toEqual({ text: "hi" });
    expect(d.waiting().map((w) => w.env.event_name)).toEqual(["schedule.lunch"]);
    expect(buffered).toEqual([group]);
    expect(d.recentDrops()).toEqual([
      expect.objectContaining({ event_name: "proactive.stretch", reason: "waiting_expired" }),
    ]);
  });

  it("keeps a candidate the hourly cap refuses waiting, and sends it once a slot frees", async () => {
    const cfg = permissiveGuardrailsConfig();
    cfg.rate_limit = { ...cfg.rate_limit, tier2_max: 1, window_ms: 1_000 };
    const d = make(cfg);
    bus.push(idleCue(NOW));
    await vi.advanceTimersByTimeAsync(20);
    callDeferred[0]!.resolve("ok");
    bus.push({ ...idleCue(NOW + 30), event_name: "proactive.water", payload: { cue_id: "water" } });
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).toHaveBeenCalledOnce();
    expect(d.recentDrops()).toEqual([]);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(backendCaller.call).toHaveBeenCalledTimes(2);
    expect(triggerOf(1).event_name).toBe("proactive.water");
  });

  it("puts the members of a self-started turn the user cancels on the user's turn", async () => {
    const d = make();
    bus.push(scheduleCue());
    await vi.advanceTimersByTimeAsync(20);
    expect(triggerOf(0).event_name).toBe("schedule.lunch");

    bus.push({ ...userEnv("wait"), ts: NOW + 3 });
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledTimes(2);
    expect(triggerOf(1).event_name).toBe("user.text_submitted");
    expect(waitedOf(triggerOf(1))).toEqual(["schedule.lunch"]);
    expect((triggerOf(1).payload?.waited as BusEnvelope[])[0]!.ts).toBe(NOW);
    expect(d.recentDrops()).toEqual([]);
  });

  it("drops a failed bundle and does not send it again", async () => {
    dndOn = true;
    const d = make();
    bus.push(scheduleCue());
    bus.push(firstMeeting());
    await vi.advanceTimersByTimeAsync(20);
    dndOn = false;
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).toHaveBeenCalledOnce();
    expect(waitedOf(triggerOf(0))).toEqual(["schedule.lunch"]);

    callDeferred[0]!.resolve("network_drop");
    await vi.advanceTimersByTimeAsync(100);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    expect(d.recentDrops()).toEqual([
      expect.objectContaining({
        event_name: "time_milestone.first_activity",
        reason: "network_drop",
      }),
    ]);
    expect(onTurnSpoken).not.toHaveBeenCalled();
  });

  it("returns the drained groups of a failed turn to the buffer", async () => {
    make();
    await vi.advanceTimersByTimeAsync(20);
    const second: SignalGroup = { envelope: { ...SIGNAL_ENVELOPE, event_id: "run-2" }, items: [] };
    buffered = [group, second];
    bus.push(scheduleCue());
    await vi.advanceTimersByTimeAsync(20);
    expect(triggerOf(0).payload?.signals).toEqual([group, second]);
    expect(buffered).toEqual([]);

    // Do-not-disturb keeps the restored groups from leaving again at once.
    dndOn = true;
    callDeferred[0]!.resolve("network_drop");
    await vi.advanceTimersByTimeAsync(20);
    expect(buffered).toEqual([group, second]);
  });

  it("returns the groups of a turn the stop button aborts to the buffer", async () => {
    const d = make();
    await vi.advanceTimersByTimeAsync(20);
    buffered = [group];
    bus.push(scheduleCue());
    await vi.advanceTimersByTimeAsync(20);
    expect(triggerOf(0).payload?.signals).toEqual([group]);

    d.cancel();
    expect(buffered).toEqual([group]);
    expect(d.queue()).toEqual([]);
  });

  it("starts the waiting bundle in the call's finally, so busy stays true across back-to-back turns", async () => {
    const d = make();
    bus.push(gestureCue());
    await vi.advanceTimersByTimeAsync(20);
    bus.push(scheduleCue());
    bus.push(idleCue());
    await vi.advanceTimersByTimeAsync(20);
    const busy = vi.fn();
    const pipelineBusy = vi.fn();
    d.subscribeBusy(busy);
    d.subscribePipelineBusy(pipelineBusy);

    callDeferred[0]!.resolve("ok");
    await vi.advanceTimersByTimeAsync(0);

    expect(backendCaller.call).toHaveBeenCalledTimes(2);
    expect(triggerOf(1).event_name).toBe("schedule.lunch");
    expect(waitedOf(triggerOf(1))).toEqual(["proactive.stretch"]);
    expect(busy).not.toHaveBeenCalledWith(false);
    expect(pipelineBusy).not.toHaveBeenCalledWith(false);
  });

  it("never sends buffered batched groups alone when a hold ends; a signals.batch turn carries them", async () => {
    make();
    await vi.advanceTimersByTimeAsync(20);
    buffered = [group];
    await vi.advanceTimersByTimeAsync(100);

    expect(backendCaller.call).not.toHaveBeenCalled();
    expect(buffered).toEqual([group]);

    // A do-not-disturb hold ending is no longer a lone catch-up edge.
    dndOn = true;
    await vi.advanceTimersByTimeAsync(20);
    dndOn = false;
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).not.toHaveBeenCalled();
    expect(buffered).toEqual([group]);

    // The signals source fires a lull/bound turn on the bus.
    bus.push({
      source: "timer_scheduler",
      event_name: "signals.batch",
      ts: NOW + 200,
      payload: { signals: buffered.splice(0) },
    });
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).toHaveBeenCalledOnce();
    expect(triggerOf(0)).toMatchObject({
      event_name: "signals.batch",
      payload: { signals: [group] },
    });
  });

  it("does not send buffered batched groups when playback ends; a signals.batch turn carries them", async () => {
    make();
    bus.push(userEnv("hi"));
    await vi.advanceTimersByTimeAsync(20);
    speaking = true;
    callDeferred[0]!.resolve("ok");
    buffered = [group];
    await vi.advanceTimersByTimeAsync(100);
    expect(buffered).toEqual([group]);
    expect(backendCaller.call).toHaveBeenCalledOnce();

    speaking = false;
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).toHaveBeenCalledOnce();

    bus.push({
      source: "timer_scheduler",
      event_name: "signals.batch",
      ts: NOW + 150,
      payload: { signals: buffered.splice(0) },
    });
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).toHaveBeenCalledTimes(2);
    expect(triggerOf(1)).toMatchObject({
      event_name: "signals.batch",
      payload: { signals: [group] },
    });
  });

  it("stamps the exchange a bundle charged on the trigger: two addressed entries read used 2", async () => {
    make();
    bus.push(gestureCue());
    await vi.advanceTimersByTimeAsync(20);
    bus.push(addressedLine(NOW + 1));
    bus.push(addressedLine(NOW + 2));
    await vi.advanceTimersByTimeAsync(20);

    callDeferred[0]!.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledTimes(2);
    const trigger = triggerOf(1);
    expect(trigger.event_name).toBe("addressed.character");
    expect(waitedOf(trigger)).toEqual(["addressed.character"]);
    expect(trigger.payload?.exchange).toEqual({ used: 2, max: 2 });
  });
});

describe("dispatcher — relation shift", () => {
  const relationShift = (ts = NOW): BusEnvelope => ({
    source: "relation_source",
    event_name: "relation.shift",
    ts,
    payload: { from: "neutral", to: "warm", direction: "rose" },
  });

  it("goes out right after a tap and its reaction cue: the gesture's debounce does not drop it", async () => {
    const d = make(realGuardrailsConfig());
    bus.push({ source: "os_event_watcher", event_name: "user.tap", ts: NOW });
    bus.push(gestureCue());
    await vi.advanceTimersByTimeAsync(20);
    bus.push(relationShift(NOW + 1));
    await vi.advanceTimersByTimeAsync(20);
    // The cue's turn is in flight; the shift waits behind it in the now class.
    expect(d.waiting().map((w) => [w.cls, w.env.event_name])).toEqual([["now", "relation.shift"]]);

    callDeferred[0]!.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledTimes(2);
    expect(triggerOf(1)).toMatchObject({
      event_name: "relation.shift",
      payload: { from: "neutral", to: "warm", direction: "rose" },
    });
    expect(d.recentDrops()).toEqual([]);
  });

  it("waits while do-not-disturb is on and goes out when it ends", async () => {
    dndOn = true;
    make();
    bus.push(relationShift());
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).not.toHaveBeenCalled();

    dndOn = false;
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).toHaveBeenCalledOnce();
    expect(triggerOf(0).event_name).toBe("relation.shift");
  });

  it("withdraws only matching candidates held during Rest", async () => {
    dndOn = true;
    const d = make();
    bus.push(relationShift());
    bus.push(scheduleCue());
    await vi.advanceTimersByTimeAsync(20);
    expect(d.waiting().map((w) => w.env.event_name)).toEqual(["relation.shift", "schedule.lunch"]);

    d.withdrawWaiting((env) => env.event_name === "relation.shift");
    dndOn = false;
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    expect(triggerOf(0).event_name).toBe("schedule.lunch");
    expect(waitedOf(triggerOf(0))).toEqual([]);
  });

  it("expires 30 minutes after its ts while it is still waiting", async () => {
    dndOn = true;
    const d = make();
    bus.push(relationShift());
    await vi.advanceTimersByTimeAsync(20);
    vi.setSystemTime(NOW + 29 * 60_000);
    await vi.advanceTimersByTimeAsync(20);
    expect(d.waiting().map((w) => w.env.event_name)).toEqual(["relation.shift"]);

    vi.setSystemTime(NOW + 31 * 60_000);
    await vi.advanceTimersByTimeAsync(20);
    expect(d.waiting()).toEqual([]);
    expect(d.recentDrops()).toEqual([
      expect.objectContaining({ event_name: "relation.shift", reason: "waiting_expired" }),
    ]);

    dndOn = false;
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).not.toHaveBeenCalled();
  });
});

const focusEnded = (ts = NOW, over: Record<string, unknown> = {}): BusEnvelope => ({
  source: "focus_source",
  event_name: "focus.ended",
  ts,
  dnd_override: true,
  payload: { planned_min: 25, elapsed_min: 25, ended_early: false, ...over },
});
const urgentGroup: SignalGroup = {
  envelope: { ...SIGNAL_ENVELOPE, delivery: "urgent", event_id: "urgent-1" },
  items: [{ urgent: true }],
};

describe("dispatcher — focus.ended", () => {
  it("fires focus.ended as headline behind an older now-class candidate, carrying riders and urgent + batched signals in one turn", async () => {
    dndOn = true;
    make();
    buffered = [group];
    urgentBuffered = [urgentGroup];
    bus.push(firstMeeting());
    bus.push(scheduleCue());
    await vi.advanceTimersByTimeAsync(20);

    dndOn = false;
    bus.push(focusEnded(NOW + 10));
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    const trigger = triggerOf(0);
    expect(trigger.event_name).toBe("focus.ended");
    expect(waitedOf(trigger)).toEqual(["time_milestone.first_activity", "schedule.lunch"]);
    expect(trigger.payload?.signals).toEqual([urgentGroup, group]);
  });

  it("keeps focus.ended separate from an immediate user turn and fires two queued completions as two turns", async () => {
    make();
    bus.push(gestureCue());
    await vi.advanceTimersByTimeAsync(20);

    bus.push(focusEnded(NOW + 1));
    bus.push(focusEnded(NOW + 2, { planned_min: 50, elapsed_min: 10, ended_early: true }));
    bus.push({ ...userEnv("hello"), ts: NOW + 3 });
    await vi.advanceTimersByTimeAsync(20);

    callDeferred[1]!.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);
    callDeferred[2]!.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);

    expect(
      vi.mocked(backendCaller.call).mock.calls.map(([turn]) => ({
        event: turn.trigger.event_name,
        waited: waitedOf(turn.trigger),
        planned: turn.trigger.payload?.planned_min,
      })),
    ).toEqual([
      { event: "proactive.touch_chest", waited: [], planned: undefined },
      { event: "user.text_submitted", waited: [], planned: undefined },
      { event: "focus.ended", waited: [], planned: 25 },
      { event: "focus.ended", waited: [], planned: 50 },
    ]);
  });

  it("cancel() drops a queued focus.ended so no turn follows the stop", async () => {
    make();
    bus.push({ ...userEnv("hello"), ts: NOW + 1 });
    await vi.advanceTimersByTimeAsync(20);
    bus.push(focusEnded(NOW + 2));
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).toHaveBeenCalledOnce();

    dispatcher.cancel();
    callDeferred[0]!.resolve("superseded_by_user");
    await vi.advanceTimersByTimeAsync(20);

    expect(
      vi.mocked(backendCaller.call).mock.calls.map(([turn]) => turn.trigger.event_name),
    ).toEqual(["user.text_submitted"]);
  });

  it("re-queues an unstarted focus.ended blocked on turnGate when superseded by a user turn", async () => {
    let held = true;
    let releaseGate!: () => void;
    make(permissiveGuardrailsConfig(), {
      turnGate: {
        acquire: () => {
          if (!held) return Promise.resolve();
          held = false;
          return new Promise<void>((resolve) => {
            releaseGate = resolve;
          });
        },
        release: vi.fn(),
      },
    });
    bus.push(focusEnded(NOW + 1));
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).not.toHaveBeenCalled();

    bus.push({ ...userEnv("hi"), ts: NOW + 2 });
    await vi.advanceTimersByTimeAsync(20);
    releaseGate();
    await vi.advanceTimersByTimeAsync(20);
    callDeferred[0]!.resolve("ok");
    await vi.advanceTimersByTimeAsync(20);

    expect(
      vi.mocked(backendCaller.call).mock.calls.map(([turn]) => turn.trigger.event_name),
    ).toEqual(["user.text_submitted", "focus.ended"]);
  });

  it("restores competing signals.batch and signals.urgent_catchup while focus.ended is queued", async () => {
    make();
    bus.push({
      source: "urgent_signal_source",
      event_name: "signals.urgent_catchup",
      ts: NOW + 2,
      payload: { signals: [urgentGroup] },
    });
    bus.push({
      source: "timer_scheduler",
      event_name: "signals.batch",
      ts: NOW + 3,
      payload: { signals: [group] },
    });
    bus.push(focusEnded(NOW + 1));
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    const trigger = triggerOf(0);
    expect(trigger.event_name).toBe("focus.ended");
    expect(trigger.payload?.signals).toEqual([urgentGroup, group]);
  });

  it("returns newly held riders and signal groups when DND turns on during turnGate wait and sends focus.ended alone", async () => {
    let held = true;
    let releaseGate!: () => void;
    make(permissiveGuardrailsConfig(), {
      turnGate: {
        acquire: () => {
          if (!held) return Promise.resolve();
          held = false;
          return new Promise<void>((resolve) => {
            releaseGate = resolve;
          });
        },
        release: vi.fn(),
      },
    });
    buffered = [group];
    urgentBuffered = [urgentGroup];
    bus.push(scheduleCue());
    bus.push(focusEnded(NOW + 5));
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).not.toHaveBeenCalled();

    dndOn = true;
    releaseGate();
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    const trigger = triggerOf(0);
    expect(trigger.event_name).toBe("focus.ended");
    expect(waitedOf(trigger)).toEqual([]);
    expect(trigger.payload?.signals).toBeUndefined();
    expect(buffered).toEqual([group]);
    expect(urgentBuffered).toEqual([urgentGroup]);
  });

  it("bypasses pacer, hourly cap, and absence, and fires focus.ended alone while DND is on", async () => {
    const cfg = permissiveGuardrailsConfig();
    cfg.rate_limit = { ...cfg.rate_limit, tier2_max: 0, window_ms: 60_000 };
    const pacer = createProactivePacer({ getIntervalMs: () => 60_000 });
    pacer.noteTurnStart();
    present = false;
    dndOn = true;
    buffered = [group];
    urgentBuffered = [urgentGroup];
    make(cfg, { pacer });

    bus.push(scheduleCue());
    bus.push(addressedLine(NOW));
    bus.push(focusEnded(NOW + 1));
    await vi.advanceTimersByTimeAsync(20);
    pacer.stop();

    expect(backendCaller.call).toHaveBeenCalledOnce();
    const trigger = triggerOf(0);
    expect(trigger.event_name).toBe("focus.ended");
    expect(waitedOf(trigger)).toEqual([]);
    expect(trigger.payload?.signals).toBeUndefined();
    expect(buffered).toEqual([group]);
    expect(urgentBuffered).toEqual([urgentGroup]);
  });

  it("holds a focus.ended queued while she is suspended until she is back", async () => {
    let suspended = true;
    make(permissiveGuardrailsConfig(), { isSuspended: () => suspended });
    bus.push(focusEnded(NOW + 1));
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).not.toHaveBeenCalled();

    suspended = false;
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
    expect(triggerOf(0).event_name).toBe("focus.ended");
  });

  it("a Focus turn cut before it spoke is sent once more after she is back", async () => {
    let suspended = false;
    make(permissiveGuardrailsConfig(), { isSuspended: () => suspended });
    bus.push(focusEnded(NOW + 1));
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).toHaveBeenCalledOnce();

    suspended = true;
    dispatcher.cancel({ keepWaiting: true });
    suspended = false;
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledTimes(2);
    expect(triggerOf(1).event_name).toBe("focus.ended");
  });

  it("a Focus turn cut after it spoke is not sent again", async () => {
    let suspended = false;
    make(permissiveGuardrailsConfig(), { isSuspended: () => suspended });
    bus.push(focusEnded(NOW + 1));
    await vi.advanceTimersByTimeAsync(20);
    turnLog.setSpokeText(turnLog.current()!.id, true);

    suspended = true;
    dispatcher.cancel({ keepWaiting: true });
    suspended = false;
    await vi.advanceTimersByTimeAsync(20);

    expect(backendCaller.call).toHaveBeenCalledOnce();
  });

  it("puts a cut turn's rider back only when the turn had not spoken", async () => {
    let suspended = false;
    make(permissiveGuardrailsConfig(), { isSuspended: () => suspended });
    // The Focus pops first by priority, then rides the idle cue that was still waiting.
    bus.push(idleCue(NOW));
    bus.push(focusEnded(NOW + 1));
    await vi.advanceTimersByTimeAsync(20);
    expect(waitedOf(triggerOf(0))).toEqual(["proactive.stretch"]);

    suspended = true;
    dispatcher.cancel({ keepWaiting: true });
    expect(dispatcher.waiting().map((w) => w.env.event_name)).toEqual(["proactive.stretch"]);

    suspended = false;
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).toHaveBeenCalledTimes(2);
    turnLog.setSpokeText(turnLog.current()!.id, true);

    suspended = true;
    dispatcher.cancel({ keepWaiting: true });
    expect(dispatcher.waiting()).toEqual([]);
  });

  it("does not queue a user turn that the hold cuts", async () => {
    make(permissiveGuardrailsConfig(), { isSuspended: () => true });
    bus.push({ ...userEnv("hello"), ts: NOW + 1 });
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).toHaveBeenCalledOnce();

    dispatcher.cancel({ keepWaiting: true });

    expect(dispatcher.queue()).toEqual([]);
  });

  it("the hold's cut aborts the running turn and leaves the Focus queue and the Waiting list alone", async () => {
    make(permissiveGuardrailsConfig(), { isSuspended: () => true });
    bus.push({ ...userEnv("hello"), ts: NOW + 1 });
    await vi.advanceTimersByTimeAsync(20);
    expect(backendCaller.call).toHaveBeenCalledOnce();

    bus.push(idleCue(NOW + 2));
    bus.push(focusEnded(NOW + 3));
    await vi.advanceTimersByTimeAsync(20);

    dispatcher.cancel({ keepWaiting: true });

    expect(dispatcher.inFlight()).toBeNull();
    expect(dispatcher.waiting().map((w) => w.env.event_name)).toEqual(["proactive.stretch"]);
    expect(dispatcher.queue().map((e) => e.event_name)).toEqual([
      "focus.ended",
      "proactive.stretch",
    ]);
  });
});

describe("dispatcher — a closing turn that did not reach the backend", () => {
  let breakOn: boolean;

  const closing = (): BusEnvelope => focusEnded(NOW, { focus_started_at: NOW - 25 * 60_000 });
  const breakEnded = (): BusEnvelope => ({
    source: "focus_source",
    event_name: "focus.break_ended",
    ts: Date.now(),
    dnd_override: true,
    payload: { planned_min: 25, expires_at: Date.now() + 60_000 },
  });
  const makeInBreak = (extra: Partial<DispatcherDeps> = {}): Dispatcher =>
    make(permissiveGuardrailsConfig(), { isFocusBreakOf: () => breakOn, ...extra });
  const events = (): string[] =>
    vi.mocked(backendCaller.call).mock.calls.map(([turn]) => turn.trigger.event_name);
  const settle = async (
    call: number,
    outcome: Parameters<DeferredCall["resolve"]>[0],
  ): Promise<void> => {
    callDeferred[call]!.resolve(outcome);
    await vi.advanceTimersByTimeAsync(20);
  };

  beforeEach(() => {
    breakOn = true;
  });

  it("goes out again 30 s later with the same members and groups, and nothing self-started leaves before it", async () => {
    const d = makeInBreak();
    buffered = [group];
    urgentBuffered = [urgentGroup];
    bus.push(scheduleCue());
    bus.push(closing());
    await vi.advanceTimersByTimeAsync(20);
    await settle(0, "network_drop");
    const late: SignalGroup = {
      envelope: { ...urgentGroup.envelope, event_id: "urgent-2" },
      items: [],
    };
    bus.push(firstMeeting());
    bus.push({
      source: "urgent_signal_source",
      event_name: "signals.urgent",
      ts: NOW + 30,
      payload: { signals: [late] },
    });
    await vi.advanceTimersByTimeAsync(29_000);
    expect(events()).toEqual(["focus.ended"]);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(events()).toEqual(["focus.ended", "focus.ended"]);
    expect(waitedOf(triggerOf(1))).toEqual(["time_milestone.first_activity", "schedule.lunch"]);
    expect(triggerOf(1).payload?.signals).toEqual([urgentGroup, late, group]);
    expect(d.recentDrops()).toEqual([]);

    // Urgent groups that arrive during an answered attempt leave through their own source.
    urgentBuffered = [late];
    await settle(1, "ok");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(events()).toHaveLength(2);
    expect(urgentBuffered).toEqual([late]);
    expect(d.queue()).toEqual([]);
  });

  it("carries a schedule cue on every attempt while a user turn's proactive gap holds", async () => {
    const pacer = createProactivePacer({ getIntervalMs: () => 10 * 60_000 });
    makeInBreak({ pacer, isFocusOn: () => events().length === 0 });
    bus.push(scheduleCue());
    bus.push({ ...userEnv("hi"), ts: NOW });
    await vi.advanceTimersByTimeAsync(20);
    await settle(0, "ok");
    bus.push(closing());
    await vi.advanceTimersByTimeAsync(20);
    await settle(1, "network_drop");
    await vi.advanceTimersByTimeAsync(30_000);
    pacer.stop();

    expect(events()).toEqual(["user.text_submitted", "focus.ended", "focus.ended"]);
    expect([1, 2].map((call) => waitedOf(triggerOf(call)))).toEqual([
      ["schedule.lunch"],
      ["schedule.lunch"],
    ]);
  });

  it("keeps an addressed line through its retries: only the attempt that is not repeated counts for the chain", async () => {
    dndOn = true;
    const addressedChain = createAddressedChain(() => 1);
    makeInBreak({ addressedChain });
    // The line waits behind a running turn, so the closing turn is what carries it.
    bus.push({ ...userEnv("hi"), ts: NOW });
    await vi.advanceTimersByTimeAsync(20);
    dndOn = false;
    bus.push(addressedLine(NOW + 1));
    bus.push(closing());
    await vi.advanceTimersByTimeAsync(20);
    await settle(0, "ok");
    await settle(1, "network_drop");
    await vi.advanceTimersByTimeAsync(30_000);

    expect([1, 2].map((call) => waitedOf(triggerOf(call)))).toEqual([
      ["addressed.character"],
      ["addressed.character"],
    ]);
    await settle(2, "ok");
    expect(addressedChain.taken()).toBe(1);
  });

  it("leaves no pending retry behind when the dispatcher stops", async () => {
    const d = makeInBreak();
    bus.push(closing());
    await vi.advanceTimersByTimeAsync(20);
    await settle(0, "network_drop");

    d.stop();
    d.start();
    bus.push({ ...scheduleCue(), ts: Date.now() });
    await vi.advanceTimersByTimeAsync(20);

    expect(events()).toEqual(["focus.ended", "schedule.lunch"]);
  });

  it("keeps running through three failures, with the proactive gap measured from the first attempt", async () => {
    const pacer = createProactivePacer({ getIntervalMs: () => 60_000 });
    const d = makeInBreak({ pacer });
    bus.push(closing());
    await vi.advanceTimersByTimeAsync(20);
    for (const call of [0, 1, 2]) {
      expect(events()).toHaveLength(call + 1);
      await settle(call, "network_drop");
      await vi.advanceTimersByTimeAsync(30_000);
    }

    expect([events().length, d.state(), pacer.isHolding()]).toEqual([4, "running", false]);
    pacer.stop();
  });

  it.each<[string, (id: number, onErrorDetail: (d: { message: string }) => void) => void]>([
    ["spoke", (id) => turnLog.setSpokeText(id, true)],
    [
      "owed audio",
      () => {
        turnLog.setAudioOwed(true);
        turnLog.setAudioOwed(false);
      },
    ],
    ["got an error answer", (_id, onErrorDetail) => onErrorDetail({ message: "overloaded" })],
  ])("does not go out again once it %s, and later turns are free to leave", async (_how, end) => {
    makeInBreak();
    bus.push(closing());
    await vi.advanceTimersByTimeAsync(20);
    end(turnLog.current()!.id, vi.mocked(backendCaller.call).mock.calls[0]![2]!);
    await settle(0, "network_drop");
    bus.push({ ...scheduleCue(), ts: Date.now() });
    await vi.advanceTimersByTimeAsync(31_000);

    expect(events()).toEqual(["focus.ended", "schedule.lunch"]);
  });

  it.each([
    ["between attempts", false],
    ["during an attempt", true],
  ])("is dropped when its break stops %s", async (_when, inAttempt) => {
    const d = makeInBreak();
    bus.push(closing());
    await vi.advanceTimersByTimeAsync(20);
    await settle(0, "network_drop");
    if (inAttempt) await vi.advanceTimersByTimeAsync(30_000);
    const sent = inAttempt ? 2 : 1;
    expect(events()).toHaveLength(sent);

    breakOn = false;
    if (inAttempt) await settle(1, "network_drop");
    await vi.advanceTimersByTimeAsync(31_000);

    expect(events()).toHaveLength(sent);
    expect(d.queue()).toEqual([]);
    expect(d.recentDrops()).toEqual([
      expect.objectContaining({ event_name: "focus.ended", reason: "waiting_expired" }),
    ]);
  });

  it.each([
    ["a closing turn", closing],
    ["the question at a break's end", breakEnded],
  ])("never sends %s when the user picks a new Focus while it waits for the turn lock", async (_name, envOf) => {
    let restOn = false;
    let grant!: () => void;
    const d = makeInBreak({
      isRestOn: () => restOn,
      turnGate: {
        acquire: () =>
          new Promise<void>((resolve) => {
            grant = resolve;
          }),
        release: vi.fn(),
      },
    });
    const env = envOf();
    bus.push(env);
    await vi.advanceTimersByTimeAsync(20);

    breakOn = false;
    restOn = true;
    dndOn = true;
    grant();
    await vi.advanceTimersByTimeAsync(20);

    expect(events()).toEqual([]);
    expect(d.recentDrops()).toEqual([
      expect.objectContaining({ event_name: env.event_name, reason: "waiting_expired" }),
    ]);
  });

  it("drops the question at a break's end once a Rest runs before a slot is free", async () => {
    let restOn = false;
    const d = makeInBreak({ isRestOn: () => restOn });
    bus.push({ ...userEnv("hi"), ts: NOW });
    await vi.advanceTimersByTimeAsync(20);
    bus.push(breakEnded());
    await vi.advanceTimersByTimeAsync(20);

    restOn = true;
    await settle(0, "ok");

    expect(events()).toEqual(["user.text_submitted"]);
    expect(d.queue()).toEqual([]);
  });

  it("lets user turns out without its members, and an attempt a user turn cut is queued once", async () => {
    const d = makeInBreak();
    buffered = [group];
    bus.push(scheduleCue());
    bus.push(closing());
    await vi.advanceTimersByTimeAsync(20);
    await settle(0, "network_drop");
    bus.push({ ...userEnv("hi"), ts: Date.now() });
    await vi.advanceTimersByTimeAsync(20);
    await settle(1, "ok");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(events()).toEqual(["focus.ended", "user.text_submitted", "focus.ended"]);

    bus.push({ ...userEnv("and"), ts: Date.now() });
    await vi.advanceTimersByTimeAsync(20);
    await settle(2, "network_drop");
    await settle(3, "ok");
    await settle(4, "ok");
    await vi.advanceTimersByTimeAsync(31_000);

    expect(events().slice(3)).toEqual(["user.text_submitted", "focus.ended"]);
    expect([1, 3].map((call) => triggerOf(call).payload)).toEqual([
      { text: "hi" },
      { text: "and" },
    ]);
    expect(waitedOf(triggerOf(4))).toEqual(["schedule.lunch"]);
    expect(triggerOf(4).payload?.signals).toEqual([group]);
    expect(d.queue()).toEqual([]);
  });

  it.each([
    ["the break stopped", () => void (breakOn = false)],
    ["Stop", () => dispatcher.cancel()],
  ])("sends its urgent groups at once after %s, and leaves its batched groups buffered when the gap ends", async (_how, stop) => {
    const pacer = createProactivePacer({ getIntervalMs: () => 60_000 });
    makeInBreak({ pacer });
    buffered = [group];
    urgentBuffered = [urgentGroup];
    bus.push(closing());
    await vi.advanceTimersByTimeAsync(20);
    await settle(0, "network_drop");

    stop();
    await vi.advanceTimersByTimeAsync(20);
    expect(events()).toEqual(["focus.ended", "signals.urgent_catchup"]);
    expect(triggerOf(1).payload?.signals).toEqual([urgentGroup]);

    await settle(1, "ok");
    expect(events()).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(60_000);
    pacer.stop();
    expect(events()).toEqual(["focus.ended", "signals.urgent_catchup"]);
    expect(buffered).toEqual([group]);
  });

  it("starts while degraded, and the question at the break's end does not and expires", async () => {
    const d = makeInBreak();
    for (const call of [0, 1, 2]) {
      bus.push({ ...gestureCue(), ts: NOW + call });
      await vi.advanceTimersByTimeAsync(20);
      await settle(call, "network_stall");
    }
    expect(d.state()).toBe("degraded");
    const question = breakEnded();
    bus.push(question);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(d.queue()).toEqual([question]);
    await vi.advanceTimersByTimeAsync(1_020);
    expect(d.queue()).toEqual([]);
    expect(d.recentDrops(1)).toEqual([
      expect.objectContaining({ event_name: "focus.break_ended", reason: "waiting_expired" }),
    ]);

    bus.push({ ...closing(), ts: Date.now() });
    await vi.advanceTimersByTimeAsync(20);
    expect(events().slice(3)).toEqual(["focus.ended"]);
  });
});
