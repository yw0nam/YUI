/**
 * dispatcher.candidates.test.ts — one candidate record line per self-started candidate, written
 * when the candidate ends. The recorder port is the real one over an array, so each scenario
 * asserts the record a caller would read back.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeekConfig } from "../config/validators/avatar/types";
import type { CandidateRecord } from "../io/chat/record/turn-record-log";
import type { Logger } from "../logger";
import type { BackendCaller, TurnOutcome } from "./backend/backend-caller";
import { type CandidateRecorder, createCandidateRecorder } from "./backend/candidate-recorder";
import { type BusEnvelope, createEventBus, type EventBus } from "./core/event-bus";
import { createGuardrails, type Guardrails } from "./core/guardrails";
import { createDispatcher, type Dispatcher, type DispatcherDeps } from "./dispatcher";
import {
  createDefaultAddressedChain,
  type DeferredCall,
  makeDeferredBackendCaller,
  makeLogger,
  NOW,
  permissiveGuardrailsConfig,
  realGuardrailsConfig,
  userEnv,
} from "./test-helpers";
import { createTurnLog, type TurnLog } from "./turn/turn";

const PEEK_CONFIG: PeekConfig = {
  side_out_frac: 0.28,
  side_in_frac: 0.23,
  inset_frac: 0.12,
  mirror_side: "right",
};

function record(over: Partial<CandidateRecord> = {}): CandidateRecord {
  return {
    type: "candidate",
    ts: NOW,
    preset_id: "yui",
    event_name: "schedule.lunch",
    kind: "schedule",
    label: "lunch",
    due_at: NOW,
    holds: [],
    outcome: "spoken",
    ...over,
  };
}

function scheduleCue(id: string, ts = NOW, payload: Record<string, unknown> = {}): BusEnvelope {
  return {
    source: "timer_scheduler",
    event_name: `schedule.${id}`,
    ts,
    payload: { cue_id: id, label: id, ...payload },
  };
}

function idleCue(id: string, ts = NOW): BusEnvelope {
  return {
    source: "timer_scheduler",
    event_name: `proactive.${id}`,
    ts,
    payload: { cue_id: id, label: id },
  };
}

function gestureCue(ts = NOW): BusEnvelope {
  return {
    source: "os_event_watcher",
    event_name: "proactive.touch_chest",
    ts,
    payload: { cue_id: "touch_chest", label: "touch_chest" },
  };
}

function addressedEnv(ts = NOW): BusEnvelope {
  return {
    source: "addressed_source",
    event_name: "addressed.character",
    ts,
    payload: { from: "perlica", name: "Perlica", line: "hi" },
  };
}

let bus: EventBus;
let renderer: Record<string, ReturnType<typeof vi.fn>>;
let callDeferred: DeferredCall[];
let backendCaller: BackendCaller;
let guardrails: Guardrails;
let dispatcher: Dispatcher;
let logger: Logger;
let turnLog: TurnLog;
let records: CandidateRecord[];
let candidates: CandidateRecorder;
let dndOn: boolean;

const advance = async (ms = 20): Promise<void> => {
  await vi.advanceTimersByTimeAsync(ms);
};

async function resolveLast(outcome: TurnOutcome): Promise<void> {
  callDeferred.at(-1)?.resolve(outcome);
  await advance();
}

function make(over: Partial<DispatcherDeps> = {}): Dispatcher {
  dispatcher = createDispatcher({
    bus,
    renderer: renderer as never,
    backendCaller,
    guardrails,
    turnLog,
    hasOutstandingSpeech: () => false,
    addressedChain: createDefaultAddressedChain(),
    logger,
    peekConfig: () => PEEK_CONFIG,
    isDndOn: () => dndOn,
    candidates,
    ...over,
  });
  dispatcher.start();
  return dispatcher;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  bus = createEventBus();
  renderer = {
    applyDirective: vi.fn(),
    setPerchTarget: vi.fn(),
    setPeekTarget: vi.fn(),
    playMotion: vi.fn(() => null),
    getCurrentMotion: vi.fn(() => null),
  };
  callDeferred = [];
  backendCaller = makeDeferredBackendCaller(callDeferred);
  guardrails = createGuardrails(permissiveGuardrailsConfig(), { now: () => Date.now() });
  logger = makeLogger();
  turnLog = createTurnLog();
  records = [];
  candidates = createCandidateRecorder({
    append: (r) => records.push(r),
    presetId: "yui",
    now: () => NOW,
  });
  dndOn = false;
});

afterEach(() => {
  dispatcher.stop();
  vi.useRealTimers();
});

describe("dispatcher — candidate records", () => {
  it("records a candidate that arrived under do-not-disturb once it speaks", async () => {
    dndOn = true;
    const d = make();
    bus.push(scheduleCue("lunch"));
    await advance();
    dndOn = false;
    await advance();

    turnLog.setSpokeText(turnLog.current()!.id, true);
    await resolveLast("ok");

    expect(records).toEqual([record({ holds: ["dnd"], outcome: "spoken" })]);
    d.stop();
  });

  it("records a silent turn when the candidate's turn carried no speech text", async () => {
    dndOn = true;
    const d = make();
    bus.push(scheduleCue("lunch"));
    await advance();
    dndOn = false;
    await advance();

    await resolveLast("ok");

    expect(records).toEqual([record({ holds: ["dnd"], outcome: "silent" })]);
    d.stop();
  });

  it("records a noticed candidate with its kind and speaking reason label, and no window title", async () => {
    const d = make();
    bus.push({
      source: "noticing",
      event_name: "proactive.noticed",
      ts: NOW,
      payload: {
        reason: "stuck",
        label: "Stuck",
        applies: "The same error comes back.",
        moment: "settle",
        window: { app: "Safari", title: "Error 500" },
        earlier: { app: "Safari", title: "Error 500", day: "2026-12-20" },
      },
    });
    await advance();
    const current = turnLog.current();
    if (current) turnLog.setSpokeText(current.id, true);
    await resolveLast("ok");

    expect(records).toEqual([
      record({
        event_name: "proactive.noticed",
        kind: "noticed",
        label: "Stuck",
        holds: [],
        outcome: "spoken",
      }),
    ]);
    d.stop();
  });

  it("expires a waiting idle cue on user activity", async () => {
    const d = make();
    bus.push(userEnv("first"));
    await advance();
    bus.push(idleCue("idle_long", NOW + 1));
    await advance();
    bus.push(userEnv("second"));
    await advance();

    expect(records).toEqual([
      record({
        event_name: "proactive.idle_long",
        kind: "proactive",
        label: "idle_long",
        due_at: NOW + 1,
        holds: [],
        outcome: "expired",
        reason: "activity",
      }),
    ]);
    d.stop();
  });

  it("expires a schedule cue at its due-time deadline", async () => {
    const d = make();
    bus.push(scheduleCue("lunch", NOW, { expires_at: NOW }));
    await advance();

    expect(records).toEqual([record({ holds: [], outcome: "expired", reason: "time" })]);
    d.stop();
  });

  it("drops the entry an eleventh candidate evicts", async () => {
    dndOn = true;
    const d = make();
    for (let i = 1; i <= 11; i++) bus.push(idleCue(`idle_${i}`, NOW + i));
    await advance();

    expect(records).toEqual([
      record({
        event_name: "proactive.idle_1",
        kind: "proactive",
        label: "idle_1",
        due_at: NOW + 1,
        holds: ["dnd"],
        outcome: "dropped",
        reason: "waiting_evicted",
      }),
    ]);
    d.stop();
  });

  it("records every member of a released turn that fails with network_drop", async () => {
    dndOn = true;
    const d = make();
    bus.push(scheduleCue("first", NOW));
    bus.push(scheduleCue("second", NOW + 1));
    await advance();
    dndOn = false;
    await advance();

    await resolveLast("network_drop");

    expect(records).toEqual([
      record({
        event_name: "schedule.first",
        label: "first",
        due_at: NOW,
        holds: ["dnd"],
        outcome: "dropped",
        reason: "network_drop",
      }),
      record({
        event_name: "schedule.second",
        label: "second",
        due_at: NOW + 1,
        holds: ["dnd"],
        outcome: "dropped",
        reason: "network_drop",
      }),
    ]);
    d.stop();
  });

  it("leaves no record for a user turn, a signals turn or a focus.ended turn", async () => {
    const d = make();
    bus.push(scheduleCue("lunch"));
    await advance();
    const current = turnLog.current();
    if (current) turnLog.setSpokeText(current.id, true);
    await resolveLast("ok");

    bus.push(userEnv("hi"));
    await advance();
    await resolveLast("ok");

    bus.push({ source: "timer_scheduler", event_name: "signals.batch", ts: NOW + 10 });
    await advance();
    await resolveLast("ok");

    bus.push({
      source: "focus_source",
      event_name: "focus.ended",
      ts: NOW + 20,
      payload: { planned_min: 25, elapsed_min: 1, ended_early: false },
    });
    await advance();
    await resolveLast("ok");

    expect(records).toEqual([record({ holds: [], outcome: "spoken" })]);
    d.stop();
  });

  it("records each member of a released turn that speaks, once", async () => {
    dndOn = true;
    const d = make();
    bus.push(scheduleCue("first", NOW));
    bus.push(scheduleCue("second", NOW + 1));
    await advance();
    dndOn = false;
    await advance();

    turnLog.setSpokeText(turnLog.current()!.id, true);
    await resolveLast("ok");

    expect(records).toEqual([
      record({
        event_name: "schedule.first",
        label: "first",
        due_at: NOW,
        holds: ["dnd"],
        outcome: "spoken",
      }),
      record({
        event_name: "schedule.second",
        label: "second",
        due_at: NOW + 1,
        holds: ["dnd"],
        outcome: "spoken",
      }),
    ]);
    d.stop();
  });

  it("expires withdrawn waiting entries", async () => {
    dndOn = true;
    const d = make();
    bus.push(scheduleCue("lunch"));
    await advance();

    d.withdrawWaiting(() => true);

    expect(records).toEqual([record({ holds: ["dnd"], outcome: "expired", reason: "withdrawn" })]);
    d.stop();
  });

  it("drops an arrival the guardrail refuses", async () => {
    const d = make({
      guardrails: createGuardrails(realGuardrailsConfig(), { now: () => Date.now() }),
    });
    bus.push(gestureCue(NOW));
    await advance();
    await resolveLast("ok");
    records.length = 0;

    bus.push(gestureCue(NOW + 1));
    await advance();

    expect(records).toEqual([
      record({
        event_name: "proactive.touch_chest",
        kind: "touch",
        label: "touch_chest",
        due_at: NOW + 1,
        holds: [],
        outcome: "dropped",
        reason: "guardrail_drop",
      }),
    ]);
    d.stop();
  });

  it("drops the addressed entry the chain has no room for", async () => {
    const d = make();
    bus.push(addressedEnv(NOW));
    await advance();
    await resolveLast("ok");
    records.length = 0;

    // A signals turn holds the slot without resetting the addressed chain.
    bus.push({ source: "timer_scheduler", event_name: "signals.batch", ts: NOW + 5 });
    await advance();
    bus.push(addressedEnv(NOW + 2));
    bus.push(addressedEnv(NOW + 3));
    await advance();

    await resolveLast("ok");

    expect(records).toEqual([
      record({
        event_name: "addressed.character",
        kind: "addressed",
        label: "Perlica",
        due_at: NOW + 3,
        holds: [],
        outcome: "dropped",
        reason: "addressed_cap",
      }),
    ]);
    d.stop();
  });

  it("drops an unspoken turn's members on cancel, and leaves none with keepWaiting", async () => {
    dndOn = true;
    const d = make();
    bus.push(scheduleCue("lunch"));
    await advance();
    dndOn = false;
    await advance();

    d.cancel();
    await advance();

    expect(records).toEqual([record({ holds: ["dnd"], outcome: "dropped", reason: "stopped" })]);

    records.length = 0;
    bus.push(scheduleCue("lunch", NOW + 10));
    await advance();
    d.cancel({ keepWaiting: true });
    await advance();

    expect(records).toEqual([]);
    d.stop();
  });

  it("keeps the turn running when the record append throws", async () => {
    const append = vi.fn(() => {
      throw new Error("disk full");
    });
    const d = make({
      candidates: createCandidateRecorder({ append, presetId: "yui", now: () => NOW }),
    });
    bus.push(scheduleCue("first", NOW));
    await advance();
    await resolveLast("ok");
    expect(append).toHaveBeenCalledOnce();

    bus.push(scheduleCue("second", NOW + 1));
    await advance();
    await resolveLast("ok");

    expect(backendCaller.call).toHaveBeenCalledTimes(2);
    expect(d.state()).toBe("running");
    d.stop();
  });

  it("records one line per member when ok resolves in the same task as cancel", async () => {
    dndOn = true;
    const d = make();
    bus.push(scheduleCue("first", NOW));
    bus.push(scheduleCue("second", NOW + 1));
    await advance();
    dndOn = false;
    await advance();

    callDeferred.at(-1)!.resolve("ok");
    d.cancel();
    await advance();

    expect(records).toEqual([
      record({
        event_name: "schedule.first",
        label: "first",
        due_at: NOW,
        holds: ["dnd"],
        outcome: "dropped",
        reason: "stopped",
      }),
      record({
        event_name: "schedule.second",
        label: "second",
        due_at: NOW + 1,
        holds: ["dnd"],
        outcome: "dropped",
        reason: "stopped",
      }),
    ]);
    d.stop();
  });

  it("records a member once when cancel lands between the ok and the finally", async () => {
    dndOn = true;
    let d: Dispatcher;
    d = make({ onTurnSpoken: () => queueMicrotask(() => d.cancel()) });
    bus.push(scheduleCue("lunch"));
    await advance();
    dndOn = false;
    await advance();

    turnLog.setSpokeText(turnLog.current()!.id, true);
    await resolveLast("ok");

    expect(records).toEqual([record({ holds: ["dnd"], outcome: "spoken" })]);
    d.stop();
  });

  it("records a member once when cancel lands between a failure and the finally", async () => {
    dndOn = true;
    let d: Dispatcher;
    d = make({ onTurnFailed: () => queueMicrotask(() => d.cancel()) });
    bus.push(scheduleCue("lunch"));
    await advance();
    dndOn = false;
    await advance();

    await resolveLast("network_drop");

    expect(records).toEqual([
      record({ holds: ["dnd"], outcome: "dropped", reason: "network_drop" }),
    ]);
    d.stop();
  });

  it("records a cut WebSocket turn's members as stopped when the call was not aborted", async () => {
    dndOn = true;
    const d = make();
    bus.push(scheduleCue("lunch"));
    await advance();
    dndOn = false;
    await advance();

    await resolveLast("superseded_by_user");

    expect(records).toEqual([record({ holds: ["dnd"], outcome: "dropped", reason: "stopped" })]);
    d.stop();
  });

  it("cuts a long candidate label by code point and omits an empty one", async () => {
    const d = make();
    bus.push(scheduleCue("long", NOW, { label: `${"a".repeat(79)}😀😀` }));
    await advance();
    await resolveLast("ok");

    bus.push(scheduleCue("empty", NOW + 1, { label: "" }));
    await advance();
    await resolveLast("ok");

    expect(records).toEqual([
      record({
        event_name: "schedule.long",
        label: `${"a".repeat(79)}😀`,
        due_at: NOW,
        outcome: "silent",
      }),
      {
        type: "candidate",
        ts: NOW,
        preset_id: "yui",
        event_name: "schedule.empty",
        kind: "schedule",
        due_at: NOW + 1,
        holds: [],
        outcome: "silent",
      },
    ]);
    d.stop();
  });

  it("records a hold first seen at a release pass after the arrival hold", async () => {
    let present = false;
    let holding = false;
    const d = make({
      isPresent: () => present,
      pacer: {
        isHolding: () => holding,
        noteTurnStart: () => {
          holding = true;
        },
      },
    });
    bus.push(scheduleCue("lunch"));
    await advance();
    holding = true;
    await advance();
    present = true;
    holding = false;
    await advance();

    await resolveLast("ok");

    expect(records).toEqual([record({ holds: ["away", "gap"], outcome: "silent" })]);
    d.stop();
  });

  it("drops an arrival refused as degraded", async () => {
    const d = make();
    for (let i = 0; i < 3; i++) {
      bus.push(userEnv(`turn${i}`));
      await advance();
      await resolveLast("network_drop");
    }
    expect(d.state()).toBe("degraded");

    bus.push(scheduleCue("lunch", NOW + 10));
    await advance();

    expect(records).toEqual([
      record({ due_at: NOW + 10, holds: [], outcome: "dropped", reason: "degraded_drop" }),
    ]);
    d.stop();
  });

  it("records a turn that already spoke as spoken when cancelled", async () => {
    dndOn = true;
    const d = make();
    bus.push(scheduleCue("lunch"));
    await advance();
    dndOn = false;
    await advance();
    turnLog.setSpokeText(turnLog.current()!.id, true);

    d.cancel();
    await advance();

    expect(records).toEqual([record({ holds: ["dnd"], outcome: "spoken" })]);
    d.stop();
  });

  it("records nothing when a lock-waiting turn is held by do-not-disturb, then records it once", async () => {
    const waiting: Array<{ signal: AbortSignal; grant: () => void }> = [];
    const turnGate = {
      acquire: (signal: AbortSignal) =>
        new Promise<void>((grant) => {
          waiting.push({ signal, grant });
          signal.addEventListener("abort", () => grant());
        }),
      release: vi.fn(),
    };
    const d = make({ turnGate });
    bus.push(scheduleCue("lunch"));
    await advance();
    dndOn = true;
    waiting[0]!.grant();
    await advance();

    expect(records).toEqual([]);

    dndOn = false;
    await advance();
    waiting[1]!.grant();
    await advance();
    await resolveLast("ok");

    expect(records).toEqual([record({ holds: ["dnd"], outcome: "silent" })]);
    d.stop();
  });

  it("records one line per member when a failure settles in the same task as cancel", async () => {
    dndOn = true;
    const d = make();
    bus.push(scheduleCue("first", NOW));
    bus.push(scheduleCue("second", NOW + 1));
    await advance();
    dndOn = false;
    await advance();

    callDeferred.at(-1)!.resolve("network_drop");
    d.cancel();
    await advance();

    expect(records).toEqual([
      record({
        event_name: "schedule.first",
        label: "first",
        due_at: NOW,
        holds: ["dnd"],
        outcome: "dropped",
        reason: "stopped",
      }),
      record({
        event_name: "schedule.second",
        label: "second",
        due_at: NOW + 1,
        holds: ["dnd"],
        outcome: "dropped",
        reason: "stopped",
      }),
    ]);
    d.stop();
  });

  it("records a cut WebSocket turn's members as spoken when the turn produced speech text", async () => {
    dndOn = true;
    const d = make();
    bus.push(scheduleCue("first", NOW));
    bus.push(scheduleCue("second", NOW + 1));
    await advance();
    dndOn = false;
    await advance();

    turnLog.setSpokeText(turnLog.current()!.id, true);
    await resolveLast("superseded_by_user");

    expect(records).toEqual([
      record({
        event_name: "schedule.first",
        label: "first",
        due_at: NOW,
        holds: ["dnd"],
        outcome: "spoken",
      }),
      record({
        event_name: "schedule.second",
        label: "second",
        due_at: NOW + 1,
        holds: ["dnd"],
        outcome: "spoken",
      }),
    ]);
    d.stop();
  });

  it("records an aborted cut's members once when the call then resolves superseded", async () => {
    dndOn = true;
    const d = make();
    bus.push(scheduleCue("lunch"));
    await advance();
    dndOn = false;
    await advance();

    d.cancel();
    await resolveLast("superseded_by_user");

    expect(records).toEqual([record({ holds: ["dnd"], outcome: "dropped", reason: "stopped" })]);
    d.stop();
  });
});

describe("dispatcher — a fall she started herself under do-not-disturb", () => {
  const fall = (byUser: boolean, ts = NOW): BusEnvelope => ({
    source: "os_event_watcher",
    event_name: "proactive.dropped",
    ts,
    payload: { cue_id: "dropped", label: "dropped from mid-air", by_user: byUser },
  });
  const debounced = (): Guardrails => {
    const base = permissiveGuardrailsConfig();
    return createGuardrails(
      { ...base, debounce_ms: { ...base.debounce_ms, os_event_watcher: 5000 } },
      { now: () => Date.now() },
    );
  };

  it("drops it without a call, a waiting entry, a record or a later replay, and leaves the debounce to the user's fall", async () => {
    dndOn = true;
    const d = make({ guardrails: debounced() });

    bus.push(fall(false));
    await advance();
    dndOn = false;
    await advance();

    expect(callDeferred).toHaveLength(0);
    expect(d.waiting()).toEqual([]);
    expect(records).toEqual([]);

    dndOn = true;
    bus.push(fall(true));
    await advance();
    expect(callDeferred).toHaveLength(1);

    bus.push(fall(true, NOW + 1));
    await advance();
    expect(callDeferred).toHaveLength(1);
    expect(records.map((r) => r.reason)).toEqual(["guardrail_drop"]);
    d.stop();
  });

  it("leaves it out of the sweep a user turn makes of the bus", async () => {
    dndOn = true;
    const d = make();

    bus.push(fall(false));
    bus.push({ ...userEnv("hi"), ts: NOW });
    await advance();

    expect(d.waiting()).toEqual([]);
    expect(records).toEqual([]);
    const trigger = (backendCaller.call as ReturnType<typeof vi.fn>).mock.calls[0]?.[0].trigger;
    expect(trigger.event_name).toBe("user.text_submitted");
    expect(trigger.payload?.waited).toBeUndefined();
    d.stop();
  });

  it("drops a self-started fall silently before degraded_drop while do-not-disturb is on", async () => {
    const d = make();
    for (let i = 0; i < 3; i += 1) {
      bus.push(scheduleCue(`s${i}`));
      await advance();
      await resolveLast("network_drop");
    }
    expect(d.state()).toBe("degraded");
    records.length = 0;

    dndOn = true;
    bus.push(fall(false));
    await advance();

    expect(records).toEqual([]);
    expect(d.recentDrops().some((drop) => drop.event_name === "proactive.dropped")).toBe(false);
    d.stop();
  });

  it("goes out as a turn once do-not-disturb is off", async () => {
    const d = make();

    bus.push(fall(false));
    await advance();

    expect(callDeferred).toHaveLength(1);
    d.stop();
  });
});
