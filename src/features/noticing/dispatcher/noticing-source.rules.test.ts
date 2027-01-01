/** noticing-source.rules.test.ts — lull holds, no repeat, rest, missed Threads, urgent rows and the due idle cue. */

import { describe, expect, it, type Mock, vi } from "vitest";
import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { Lull } from "../../../dispatcher/core/lull";
import type { ActivityEntry, ActivityFacts } from "../../../io/activity/activity-client";
import type { DecisionAnswer, DecisionDecideInput } from "../../../io/decision/decision-client";
import type { OsEventListen, OsEventPayload } from "../../../io/window/tauri-listen";
import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";
import type { NoticingSettings } from "../../../settings/noticing/noticing-settings";
import { NOTICING_TIMING_DEFAULTS } from "../../../settings/noticing/noticing-timing-settings";
import type {
  SpeakingReason,
  SpeakingReasonsSettings,
} from "../../../settings/noticing/speaking-reasons-settings";
import { createNoticingSource, type NoticingSourceDeps } from "./noticing-source";

const T0 = new Date(2026, 11, 23, 15, 30).getTime();
const APPLIES = "Does the following describe the user's situation now?";
const IS_TRUE = "Is the following true?";
const CUE_QUESTION = "Would a word from her be welcome now?";

function row(id: string, over: Partial<SpeakingReason> = {}): SpeakingReason {
  return {
    id,
    label: id,
    applies: `${id} applies.`,
    skips: `${id} when not.`,
    does: "",
    timing: "now",
    readiness: "normal",
    enabled: true,
    ...over,
  };
}

function questionIds(input: DecisionDecideInput, text: string): string[] {
  const questions = input.questions ?? {};
  return Object.keys(questions).filter((id) => questions[id] === text);
}

function answerFor(
  input: DecisionDecideInput,
  picks: readonly { row: SpeakingReason; applies: number; skips?: number }[],
  inputTokens = 10,
): DecisionAnswer {
  const probabilities: Record<string, number> = {};
  for (const { row: item, applies, skips = 0 } of picks) {
    for (const id of questionIds(input, `${APPLIES} ${item.applies}`)) probabilities[id] = applies;
    if (item.skips.trim() !== "") {
      for (const id of questionIds(input, `${IS_TRUE} ${item.skips}`)) probabilities[id] = skips;
    }
  }
  return { probabilities, inputTokens };
}

function fakeLull() {
  let inLull = false;
  const listeners = new Set<() => void>();
  const lull: Lull = {
    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    idleTick: () => {},
    focusEnded: () => {},
    isInLull: () => inLull,
    dispose: () => {
      listeners.clear();
      inLull = false;
    },
  };
  return {
    lull,
    enter() {
      if (inLull) return;
      inLull = true;
      for (const cb of [...listeners]) cb();
    },
    leave() {
      inLull = false;
    },
  };
}

function fakeListen() {
  const handlers = new Set<(e: { payload: OsEventPayload }) => void>();
  const listen: OsEventListen = async (_event, handler) => {
    handlers.add(handler);
    return () => {
      handlers.delete(handler);
    };
  };
  return {
    listen,
    emit: (payload: OsEventPayload) => {
      for (const handler of [...handlers]) handler({ payload });
    },
  };
}

/** One macrotask turn: lets pending promise chains run when nothing is awaited. */
const macrotask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

type RulesDeps = NoticingSourceDeps & {
  lull: Lull;
  agentConnected: () => boolean;
  getWaitingThreadTitles: () => { id: string; title: string; updatedAt: number }[];
};

