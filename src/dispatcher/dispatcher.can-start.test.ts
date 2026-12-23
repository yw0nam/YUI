/**
 * dispatcher.can-start.test.ts — whether a turn for an envelope could start in this window's slot now.
 *
 * Scope: slot free, running (not booting or degraded), no Focus end or retry ahead, and no admission hold
 * (do-not-disturb, proactive gap, absence, hourly cap).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeekConfig } from "../config/validators/avatar/types";
import type { BackendCaller } from "./backend/backend-caller";
import { type BusEnvelope, createEventBus, type EventBus } from "./core/event-bus";
import { createGuardrails, type Guardrails, type GuardrailsConfig } from "./core/guardrails";
import { createDispatcher, type Dispatcher, type DispatcherDeps } from "./dispatcher";
import {
  createDefaultAddressedChain,
  type DeferredCall,
  makeDeferredBackendCaller,
  makeLogger,
  NOW,
  permissiveGuardrailsConfig,
} from "./test-helpers";
import { createTurnLog, type TurnLog } from "./turn/turn";

const PEEK_CONFIG: PeekConfig = {
  side_out_frac: 0.28,
  side_in_frac: 0.23,
  inset_frac: 0.12,
  mirror_side: "right",
};

let bus: EventBus;
let turnLog: TurnLog;
let callDeferred: DeferredCall[];
let backendCaller: BackendCaller;
let guardrails: Guardrails;
let dispatcher: Dispatcher;
let dndOn: boolean;
let present: boolean;
let speaking: boolean;

const cue = (): BusEnvelope => ({
  source: "timer_scheduler",
  event_name: "schedule.lunch",
  ts: NOW,
  payload: { cue_id: "lunch", label: "Lunch", time: "12:00" },
});
const focusEnded = (): BusEnvelope => ({
  source: "focus_source",
  event_name: "focus.ended",
  ts: NOW,
  payload: {
    planned_min: 25,
    elapsed_min: 25,
    ended_early: false,
    break_min: 5,
    cue_id: "focus_ended",
    label: "Focus",
  },
});
const tap = (ts: number): BusEnvelope => ({
  source: "os_event_watcher",
  event_name: "proactive.tap_bored",
  ts,
  dnd_override: false,
  payload: { cue_id: "tap_bored", label: "tap" },
});

function make(
  extra: Partial<DispatcherDeps> = {},
  guardrailsConfig: GuardrailsConfig = permissiveGuardrailsConfig(),
  start = true,
): Dispatcher {
  guardrails = createGuardrails(guardrailsConfig, { now: () => Date.now() });
  dispatcher = createDispatcher({
    bus,
    renderer: {
      applyDirective: vi.fn(),
      setPerchTarget: vi.fn(),
      setPeekTarget: vi.fn(),
      playMotion: vi.fn(() => null),
    } as never,
    backendCaller,
    guardrails,
    turnLog,
    hasOutstandingSpeech: () => speaking,
    addressedChain: createDefaultAddressedChain(),
    logger: makeLogger(),
    peekConfig: () => PEEK_CONFIG,
    isDndOn: () => dndOn,
    isPresent: () => present,
    ...extra,
  } as DispatcherDeps);
  if (start) dispatcher.start();
  return dispatcher;
}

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
});
afterEach(() => {
  dispatcher?.stop();
  vi.useRealTimers();
});

describe("dispatcher.canStart", () => {
  it("answers true when running with a free slot and no hold", () => {
    make();
    expect(dispatcher.canStart(cue())).toBe(true);
  });

  it("answers false before start and true once running", () => {
    make({}, permissiveGuardrailsConfig(), false);
    const before = dispatcher.canStart(cue());
    dispatcher.start();
    expect([before, dispatcher.canStart(cue())]).toEqual([false, true]);
  });

  it("answers false while a turn is in flight", async () => {
    make();
    expect(dispatcher.canStart(cue())).toBe(true);
    bus.push(cue());
    await vi.advanceTimersByTimeAsync(20);
    expect(callDeferred).toHaveLength(1);
    expect(dispatcher.canStart(cue())).toBe(false);
  });

  it("answers false while speech is still owed", () => {
    make();
    expect(dispatcher.canStart(cue())).toBe(true);
    speaking = true;
    expect(dispatcher.canStart(cue())).toBe(false);
  });

  it.each<[string, () => void]>([
    [
      "do-not-disturb",
      () => {
        dndOn = true;
      },
    ],
    [
      "absence",
      () => {
        present = false;
      },
    ],
    ["the proactive gap", () => {}],
  ])("answers false under %s", (_name, hold) => {
    const pacer = { isHolding: () => false, noteTurnStart: () => {} };
    make({ pacer });
    expect(dispatcher.canStart(cue())).toBe(true);
    hold();
    if (_name === "the proactive gap") pacer.isHolding = () => true;
    expect(dispatcher.canStart(cue())).toBe(false);
  });

  it("answers false once the hourly cap is spent", () => {
    const permissive = permissiveGuardrailsConfig();
    make({}, { ...permissive, rate_limit: { ...permissive.rate_limit, tier2_max: 1 } });
    expect(dispatcher.canStart(cue())).toBe(true);
    guardrails.spend(cue());
    expect(dispatcher.canStart(cue())).toBe(false);
  });

  it("answers false while a Focus end waits ahead", async () => {
    make();
    expect(dispatcher.canStart(cue())).toBe(true);
    speaking = true;
    bus.push(focusEnded());
    await vi.advanceTimersByTimeAsync(20);
    speaking = false;
    expect(dispatcher.canStart(cue())).toBe(false);
  });

  it("answers false while a Focus retry waits", async () => {
    make();
    expect(dispatcher.canStart(cue())).toBe(true);
    bus.push(focusEnded());
    await vi.advanceTimersByTimeAsync(20);
    callDeferred[0]!.resolve("network_drop");
    await vi.advanceTimersByTimeAsync(0);
    expect(dispatcher.canStart(cue())).toBe(false);
  });

  it("answers false while degraded", async () => {
    make();
    expect(dispatcher.canStart(cue())).toBe(true);
    for (let i = 0; i < 3; i++) {
      bus.push(tap(NOW + i));
      await vi.advanceTimersByTimeAsync(20);
      callDeferred[i]!.resolve("network_drop");
      await vi.advanceTimersByTimeAsync(20);
    }
    expect(dispatcher.state()).toBe("degraded");
    expect(dispatcher.canStart(cue())).toBe(false);
  });
});