function make(over: Partial<RulesDeps> = {}) {
  let clock = T0;
  const pushed: BusEnvelope[] = [];
  const settings: NoticingSettings = {
    enabled: true,
    paused: false,
    sendConversation: false,
    sendWindowImage: false,
    provider: "google",
    address: { google: "", alibaba: "" },
    accepted: { google: true, alibaba: false },
  };
  let reasons: SpeakingReasonsSettings = { entries: [row("stuck")] };
  let healthValue: DecisionHealth = { kind: "ok" };
  const health = {
    get: () => healthValue,
    set: vi.fn((next: DecisionHealth) => {
      healthValue = next;
    }),
  };
  let connected = true;
  let waiting: { id: string; title: string; updatedAt: number }[] = [];
  const excluded = new Set<string>();
  const lull = fakeLull();
  const decide = vi.fn(async (input: DecisionDecideInput) =>
    answerFor(input, [{ row: row("stuck"), applies: 0.9 }]),
  );
  const recent = vi.fn(async (_minutes: number): Promise<ActivityEntry[]> => []);
  const similar = vi.fn(async (_title: string): Promise<ActivityEntry[]> => []);
  const facts = vi.fn(
    async (_app: string, _title: string): Promise<ActivityFacts> => ({
      worked_minutes: 0,
      days_seen: 0,
    }),
  );
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const listen = fakeListen();
  const chosenDecide = (over.decide ?? decide) as unknown as Mock & typeof decide;
  const chosenRecent = (over.recent ?? recent) as unknown as Mock & typeof recent;
  const chosenSimilar = (over.similar ?? similar) as unknown as Mock & typeof similar;
  const chosenFacts = (over.facts ?? facts) as unknown as Mock & typeof facts;
  const source = createNoticingSource({
    bus: {
      push: (env) => {
        pushed.push(env);
        return true;
      },
    },
    canStart: over.canStart ?? (() => true),
    decide: chosenDecide,
    now: () => clock,
    listen: listen.listen,
    settings: () => settings,
    reasons: () => reasons,
    health,
    isExcluded: (app) => app !== null && app !== undefined && excluded.has(app),
    presentMaxIdleMs: () => 180_000,
    recent: chosenRecent,
    similar: chosenSimilar,
    facts: chosenFacts,
    getWaitingThreadTitles: () => waiting,
    getConversation: () => undefined,
    getCardText: () => "",
    spendReason: vi.fn(),
    logger: log,
    lull: lull.lull,
    agentConnected: () => connected,
    capture: vi.fn(async () => ({ ok: false as const, reason: "window_capture_failed" as const })),
    timing: () => NOTICING_TIMING_DEFAULTS,
    ...over,
  });
  return {
    source,
    pushed,
    decide: chosenDecide,
    recent: chosenRecent,
    similar: chosenSimilar,
    log,
    health,
    lull,
    excluded,
    settings,
    emit: (app: string | null, title: string | null, idle = 500) =>
      listen.emit({
        event_name: "os_idle_tick",
        ts: clock,
        data: {
          os_idle_ms: idle,
          ...(app === null ? {} : { frontmost_app: app, frontmost_title: title }),
        },
      }),
    get now() {
      return clock;
    },
    set now(value: number) {
      clock = value;
    },
    get reasons() {
      return reasons;
    },
    set reasons(value: SpeakingReasonsSettings) {
      reasons = value;
    },
    get waiting() {
      return waiting;
    },
    set waiting(value: { id: string; title: string; updatedAt: number }[]) {
      waiting = value;
    },
    set connected(value: boolean) {
      connected = value;
    },
  };
}

function poke(h: ReturnType<typeof make>): void {
  const at = h.now;
  h.now = at - 30_000;
  h.emit("A", "Doc", 200_000);
  h.now = at - 20_000;
  h.emit("A", "Doc");
  h.now = at;
  h.emit("A", "Doc");
}

async function settle(h: ReturnType<typeof make>): Promise<void> {
  await h.source.start();
  h.emit("A", "Doc");
  h.now = T0 + 20_000;
  h.emit("A", "Doc");
  await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());
}

describe("noticing source — break reasons wait for a lull", () => {
  it("holds a break reason until the shared lull, not an idle tick or an app change", async () => {
    const late = row("late", { timing: "break" });
    const h = make({
      reasons: () => ({ entries: [late] }),
      decide: vi.fn(async (input: DecisionDecideInput) =>
        answerFor(input, [{ row: late, applies: 0.9 }]),
      ),
    });
    await settle(h);
    expect(h.decide).toHaveBeenCalledOnce();
    expect(h.pushed).toEqual([]);

    h.now += 30_000;
    h.emit("A", "Doc", 60_000);
    await macrotask();
    expect(h.pushed).toEqual([]);

    h.now += 5_000;
    h.emit("B", "Mail");
    await macrotask();
    expect(h.pushed).toEqual([]);

    h.lull.enter();
    await vi.waitFor(() => expect(h.pushed).toHaveLength(1));
    expect(h.pushed[0]!.payload?.reason).toBe("late");
  });

  it("drops a held break reason after 30 minutes with the present log line", async () => {
    const late = row("late", { timing: "break" });
    const h = make({
      reasons: () => ({ entries: [late] }),
      decide: vi.fn(async (input: DecisionDecideInput) =>
        answerFor(input, [{ row: late, applies: 0.9 }]),
      ),
    });
    await settle(h);

    h.now += 10 * 60_000;
    h.emit("A", "Doc");
    await macrotask();
    expect(h.log.warn).not.toHaveBeenCalledWith("reason_ended", expect.anything());

    h.now += 20 * 60_000;
    h.lull.enter();
    await macrotask();
    expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
      reason: "late",
      outcome: "dropped",
      why: "waited too long",
    });
    expect(h.pushed).toEqual([]);
  });

  it.each([
    ["turned off", (late: SpeakingReason) => [{ ...late, enabled: false }]],
    ["edited", (late: SpeakingReason) => [{ ...late, applies: "Edited applies." }]],
    ["removed", () => []],
  ] as const)("drops a held break reason at the lull when its row was %s", async (_name, entries) => {
    const late = row("late", { timing: "break" });
    const h = make({
      decide: vi.fn(async (input: DecisionDecideInput) =>
        answerFor(input, [{ row: late, applies: 0.9 }]),
      ),
    });
    h.reasons = { entries: [late] };
    await settle(h);

    h.reasons = { entries: entries(late) };
    h.lull.enter();
    await macrotask();
    expect(h.pushed).toEqual([]);
    expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
      reason: "late",
      outcome: "dropped",
      why: "row gone",
    });
  });
});

describe("noticing source — urgent rows", () => {
  it("asks only urgent rows while the proactive gap holds the rest", async () => {
    const urgent = row("urg", { timing: "urgent" });
    const normal = row("normal");
    const h = make({
      canStart: (env) => env.payload?.urgent === true,
      reasons: () => ({ entries: [urgent, normal] }),
      decide: vi.fn(async (input: DecisionDecideInput) =>
        answerFor(input, [
          { row: normal, applies: 0.95 },
          { row: urgent, applies: 0.8 },
        ]),
      ),
    });
    await settle(h);
    expect(h.decide).toHaveBeenCalledOnce();
    expect(h.pushed.map((e) => e.payload?.reason)).toEqual(["urg"]);
  });

  it("does not spend a moment asked only for urgent rows and asks the others when the gap ends", async () => {
    const urgent = row("urg", { timing: "urgent" });
    const normal = row("normal");
    let gap = true;
    const h = make({
      canStart: (env) => !gap || env.payload?.urgent === true,
      reasons: () => ({ entries: [urgent, normal] }),
      decide: vi.fn(async (input: DecisionDecideInput) =>
        answerFor(input, [
          { row: normal, applies: 0.95 },
          { row: urgent, applies: 0.8 },
        ]),
      ),
    });
    await settle(h);
    expect(h.decide).toHaveBeenCalledOnce();
    expect(h.pushed.map((e) => e.payload?.reason)).toEqual(["urg"]);

    h.now += 5_000;
    h.emit("A", "Doc");
    await macrotask();
    expect(h.decide).toHaveBeenCalledOnce();

    gap = false;
    h.emit("A", "Doc");
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledTimes(2));
    expect(
      Object.values(h.decide.mock.calls[1]![0].questions ?? {}).some((text) =>
        String(text).includes(normal.applies),
      ),
    ).toBe(true);
    expect(
      Object.values(h.decide.mock.calls[1]![0].questions ?? {}).some((text) =>
        String(text).includes(urgent.applies),
      ),
    ).toBe(false);
    expect(h.pushed.map((e) => e.payload?.reason)).toEqual(["urg", "normal"]);

    let otherGap = true;
    const other = make({
      canStart: (env) => !otherGap || env.payload?.urgent === true,
      reasons: () => ({ entries: [urgent, normal] }),
      decide: vi.fn(async (input: DecisionDecideInput) =>
        answerFor(input, [
          { row: normal, applies: 0.95 },
          { row: urgent, applies: 0.8 },
        ]),
      ),
    });
    await settle(other);
    otherGap = false;
    other.emit("B", "Mail");
    await macrotask();
    expect(other.decide).toHaveBeenCalledOnce();
    expect(other.pushed.map((e) => e.payload?.reason)).toEqual(["urg"]);
  });

  it("asks urgent rows again after an abort, and not after a failed request", async () => {
    const urgent = row("urg", { timing: "urgent" });
    let signalFirst: AbortSignal | undefined;
    const decide = vi.fn(
      (input: DecisionDecideInput, signal?: AbortSignal): Promise<DecisionAnswer> => {
        if (decide.mock.calls.length === 1) {
          signalFirst = signal;
          return new Promise<DecisionAnswer>(() => {});
        }
        return Promise.resolve(answerFor(input, [{ row: urgent, applies: 0.8 }]));
      },
    );
    const h = make({
      canStart: (env) => env.payload?.urgent === true,
      reasons: () => ({ entries: [urgent] }),
      decide: decide as never,
    });
    await settle(h);
    expect(decide).toHaveBeenCalledOnce();

    h.source.connectionChanged();
    expect(signalFirst?.aborted).toBe(true);
    h.emit("A", "Doc");
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(h.pushed.map((env) => env.payload?.reason)).toEqual(["urg"]);

    const failedDecide = vi.fn(async (): Promise<DecisionAnswer> => {
      throw new Error("network");
    });
    const failed = make({
      canStart: (env) => env.payload?.urgent === true,
      reasons: () => ({ entries: [urgent] }),
      decide: failedDecide as never,
    });
    await settle(failed);
    expect(failedDecide).toHaveBeenCalledOnce();
    failed.emit("A", "Doc");
    await macrotask();
    expect(failedDecide).toHaveBeenCalledOnce();
  });

  it("reads no record and asks nothing when no urgent row applies during the gap", async () => {
    const missed = row("missed", { timing: "urgent" });
    const normal = row("normal");
    const h = make({
      canStart: (env) => env.payload?.urgent === true,
      reasons: () => ({ entries: [missed, normal] }),
      decide: vi.fn(async (input: DecisionDecideInput) =>
        answerFor(input, [{ row: missed, applies: 0.9 }]),
      ),
    });
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await macrotask();
    expect(h.decide).not.toHaveBeenCalled();
    expect(h.recent).not.toHaveBeenCalled();
  });

  it("prefers an urgent row over a higher-probability row", async () => {
    const urgent = row("urg", { timing: "urgent" });
    const normal = row("normal");
    const h = make({
      reasons: () => ({ entries: [urgent, normal] }),
      decide: vi.fn(async (input: DecisionDecideInput) =>
        answerFor(input, [
          { row: normal, applies: 0.99 },
          { row: urgent, applies: 0.8 },
        ]),
      ),
    });
    await settle(h);
    expect(h.pushed.map((e) => e.payload?.reason)).toEqual(["urg"]);
  });

  it("carries what she does and the urgent mark in the noticed payload", async () => {
    const urgent = row("urg", { timing: "urgent", does: "Check the alert." });
    const h = make({
      reasons: () => ({ entries: [urgent] }),
      decide: vi.fn(async (input: DecisionDecideInput) =>
        answerFor(input, [{ row: urgent, applies: 0.8 }]),
      ),
    });
    await settle(h);
    expect(h.pushed[0]!.payload).toMatchObject({
      reason: "urg",
      does: "Check the alert.",
      urgent: true,
    });
  });
});

describe("noticing source — rest, no repeat and missed Threads", () => {
  it("does not ask a rested row and logs reason_rested once a local day", async () => {
    const rested = row("rested", { rest_until: "2099-12-31" });
    const h = make({
      reasons: () => ({ entries: [row("stuck"), rested] }),
    });
    await settle(h);
    expect(h.decide).toHaveBeenCalledOnce();
    const questions = h.decide.mock.calls[0]![0].questions ?? {};
    expect(Object.values(questions).some((text) => String(text).includes(rested.applies))).toBe(
      false,
    );
    expect(h.log.warn).toHaveBeenCalledWith("reason_rested", { reason: "rested" });

    h.now += 5_000;
    poke(h);
    await macrotask();
    const restLogs = h.log.warn.mock.calls.filter(([event]) => event === "reason_rested");
    expect(restLogs).toHaveLength(1);
  });

  it("logs reason_rested again on the next local day", async () => {
    const rested = row("rested", { rest_until: "2099-12-31" });
    const h = make({ reasons: () => ({ entries: [row("stuck"), rested] }) });
    await settle(h);
    const count = () => h.log.warn.mock.calls.filter(([event]) => event === "reason_rested").length;
    expect(count()).toBe(1);

    h.now += 24 * 60 * 60_000;
    poke(h);
    await macrotask();
    expect(count()).toBe(2);
  });

  it.each([
    ["silent", false],
    ["spoken", true],
  ] as const)("does not ask the same row and window again after a %s turn", async (_name, spokeText) => {
    const h = make();
    await settle(h);
    expect(h.decide).toHaveBeenCalledOnce();
    expect(h.pushed).toHaveLength(1);

    h.source.onTurnSpoken(h.pushed[0]!, spokeText);
    h.now += 5_000;
    poke(h);
    await macrotask();
    expect(h.decide).toHaveBeenCalledOnce();
    expect(h.pushed).toHaveLength(1);
  });

  it("speaks about the same window again on the next day", async () => {
    const h = make();
    await settle(h);
    expect(h.decide).toHaveBeenCalledOnce();
    expect(h.pushed).toHaveLength(1);

    h.source.onTurnSpoken(h.pushed[0]!, true);
    h.now = T0 + 24 * 60 * 60_000;
    poke(h);
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledTimes(2));
  });

  it("stays quiet about a window title that differs only by its numbering", async () => {
    const h = make();
    await h.source.start();
    h.emit("A", " (2) Error ");
    h.now = T0 + 20_000;
    h.emit("A", " (2) Error ");
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());
    h.source.onTurnSpoken(h.pushed[0]!, true);

    h.now = T0 + 40_000;
    h.emit("A", "Error");
    h.now = T0 + 60_000;
    h.emit("A", "Error");
    await macrotask();
    expect(h.decide).toHaveBeenCalledOnce();
  });

  it("does not ask a break reason again in another window the same day", async () => {
    const late = row("late", { timing: "break" });
    const h = make({
      reasons: () => ({ entries: [late] }),
      decide: vi.fn(async (input: DecisionDecideInput) =>
        answerFor(input, [{ row: late, applies: 0.9 }]),
      ),
    });
    await settle(h);
    expect(h.pushed).toEqual([]);
    h.lull.enter();
    await vi.waitFor(() => expect(h.pushed).toHaveLength(1));
    h.source.onTurnSpoken(h.pushed[0]!, true);

    h.lull.leave();
    h.now += 30_000;
    h.emit("B", "Mail");
    h.now += 20_000;
    h.emit("B", "Mail");
    await macrotask();
    h.lull.enter();
    await macrotask();
    expect(h.decide).toHaveBeenCalledOnce();
    expect(h.pushed).toHaveLength(1);
  });

  it("speaks again about the same window after the record is deleted", async () => {
    const h = make();
    await settle(h);
    h.source.onTurnSpoken(h.pushed[0]!, true);
    h.now += 5_000;
    h.source.activityDeleted();
    h.now += 5_000;
    poke(h);
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledTimes(2));
  });

  it.each([
    [
      "pauses",
      (h: ReturnType<typeof make>) => {
        h.settings.paused = true;
        h.source.settingsChanged();
        h.settings.paused = false;
      },
    ],
    [
      "turns off",
      (h: ReturnType<typeof make>) => {
        h.settings.enabled = false;
        h.source.settingsChanged();
        h.settings.enabled = true;
      },
    ],
  ] as const)("drops a held reason when remembering %s", async (_name, toggle) => {
    const late = row("late", { timing: "break" });
    const h = make({
      reasons: () => ({ entries: [late] }),
      decide: vi.fn(async (input: DecisionDecideInput) =>
        answerFor(input, [{ row: late, applies: 0.9 }]),
      ),
    });
    await settle(h);
    expect(h.pushed).toEqual([]);
    toggle(h);
    h.lull.enter();
    await macrotask();
    expect(h.pushed).toEqual([]);
  });

  it("logs and spends every reason in a finished trigger, waited ones included", async () => {
    const top = row("top", { once: true });
    const once1 = row("once1", { once: true });
    const once2 = row("once2", { once: true });
    const spend = vi.fn();
    const h = make({
      reasons: () => ({ entries: [top, once1, once2] }),
      spendReason: spend,
    });
    const noticed = (reason: string, extra: Record<string, unknown> = {}): BusEnvelope => ({
      source: "noticing",
      event_name: "proactive.noticed",
      ts: T0,
      payload: { reason, window: { app: "A", title: "Doc" }, ...extra },
    });
    h.source.onTurnSpoken(noticed("top", { waited: [noticed("once1"), noticed("once2")] }), true);
    expect(spend.mock.calls.map(([id]) => id)).toEqual(["top", "once1", "once2"]);
    for (const reason of ["top", "once1", "once2"]) {
      expect(h.log.warn).toHaveBeenCalledWith("reason_ended", { reason, outcome: "spoken" });
    }

    await h.source.start();
    poke(h);
    await macrotask();
    expect(h.decide).not.toHaveBeenCalled();
  });

  it("lists only waiting Threads she has not spoken about in a missed turn, and asks again after the last changes", async () => {
    const missed = row("missed");
    const h = make({
      reasons: () => ({ entries: [missed] }),
      decide: vi.fn(async (input: DecisionDecideInput) =>
        answerFor(input, [{ row: missed, applies: 0.9 }]),
      ),
    });
    h.waiting = [{ id: "t1", title: "Thread one", updatedAt: 100 }];
    await settle(h);
    expect(h.decide).toHaveBeenCalledOnce();
    const waitingOf = (call: number): unknown =>
      (h.decide.mock.calls[call]![0].state as Record<string, unknown>).waiting_threads;
    expect(waitingOf(0)).toEqual(["Thread one"]);
    expect(h.pushed).toHaveLength(1);

    h.source.onTurnSpoken(h.pushed[0]!, false);
    const moveTo = async (app: string, title: string): Promise<void> => {
      h.now += 30_000;
      h.emit(app, title);
      h.now += 20_000;
      h.emit(app, title);
      await macrotask();
    };
    h.waiting = [
      { id: "t1", title: "Thread one", updatedAt: 100 },
      { id: "t2", title: "Thread two", updatedAt: 200 },
    ];
    await moveTo("B", "Mail");
    expect(h.decide).toHaveBeenCalledTimes(2);
    expect(waitingOf(1)).toEqual(["Thread one", "Thread two"]);

    h.source.onTurnSpoken(h.pushed[1]!, true);
    await moveTo("C", "Cal");
    expect(h.decide).toHaveBeenCalledTimes(2);

    const third = { id: "t3", title: "Thread three", updatedAt: 300 };
    h.waiting = [...h.waiting, third];
    await moveTo("D", "Doc");
    expect(h.decide).toHaveBeenCalledTimes(3);
    expect(waitingOf(2)).toEqual(["Thread three"]);

    h.waiting = [{ id: "t1", title: "Thread one", updatedAt: 200 }, third];
    await moveTo("E", "Ext");
    expect(h.decide).toHaveBeenCalledTimes(4);
    expect(waitingOf(3)).toEqual(["Thread one", "Thread three"]);
  });
});

describe("noticing source — excluded window and the due idle cue", () => {
  it("does not ask about a window whose app is excluded before the request is built", async () => {
    const h = make();
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    h.excluded.add("A");
    await h.source.start();
    poke(h);
    await macrotask();
    expect(h.decide).not.toHaveBeenCalled();
    expect(h.pushed).toEqual([]);
  });

  it("asks the due idle cue question in place of the reasons and sends that cue at the answer time", async () => {
    const decide = vi.fn(async (input: DecisionDecideInput): Promise<DecisionAnswer> => {
      const [id] = questionIds(input, CUE_QUESTION);
      h.now = T0 + 7_000;
      return { probabilities: id === undefined ? {} : { [id]: 0.75 }, inputTokens: 5 };
    });
    const h = make({ decide: decide as never });
    await h.source.start();
    h.emit("A", "Doc");
    h.source.quiet({
      id: "check_in",
      label: "Check in",
      context: "Take a break",
      gap_ms: 1_800_000,
    });
    await vi.waitFor(() => expect(h.pushed).toHaveLength(1));

    expect(decide).toHaveBeenCalledOnce();
    expect(Object.values(decide.mock.calls[0]![0].questions ?? {})).toEqual([CUE_QUESTION]);
    expect(h.pushed[0]).toMatchObject({
      source: "timer_scheduler",
      event_name: "proactive.check_in",
      ts: T0 + 7_000,
      payload: {
        cue_id: "check_in",
        label: "Check in",
        context: "Take a break",
        gap_ms: 1_800_000,
      },
    });
  });

  it("logs a sent due idle cue as welcome and an unsent one as none", async () => {
    const decide = (probability: number) =>
      vi.fn(async (input: DecisionDecideInput): Promise<DecisionAnswer> => {
        const [id] = questionIds(input, CUE_QUESTION);
        return { probabilities: id === undefined ? {} : { [id]: probability }, inputTokens: 5 };
      });
    const sent = make({ decide: decide(0.75) as never });
    await sent.source.start();
    sent.emit("A", "Doc");
    sent.source.quiet({ id: "check_in", label: "Check in", context: "", gap_ms: 1_000 });
    await vi.waitFor(() => expect(sent.decide).toHaveBeenCalledOnce());
    expect(sent.log.warn).toHaveBeenCalledWith("decision", {
      moment: "quiet",
      reason: "welcome",
      probability: 0.75,
      tokens: 5,
      ms: 0,
      asked: 1,
    });

    const held = make({ decide: decide(0.74) as never });
    await held.source.start();
    held.emit("A", "Doc");
    held.source.quiet({ id: "check_in", label: "Check in", context: "", gap_ms: 1_000 });
    await vi.waitFor(() => expect(held.decide).toHaveBeenCalledOnce());
    expect(held.log.warn).toHaveBeenCalledWith("decision", {
      moment: "quiet",
      reason: "none",
      probability: 0.74,
      tokens: 5,
      ms: 0,
      asked: 1,
    });
  });

  it("asks a due idle cue with no enabled reason, and sends nothing under 0.75 or on a failure", async () => {
    const low = vi.fn(async (input: DecisionDecideInput): Promise<DecisionAnswer> => {
      const [id] = questionIds(input, CUE_QUESTION);
      return { probabilities: id === undefined ? {} : { [id]: 0.74 }, inputTokens: 5 };
    });
    const h = make({ decide: low as never, reasons: () => ({ entries: [] }) });
    await h.source.start();
    h.emit("A", "Doc");
    h.source.quiet({ id: "check_in", label: "Check in", context: "", gap_ms: 1_000 });
    await vi.waitFor(() => expect(low).toHaveBeenCalledOnce());
    await macrotask();
    expect(h.pushed).toEqual([]);

    const fail = vi.fn(async () => Promise.reject(new Error("down")));
    const failed = make({ decide: fail as never });
    await failed.source.start();
    failed.emit("A", "Doc");
    failed.source.quiet({ id: "check_in", label: "Check in", context: "", gap_ms: 1_000 });
    await vi.waitFor(() => expect(fail).toHaveBeenCalledOnce());
    await macrotask();
    expect(failed.pushed).toEqual([]);
  });
});
