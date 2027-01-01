/**
 * noticing-source.test.ts — the noticing source's decisions and envelopes over ticks and a quiet
 * cue, with a fake bus, clock and decision client.
 */

import { afterEach, describe, expect, it, type Mock, vi } from "vitest";
import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { ActivityEntry } from "../../../io/activity/activity-client";
import type { DecisionAnswer, DecisionDecideInput } from "../../../io/decision/decision-client";
import type { ScreenCaptureResult } from "../../../io/window/capture/screenshot-context";
import type { OsEventListen, OsEventPayload } from "../../../io/window/tauri-listen";
import type { Logger } from "../../../logger";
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
const STUCK: SpeakingReason = {
  id: "stuck",
  label: "Stuck",
  applies: "The same error comes back.",
  skips: "You compare two files.",
  does: "",
  timing: "now",
  readiness: "normal",
  enabled: true,
};

function questionIds(input: DecisionDecideInput, text: string): string[] {
  const questions = input.questions ?? {};
  return Object.keys(questions).filter((id) => questions[id] === text);
}

function answerFor(
  input: DecisionDecideInput,
  picks: readonly (readonly [SpeakingReason, number])[],
  inputTokens = 20,
): DecisionAnswer {
  const probabilities: Record<string, number> = {};
  for (const [item, probability] of picks) {
    for (const id of questionIds(input, `${APPLIES} ${item.applies}`)) {
      probabilities[id] = probability;
    }
    if (item.skips.trim() !== "") {
      for (const id of questionIds(input, `${IS_TRUE} ${item.skips}`)) probabilities[id] = 0;
    }
  }
  return { probabilities, inputTokens };
}

function stuckAnswer(input: DecisionDecideInput): DecisionAnswer {
  return answerFor(input, [[STUCK, 0.9]]);
}

const NOTICE_ENV = (ts: number, reason = "stuck"): BusEnvelope => ({
  source: "noticing",
  event_name: "proactive.noticed",
  ts,
  payload: {
    reason,
    label: "Stuck",
    applies: "The same error comes back.",
    moment: "settle",
    window: { app: "A", title: "Doc" },
  },
});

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

function fakeLull() {
  let inLull = false;
  const listeners = new Set<() => void>();
  return {
    lull: {
      subscribe(cb: () => void) {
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
    },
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

function logger(): Logger & { warn: ReturnType<typeof vi.fn> } {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never;
}

/** One macrotask turn: lets pending promise chains run when nothing is awaited. */
const macrotask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Starts a settle moment on the current window at the current clock. */
function poke(h: ReturnType<typeof make>): void {
  const at = h.now;
  const { app, title } = h.window;
  h.now = at - 30_000;
  h.emit(app, title, 200_000);
  h.now = at - 20_000;
  h.emit(app, title);
  h.now = at;
  h.emit(app, title);
}

function make(over: Partial<NoticingSourceDeps> = {}) {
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
  let reasons: SpeakingReasonsSettings = { entries: [STUCK] };
  const connection = { provider: "google", key: "key-1" };
  let healthValue: DecisionHealth = { kind: "ok" };
  const lull = fakeLull();
  const health = {
    get: () => healthValue,
    set: vi.fn((next: DecisionHealth) => {
      healthValue =
        next.kind === "used_up" && next.resetsAt === undefined && next.usedUpAt === undefined
          ? { ...next, usedUpAt: new Date(clock).toISOString() }
          : next;
    }),
  };
  let canStartValue = true;
  const decide = vi.fn(async (input: DecisionDecideInput, _signal?: AbortSignal) =>
    stuckAnswer(input),
  );
  const recent = vi.fn(async (_minutes: number): Promise<ActivityEntry[]> => []);
  const similar = vi.fn(async (_title: string): Promise<ActivityEntry[]> => []);
  const facts = vi.fn(async (_app: string, _title: string) => ({
    worked_minutes: 0,
    days_seen: 0,
  }));
  const log = logger();
  const listen = fakeListen();
  const excluded = new Set<string>();
  const capture = vi.fn(
    async (): Promise<ScreenCaptureResult> => ({ ok: false, reason: "window_capture_failed" }),
  );
  const chosenDecide = (over.decide ?? decide) as unknown as Mock & typeof decide;
  const chosenRecent = (over.recent ?? recent) as unknown as Mock & typeof recent;
  const chosenSimilar = (over.similar ?? similar) as unknown as Mock & typeof similar;
  const chosenFacts = (over.facts ?? facts) as unknown as Mock & typeof facts;
  const chosenLog = (over.logger ?? log) as typeof log;
  const spendReason = (over.spendReason ?? vi.fn()) as unknown as Mock & ((id: string) => void);
  let nextSeqId = 1;
  const source = createNoticingSource({
    bus: {
      push: (env) => {
        env.seq_id = nextSeqId++;
        pushed.push(env);
        return true;
      },
    },
    canStart: () => canStartValue,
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
    getWaitingThreadTitles: () => [],
    getConversation: () => undefined,
    getCardText: () => "",
    spendReason,
    logger: chosenLog,
    lull: lull.lull,
    agentConnected: () => true,
    capture,
    timing: () => NOTICING_TIMING_DEFAULTS,
    ...over,
  });
  let lastWindow = { app: "A", title: "Doc" };
  const emit = (app: string | null, title: string | null, idle = 500) => {
    if (app !== null) lastWindow = { app, title: title ?? "" };
    listen.emit({
      event_name: "os_idle_tick",
      ts: clock,
      data: {
        os_idle_ms: idle,
        ...(app === null ? {} : { frontmost_app: app, frontmost_title: title }),
      },
    });
  };
  return {
    source,
    pushed,
    decide: chosenDecide as unknown as Mock & typeof decide,
    recent: chosenRecent as unknown as Mock & typeof recent,
    similar: chosenSimilar as unknown as Mock & typeof similar,
    facts: chosenFacts as unknown as Mock & typeof facts,
    health,
    log: chosenLog,
    spendReason,
    settings,
    connection,
    excluded,
    lull,
    emit,
    get window() {
      return lastWindow;
    },
    get now() {
      return clock;
    },
    set now(value: number) {
      clock = value;
    },
    get canStart() {
      return canStartValue;
    },
    set canStart(value: boolean) {
      canStartValue = value;
    },
    get reasons() {
      return reasons;
    },
    set reasons(value: SpeakingReasonsSettings) {
      reasons = value;
    },
  };
}

describe("noticing source — the decision gate", () => {
  it("holds a moment while the slot is held and asks once when the hold ends with the current state", async () => {
    const h = make();
    await h.source.start();
    h.canStart = false;
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await macrotask();
    expect(h.decide).not.toHaveBeenCalled();

    poke(h);
    await macrotask();
    expect(h.decide).not.toHaveBeenCalled();

    h.canStart = true;
    h.recent.mockResolvedValue([{ ts: h.now, type: "app_change", app: "B", title: "Mail" }]);
    h.now = T0 + 30_000;
    h.emit("B", "Mail");
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());

    expect((h.decide.mock.calls[0]![0].state as { window_now: unknown }).window_now).toEqual({
      app: "B",
      title: "Mail",
    });
    expect(h.pushed).toHaveLength(1);
    expect(h.pushed[0]!.event_name).toBe("proactive.noticed");
    expect(h.pushed[0]!.payload).toMatchObject({
      reason: "stuck",
      label: "Stuck",
      applies: "The same error comes back.",
      window: { app: "B", title: "Mail" },
    });
  });

  it.each([
    [
      "the moment",
      (
        h: ReturnType<typeof make>,
        cue: { id: string; label: string; context: string; gap_ms: number },
      ) => {
        h.now = T0 + 20_000;
        h.emit("A", "Doc");
        h.source.quiet(cue);
      },
    ],
    [
      "the cue",
      (
        h: ReturnType<typeof make>,
        cue: { id: string; label: string; context: string; gap_ms: number },
      ) => {
        h.source.quiet(cue);
        h.now = T0 + 20_000;
        h.emit("A", "Doc");
      },
    ],
  ] as const)("keeps a moment and an idle cue in their own slots and asks the moment first when %s arrives first", async (_first, arrive) => {
    const CUE_QUESTION = "Would a word from her be welcome now?";
    const decide = vi.fn(async (input: DecisionDecideInput): Promise<DecisionAnswer> => {
      if (Object.values(input.questions ?? {}).includes(CUE_QUESTION)) {
        const [id] = questionIds(input, CUE_QUESTION);
        return { probabilities: id === undefined ? {} : { [id]: 0.75 }, inputTokens: 5 };
      }
      return stuckAnswer(input);
    });
    const h = make({ decide });
    await h.source.start();
    h.canStart = false;
    h.emit("A", "Doc");
    arrive(h, { id: "check_in", label: "Check in", context: "", gap_ms: 1_000 });
    expect(decide).not.toHaveBeenCalled();

    h.canStart = true;
    h.emit("A", "Doc");
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));

    expect(
      decide.mock.calls.map(([input]) =>
        Object.values(input.questions ?? {}).includes(CUE_QUESTION) ? "quiet" : "settle",
      ),
    ).toEqual(["settle", "quiet"]);
    expect(h.pushed.map((env) => env.event_name)).toEqual([
      "proactive.noticed",
      "proactive.check_in",
    ]);
  });

  it("discards an answer that arrives after a hold began and asks again with the new state", async () => {
    let release!: (answer: DecisionAnswer) => void;
    let first = true;
    let firstInput!: DecisionDecideInput;
    const decide = vi.fn(
      (input: DecisionDecideInput, _signal?: AbortSignal): Promise<DecisionAnswer> => {
        if (first) {
          first = false;
          firstInput = input;
          return new Promise<DecisionAnswer>((resolve) => {
            release = resolve;
          });
        }
        return Promise.resolve(stuckAnswer(input));
      },
    );
    const h = make({ decide });
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await vi.waitFor(() => expect(decide).toHaveBeenCalledOnce());

    h.canStart = false;
    release(answerFor(firstInput, [[STUCK, 0.9]]));
    await macrotask();
    expect(h.pushed).toEqual([]);

    h.canStart = true;
    h.recent.mockResolvedValue([
      { ts: h.now + 10_000, type: "app_change", app: "B", title: "Mail" },
    ]);
    h.now = T0 + 30_000;
    h.emit("B", "Mail");
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));

    expect((decide.mock.calls[1]![0].state as { window_now: unknown }).window_now).toEqual({
      app: "B",
      title: "Mail",
    });
    expect(h.pushed).toHaveLength(1);
  });

  it.each([
    [
      "paused",
      (h: ReturnType<typeof make>) => {
        h.settings.paused = true;
        h.source.settingsChanged();
      },
    ],
    [
      "turned off",
      (h: ReturnType<typeof make>) => {
        h.settings.enabled = false;
        h.source.settingsChanged();
      },
    ],
  ] as const)("aborts the request when %s", async (_name, abort) => {
    const signals: AbortSignal[] = [];
    const decide = vi.fn((_input: DecisionDecideInput, signal?: AbortSignal) => {
      signals.push(signal!);
      return new Promise<DecisionAnswer>((_resolve, reject) => {
        signal!.addEventListener("abort", () => reject(new Error("aborted")));
      });
    });
    const h = make({ decide });
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await vi.waitFor(() => expect(decide).toHaveBeenCalledOnce());

    abort(h);
    await macrotask();
    expect(signals[0]!.aborted).toBe(true);
    expect(h.pushed).toEqual([]);
  });

  it("lets two pet windows each decide once about the same moment", async () => {
    const shared = fakeListen();
    const decide = vi.fn(async (input: DecisionDecideInput) => stuckAnswer(input));
    const sources = [
      make({ decide, listen: shared.listen }),
      make({ decide, listen: shared.listen }),
    ];
    for (const h of sources) await h.source.start();
    shared.emit({
      event_name: "os_idle_tick",
      ts: T0,
      data: { os_idle_ms: 500, frontmost_app: "A", frontmost_title: "Doc" },
    });
    for (const h of sources) h.now = T0 + 20_000;
    shared.emit({
      event_name: "os_idle_tick",
      ts: T0 + 20_000,
      data: { os_idle_ms: 500, frontmost_app: "A", frontmost_title: "Doc" },
    });
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));

    for (const h of sources) expect(h.pushed).toHaveLength(1);
  });
});

describe("noticing source — active and taking over", () => {
  it("takes over only while active and the decision model can be asked, reading without writing", async () => {
    const resetsAt = new Date(T0 + 3_600_000).toISOString();
    const h = make();
    await h.source.start();
    expect([h.source.active(), h.source.takesOver()]).toEqual([true, true]);

    h.settings.paused = true;
    expect([h.source.active(), h.source.takesOver()]).toEqual([false, false]);
    h.settings.paused = false;

    h.health.set({ kind: "refused" });
    const writes = h.health.set.mock.calls.length;
    expect([h.source.active(), h.source.takesOver()]).toEqual([true, false]);
    expect(h.health.set.mock.calls.length).toBe(writes);

    h.health.set({ kind: "unreachable" });
    expect(h.source.takesOver()).toBe(true);

    h.health.set({ kind: "used_up", resetsAt });
    expect(h.source.takesOver()).toBe(false);
    h.now = T0 + 3_600_000;
    expect(h.source.takesOver()).toBe(true);
    expect(h.health.set.mock.calls.length).toBe(writes + 2);
  });

  it("does not take over while no speaking reason is enabled", async () => {
    const h = make();
    h.reasons = { entries: [{ ...STUCK, enabled: false }] };
    await h.source.start();

    expect([h.source.active(), h.source.takesOver()]).toEqual([true, false]);
  });

  it("takes over only while her agent is connected, and asks nothing while it is not", async () => {
    let connected = false;
    const h = make({ agentConnected: () => connected } as never);
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();

    expect(h.source.takesOver()).toBe(false);
    poke(h);
    await macrotask();
    expect(h.decide).not.toHaveBeenCalled();

    connected = true;
    expect(h.source.takesOver()).toBe(true);
  });
});

describe("noticing source — the moments", () => {
  it.each([
    ["the default settle time", 20_000],
    ["a 30-second settle time", 30_000],
  ] as const)("reports a settled window once after %s", async (_name, settleMs) => {
    const h = make({ timing: () => ({ ...NOTICING_TIMING_DEFAULTS, settle_ms: settleMs }) });
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + settleMs - 1_000;
    h.emit("A", "Doc");
    await macrotask();
    expect(h.decide).not.toHaveBeenCalled();

    h.now = T0 + settleMs;
    h.emit("A", "Doc");
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());
    expect(h.pushed[0]!.payload?.moment).toBe("settle");

    h.now = T0 + settleMs + 5_000;
    h.emit("A", "Doc");
    await macrotask();
    expect(h.decide).toHaveBeenCalledOnce();
  });

  it.each([
    ["the default away time", 300_000],
    ["a one-minute away time", 60_000],
  ] as const)("reports coming back after at least %s away", async (_name, awayMs) => {
    const h = make({ timing: () => ({ ...NOTICING_TIMING_DEFAULTS, away_ms: awayMs }) });
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 10_000;
    h.emit("A", "Doc", 200_000);
    h.now = T0 + 10_000 + awayMs;
    h.emit("A", "Doc", 500);
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());

    expect(h.pushed[0]!.payload?.moment).toBe("came_back");
  });

  it.each([
    ["the default away time", 300_000],
    ["a one-minute away time", 60_000],
  ] as const)("does not report coming back before %s away", async (_name, awayMs) => {
    const h = make({ timing: () => ({ ...NOTICING_TIMING_DEFAULTS, away_ms: awayMs }) });
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 1_000;
    h.emit("A", "Doc", 200_000);
    h.now = T0 + 1_000 + awayMs - 1_000;
    h.emit("A", "Doc", 500);
    await macrotask();

    expect(h.decide).not.toHaveBeenCalled();
  });

  it("settles a window only while the user is present", async () => {
    const h = make();
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc", 200_000);
    await macrotask();
    expect(h.decide).not.toHaveBeenCalled();

    h.now = T0 + 40_000;
    h.emit("A", "Doc");
    h.now = T0 + 60_000;
    h.emit("A", "Doc");
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());
  });
});

describe("noticing source — the state and question", () => {
  it("sends the state with the caps and the user's row texts as they are", async () => {
    const now = T0;
    const rows: SpeakingReason[] = [
      {
        id: "again",
        label: "다시 찾는 중",
        applies: "문서를 다시 찾고 있을 때",
        skips: "처음 보는 페이지를 볼 때",
        does: "",
        timing: "now",
        readiness: "normal",
        enabled: true,
      },
      { ...STUCK, id: "off", enabled: false },
    ];
    const recentEntries: ActivityEntry[] = Array.from({ length: 25 }, (_, i) => ({
      ts: now - (25 - i) * 60_000,
      type: "app_change",
      app: `App${i}`,
      title: `Title${i}`,
    }));
    recentEntries.push({ ts: now - 1000, type: "gap", app: null, title: null });
    const similarEntries: ActivityEntry[] = Array.from({ length: 6 }, (_, i) => ({
      ts: new Date(2026, 11, 22 - i, 12).getTime(),
      type: "app_change",
      app: "App0",
      title: "Title0",
    }));
    let stateReasons: SpeakingReasonsSettings = { entries: rows };
    const h = make({
      reasons: () => stateReasons,
      settings: () => ({
        enabled: true,
        paused: false,
        sendConversation: false,
        sendWindowImage: false,
        provider: "google",
        address: { google: "", alibaba: "" },
        accepted: { google: true, alibaba: false },
      }),
      getWaitingThreadTitles: () =>
        Array.from({ length: 12 }, (_, i) => ({ id: `t${i}`, title: `Thread ${i}`, updatedAt: i })),
      getCardText: () => "가".repeat(1200),
    });
    h.recent.mockResolvedValue(recentEntries);
    h.similar.mockResolvedValue(similarEntries);
    await h.source.start();
    h.now = now - 20_000;
    h.emit("App24", "Title24");
    h.now = now;
    h.emit("App24", "Title24");
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());

    const input = h.decide.mock.calls[0]![0];
    expect(Object.values(input.questions ?? {}).sort()).toEqual(
      [`${APPLIES} 문서를 다시 찾고 있을 때`, `${IS_TRUE} 처음 보는 페이지를 볼 때`].sort(),
    );
    const state = input.state as Record<string, unknown>;
    expect(state.local_time).toBe("2026-12-23 15:30");
    expect(state.weekday).toBe("Wednesday");
    expect(state.window_now).toEqual({ app: "App24", title: "Title24" });
    expect((state.recent_windows as unknown[]).length).toBe(20);
    expect((state.recent_windows as unknown[])[0]).toEqual({
      app: "App5",
      title: "Title5",
      minutes_ago: 20,
    });
    expect((state.recent_windows as unknown[])[19]).toEqual({
      app: "App24",
      title: "Title24",
      minutes_ago: 1,
    });
    expect((state.similar_earlier as unknown[]).length).toBe(5);
    expect((state.similar_earlier as unknown[])[0]).toEqual({
      app: "App0",
      title: "Title0",
      day: "2026-12-22",
    });
    expect(state.waiting_threads).toEqual(Array.from({ length: 10 }, (_, i) => `Thread ${i}`));
    expect(state.card).toBe("가".repeat(1000));

    // No enabled row asks nothing.
    stateReasons = { entries: [{ ...STUCK, enabled: false }] };
    poke(h);
    await macrotask();
    expect(h.decide).toHaveBeenCalledOnce();
  });

  it("reads the record for the last 30 minutes of windows", async () => {
    const h = make();
    await h.source.start();
    poke(h);
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());

    expect(h.recent).toHaveBeenCalledWith(30);
  });
});

describe("noticing source — health and logging", () => {
  it("logs each decision at warn with no title or label", async () => {
    let h: ReturnType<typeof make>;
    const decide = vi.fn(async (input: DecisionDecideInput) => {
      h.now += 50;
      return answerFor(input, [[STUCK, 0.82]], 42);
    });
    h = make({ decide });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    poke(h);
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());

    expect(h.log.warn).toHaveBeenCalledWith("decision", {
      moment: "settle",
      reason: "stuck",
      probability: 0.82,
      tokens: 42,
      ms: 50,
      asked: 2,
    });

    const failed = make({ decide: vi.fn().mockRejectedValue(new Error("boom")) });
    failed.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await failed.source.start();
    poke(failed);
    await vi.waitFor(() => expect(failed.decide).toHaveBeenCalledOnce());
    expect(failed.log.warn).toHaveBeenCalledWith("decision_failed", {
      moment: "settle",
      error: "Error: boom",
    });
    expect(failed.pushed).toEqual([]);
  });

  const LONG: SpeakingReason = {
    ...STUCK,
    id: "long",
    applies: "You work without a break.",
    skips: "",
    readiness: "high",
  };
  const AGAIN: SpeakingReason = {
    ...STUCK,
    id: "again",
    applies: "You look for a page again.",
    skips: "",
  };

  it.each([
    [
      "the row nearest its own bar, not the highest answer",
      [STUCK, LONG, AGAIN],
      [
        [STUCK, 0.4],
        [LONG, 0.55],
        [AGAIN, 0.6],
      ],
      0,
      { asked: 4, closest_reason: "long", closest_probability: 0.55 },
    ],
    [
      "the skips answer of a row above its bar",
      [STUCK],
      [[STUCK, 0.9]],
      0.8,
      { asked: 2, closest_reason: "stuck", closest_probability: 0.9, closest_skips: 0.8 },
    ],
    ["no row without an applies answer", [STUCK], [], 0, { asked: 2 }],
  ] as const)("names %s when none is picked", async (_name, entries, picks, skips, fields) => {
    const h = make({
      reasons: () => ({ entries: [...entries] }),
      decide: vi.fn(async (input: DecisionDecideInput) => {
        const answer = answerFor(input, picks);
        for (const id of questionIds(input, `${IS_TRUE} ${STUCK.skips}`)) {
          if (id in answer.probabilities) answer.probabilities[id] = skips;
        }
        return answer;
      }),
    });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    poke(h);
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());
    await macrotask();

    expect(h.log.warn.mock.calls.filter(([event]) => event === "decision")).toStrictEqual([
      [
        "decision",
        { moment: "settle", reason: "none", probability: 0, tokens: 20, ms: 0, ...fields },
      ],
    ]);
  });

  it("blocks a refused answer until the health allows asking again", async () => {
    const decide = vi
      .fn()
      .mockResolvedValueOnce({ kind: "refused" })
      .mockImplementation(async (input: DecisionDecideInput) => stuckAnswer(input));
    const h = make({ decide });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    poke(h);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledOnce());
    expect(h.health.set).toHaveBeenCalledWith({ kind: "refused" });
    expect(decide).toHaveBeenCalledTimes(1);

    poke(h);
    await macrotask();
    expect(decide).toHaveBeenCalledTimes(1);

    h.source.connectionChanged();
    poke(h);
    await macrotask();
    expect(decide).toHaveBeenCalledTimes(1);

    h.health.set({ kind: "ok" });
    poke(h);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
  });

  it.each([
    [
      "its reset time",
      (now: number) => {
        const resetsAt = new Date(now + 3_600_000).toISOString();
        return {
          first: { kind: "used_up" as const, resetsAt },
          health: { kind: "used_up" as const, resetsAt },
          advance: 3_600_000,
        };
      },
    ],
    [
      "the next local day when the plan has no reset time",
      (now: number) => {
        const midnight = new Date(now);
        midnight.setHours(24, 0, 0, 0);
        return {
          first: { kind: "used_up" as const },
          health: { kind: "used_up" as const },
          advance: midnight.getTime() - now,
        };
      },
    ],
  ])("blocks a used-up answer until %s passes", async (_name, build) => {
    const { first, health, advance } = build(T0);
    const decide = vi
      .fn()
      .mockResolvedValueOnce(first)
      .mockImplementation(async (input: DecisionDecideInput) => stuckAnswer(input));
    const h = make({ decide });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    poke(h);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledOnce());
    expect(h.health.set).toHaveBeenCalledWith(health);
    expect(decide).toHaveBeenCalledTimes(1);

    h.now = T0 + advance - 1;
    poke(h);
    await macrotask();
    expect(decide).toHaveBeenCalledTimes(1);

    h.now = T0 + advance;
    poke(h);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(h.health.set).toHaveBeenLastCalledWith({ kind: "ok" });
  });

  it("keeps asking after an unreachable answer", async () => {
    const decide = vi
      .fn()
      .mockResolvedValueOnce({ kind: "unreachable" })
      .mockImplementation(async (input: DecisionDecideInput) => stuckAnswer(input));
    const h = make({ decide });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    poke(h);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledOnce());
    expect(h.health.set).toHaveBeenCalledWith({ kind: "unreachable" });

    poke(h);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(h.health.set).toHaveBeenLastCalledWith({ kind: "ok" });
  });
});

describe("noticing source — a one-use row", () => {
  it("spends the row from onTurnSpoken only when its turn spoke text", async () => {
    const once: SpeakingReason = { ...STUCK, id: "once", once: true };
    const h = make({
      reasons: () => ({ entries: [once] }),
      decide: vi.fn(async (input: DecisionDecideInput) => answerFor(input, [[once, 0.9]], 5)),
    });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    poke(h);
    await vi.waitFor(() => expect(h.pushed).toHaveLength(1));

    h.source.onTurnSpoken(h.pushed[0]!, false);
    expect(h.spendReason).not.toHaveBeenCalled();
    h.source.onTurnSpoken(h.pushed[0]!, true);
    expect(h.spendReason).toHaveBeenCalledExactlyOnceWith("once");
  });
});

describe("noticing source — connection changes", () => {
  it("aborts a request in flight and discards an answer from an earlier connection", async () => {
    const signals: AbortSignal[] = [];
    let releaseFirst!: (answer: DecisionAnswer) => void;
    let firstInput!: DecisionDecideInput;
    const decide = vi.fn((input: DecisionDecideInput, signal?: AbortSignal) => {
      signals.push(signal!);
      if (signals.length === 1) {
        firstInput = input;
        return new Promise<DecisionAnswer>((resolve) => {
          releaseFirst = resolve;
        });
      }
      return Promise.resolve(stuckAnswer(input));
    });
    const h = make({ decide });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    poke(h);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledOnce());

    h.connection.key = "key-2";
    h.source.connectionChanged();
    expect(signals[0]!.aborted).toBe(true);
    releaseFirst(stuckAnswer(firstInput));
    await macrotask();
    expect(h.pushed).toEqual([]);
    expect(h.health.set).not.toHaveBeenCalled();

    poke(h);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(h.pushed).toHaveLength(1);
  });
});

describe("noticing source — moments while busy, held or excluded", () => {
  const LATE: SpeakingReason = {
    ...STUCK,
    id: "late",
    label: "Overdoing it",
    applies: "You work late.",
    timing: "break",
  };
  const LATE2: SpeakingReason = {
    ...LATE,
    id: "late2",
    label: "Still late",
    applies: "You work later.",
  };

  async function heldBreak(
    decide: ReturnType<typeof vi.fn>,
    timing?: () => typeof NOTICING_TIMING_DEFAULTS,
  ): Promise<ReturnType<typeof make>> {
    const h = make({ decide: decide as never, ...(timing === undefined ? {} : { timing }) });
    h.reasons = { entries: [STUCK, LATE, LATE2] };
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());
    return h;
  }

  it("keeps a moment that arrives during a request in flight and asks it on a later tick, once the dispatcher has seen the notice", async () => {
    let release!: (answer: DecisionAnswer) => void;
    let firstInput!: DecisionDecideInput;
    let calls = 0;
    const decide = vi.fn(
      (input: DecisionDecideInput, _signal?: AbortSignal): Promise<DecisionAnswer> => {
        calls++;
        if (calls === 1) {
          firstInput = input;
          return new Promise<DecisionAnswer>((resolve) => {
            release = resolve;
          });
        }
        return Promise.resolve(stuckAnswer(input));
      },
    );
    const h = make({ decide });
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await vi.waitFor(() => expect(decide).toHaveBeenCalledOnce());

    poke(h);
    await macrotask();
    expect(decide).toHaveBeenCalledOnce();

    release(stuckAnswer(firstInput));
    await vi.waitFor(() => expect(h.pushed).toHaveLength(1));
    expect(decide).toHaveBeenCalledOnce();
    expect(h.pushed.map((e) => e.payload?.moment)).toEqual(["settle"]);

    h.now += 5_000;
    h.emit("A", "Doc");
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
  });

  it("keeps the held reason for the lull when a later answer comes for a window that has gone", async () => {
    let release!: (answer: DecisionAnswer) => void;
    let secondInput!: DecisionDecideInput;
    const decide = vi
      .fn()
      .mockImplementationOnce(async (input: DecisionDecideInput) =>
        answerFor(input, [[LATE, 0.9]], 5),
      )
      .mockImplementationOnce(
        (input: DecisionDecideInput) =>
          new Promise<DecisionAnswer>((resolve) => {
            secondInput = input;
            release = resolve;
          }),
      );
    const h = await heldBreak(decide);
    poke(h);
    await macrotask();
    expect(decide).toHaveBeenCalledTimes(2);

    h.now += 5_000;
    h.emit("B", "Mail");
    await macrotask();
    expect(h.pushed).toEqual([]);

    release(answerFor(secondInput, [[STUCK, 0.9]], 5));
    await macrotask();
    h.now += 5_000;
    h.emit("B", "Mail");
    await macrotask();
    expect(h.pushed).toEqual([]);
    h.lull.enter();
    await macrotask();
    expect(h.pushed.map((e) => e.payload?.reason)).toEqual(["late"]);
  });

  it.each([
    ["the default break wait", 1_800_000],
    ["a ten-minute break wait", 600_000],
  ] as const)("keeps the first %s when a moment picks the held reason again", async (_name, breakWaitMs) => {
    const decide = vi.fn(async (input: DecisionDecideInput) => answerFor(input, [[LATE, 0.9]], 5));
    const h = await heldBreak(decide, () => ({
      ...NOTICING_TIMING_DEFAULTS,
      break_wait_ms: breakWaitMs,
    }));
    h.now += breakWaitMs - 60_000;
    poke(h);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    await macrotask();
    expect(h.log.warn).not.toHaveBeenCalledWith("reason_ended", expect.anything());

    h.now += 60_000;
    h.emit("A", "Doc");
    await vi.waitFor(() =>
      expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
        reason: "late",
        outcome: "dropped",
        why: "waited too long",
      }),
    );
  });

  it("lets a now reason replace a held break reason and drops the held one", async () => {
    const decide = vi
      .fn()
      .mockImplementationOnce(async (input: DecisionDecideInput) =>
        answerFor(input, [[LATE, 0.9]], 5),
      )
      .mockImplementation(async (input: DecisionDecideInput) => stuckAnswer(input));
    const h = await heldBreak(decide);
    expect(decide).toHaveBeenCalledOnce();
    expect(h.pushed).toEqual([]);

    poke(h);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(h.pushed).toHaveLength(1);
    expect(h.pushed[0]!.payload?.reason).toBe("stuck");
    expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
      reason: "late",
      outcome: "dropped",
      why: "replaced",
    });

    h.lull.enter();
    await macrotask();
    expect(h.pushed).toHaveLength(1);
  });

  it("lets a new break reason replace a held one", async () => {
    const decide = vi
      .fn()
      .mockImplementationOnce(async (input: DecisionDecideInput) =>
        answerFor(input, [[LATE, 0.9]], 5),
      )
      .mockImplementation(async (input: DecisionDecideInput) =>
        answerFor(input, [[LATE2, 0.9]], 5),
      );
    const h = await heldBreak(decide);

    poke(h);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    await macrotask();
    expect(h.pushed).toEqual([]);
    expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
      reason: "late",
      outcome: "dropped",
      why: "replaced",
    });

    h.lull.enter();
    await vi.waitFor(() => expect(h.pushed).toHaveLength(1));
    expect(h.pushed[0]!.payload).toMatchObject({ reason: "late2", label: "Still late" });
  });

  it("leaves a held break reason in place when the moment picks none", async () => {
    const decide = vi
      .fn()
      .mockImplementationOnce(async (input: DecisionDecideInput) =>
        answerFor(input, [[LATE, 0.9]], 5),
      )
      .mockResolvedValue({ probabilities: {}, inputTokens: 5 });
    const h = await heldBreak(decide);

    poke(h);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    await macrotask();
    expect(h.pushed).toEqual([]);
    expect(h.log.warn).not.toHaveBeenCalledWith("reason_ended", expect.anything());

    h.lull.enter();
    await vi.waitFor(() => expect(h.pushed).toHaveLength(1));
    expect(h.pushed[0]!.payload?.reason).toBe("late");
  });

  it("aborts an in-flight request for an excluded app, keeps the moment pending, and asks it after", async () => {
    const signals: AbortSignal[] = [];
    let first = true;
    const decide = vi.fn((input: DecisionDecideInput, signal?: AbortSignal) => {
      signals.push(signal!);
      if (first) {
        first = false;
        return new Promise<DecisionAnswer>(() => {});
      }
      return Promise.resolve(stuckAnswer(input));
    });
    const h = make({ decide });
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await vi.waitFor(() => expect(decide).toHaveBeenCalledOnce());

    h.excluded.add("Slack");
    h.emit("Slack", "Chat");
    await macrotask();
    expect(signals[0]!.aborted).toBe(true);
    expect(h.pushed).toEqual([]);

    h.now = T0 + 25_000;
    h.emit("A", "Doc");
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(h.pushed).toHaveLength(1);
  });

  it.each([
    ["the default break wait", 1_800_000],
    ["a ten-minute break wait", 600_000],
  ] as const)("keeps a held reason while an excluded app is in front, and drops it after %s", async (_name, breakWaitMs) => {
    const decide = vi.fn(async (input: DecisionDecideInput) => answerFor(input, [[LATE, 0.9]], 5));
    const h = await heldBreak(decide, () => ({
      ...NOTICING_TIMING_DEFAULTS,
      break_wait_ms: breakWaitMs,
    }));

    h.excluded.add("Slack");
    h.now += 1_000;
    h.emit("Slack", "Chat");
    await macrotask();
    expect(h.log.warn).not.toHaveBeenCalledWith("reason_ended", expect.anything());

    h.now = T0 + 20_000 + breakWaitMs;
    h.emit("Slack", "Chat");
    await vi.waitFor(() =>
      expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
        reason: "late",
        outcome: "dropped",
        why: "waited too long",
      }),
    );

    h.lull.enter();
    await macrotask();
    expect(h.pushed).toEqual([]);
  });

  it("drops a held reason when its window's app is excluded by now", async () => {
    const decide = vi.fn(async (input: DecisionDecideInput) => answerFor(input, [[LATE, 0.9]], 5));
    const h = await heldBreak(decide);

    h.excluded.add("A");
    h.now += 5_000;
    h.emit("B", "Mail");
    await vi.waitFor(() =>
      expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
        reason: "late",
        outcome: "dropped",
        why: "excluded",
      }),
    );
    expect(h.pushed).toEqual([]);
  });

  it("drops a held reason whose earlier window's app is excluded by now", async () => {
    const decide = vi.fn(async (input: DecisionDecideInput) => answerFor(input, [[LATE, 0.9]], 5));
    const h = make({ decide });
    h.reasons = { entries: [STUCK, LATE] };
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    h.similar.mockResolvedValue([
      {
        ts: new Date(2026, 11, 22, 12).getTime(),
        type: "app_change",
        app: "Slack",
        title: "Salary",
      },
    ]);
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await vi.waitFor(() => expect(decide).toHaveBeenCalledOnce());

    h.excluded.add("Slack");
    h.now += 5_000;
    h.emit("B", "Mail");
    await vi.waitFor(() =>
      expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
        reason: "late",
        outcome: "dropped",
        why: "excluded",
      }),
    );
    expect(h.pushed).toEqual([]);
  });

  it("leaves excluded apps out of recent and similar entries after each await", async () => {
    let resolveRecent!: (entries: ActivityEntry[]) => void;
    const recent = vi.fn(
      () =>
        new Promise<ActivityEntry[]>((resolve) => {
          resolveRecent = resolve;
        }),
    );
    const decide = vi.fn(async () => ({ probabilities: {}, inputTokens: 1 }));
    const h = make({ recent, decide });
    h.excluded.add("Slack");
    h.similar.mockResolvedValue([
      { ts: new Date(2026, 11, 22, 12).getTime(), type: "app_change", app: "Slack", title: "Chat" },
      { ts: new Date(2026, 11, 21, 12).getTime(), type: "app_change", app: "A", title: "Doc" },
    ]);
    await h.source.start();
    h.emit("A", "Doc");
    poke(h);
    await vi.waitFor(() => expect(recent).toHaveBeenCalledOnce());
    resolveRecent([
      { ts: T0 - 60_000, type: "app_change", app: "Slack", title: "Chat" },
      { ts: T0, type: "app_change", app: "A", title: "Doc" },
    ]);
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());

    const state = h.decide.mock.calls[0]![0].state as Record<string, unknown>;
    expect(state.recent_windows).toEqual([{ app: "A", title: "Doc", minutes_ago: 0 }]);
    expect(state.similar_earlier).toEqual([{ app: "A", title: "Doc", day: "2026-12-21" }]);
  });

  it("does not send a noticed envelope made at or before the last delete", () => {
    const h = make();
    const env = (ts: number): BusEnvelope => ({
      source: "noticing",
      event_name: "proactive.noticed",
      ts,
      payload: { reason: "stuck", window: { app: "A", title: "Doc" } },
    });
    h.now = T0 + 5_000;
    h.source.activityDeleted();

    expect(h.source.maySend(env(T0))).toBe(false);
    expect(h.source.maySend(env(T0 + 5_000))).toBe(false);
    expect(h.source.maySend(env(T0 + 5_001))).toBe(true);
  });
});

describe("noticing source — stop, waited members, options and logs", () => {
  it("starts no request from a tick or quiet after stop", async () => {
    const h = make();
    h.reasons = { entries: [STUCK] };
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.source.stop();
    poke(h);
    h.source.quiet({ id: "check_in", label: "Check in", context: "", gap_ms: 1_000 });
    await macrotask();
    expect(h.decide).not.toHaveBeenCalled();
    expect(h.log.warn).not.toHaveBeenCalled();
  });

  it.each([
    "refused",
    "used_up",
    "unreachable",
  ] as const)("logs a failed request's kind %s without reason none", async (kind) => {
    const h = make({
      decide: vi.fn(async () => ({ kind })),
    });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    poke(h);
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());
    expect(h.log.warn).toHaveBeenCalledWith("decision", {
      moment: "settle",
      kind,
      probability: 0,
      tokens: 0,
      ms: 0,
      asked: 2,
    });
  });

  it("logs how each picked reason ended as spoken or silent", () => {
    const h = make();
    h.source.onTurnSpoken(NOTICE_ENV(T0, "stuck"), true);
    h.source.onTurnSpoken(NOTICE_ENV(T0, "stuck"), false);
    expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
      reason: "stuck",
      outcome: "spoken",
    });
    expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
      reason: "stuck",
      outcome: "silent",
    });
  });

  it("puts the recent conversation in the idle cue state only when it is offered", async () => {
    const decide = vi.fn(async (_input: DecisionDecideInput) => ({
      probabilities: {},
      inputTokens: 1,
    }));
    const line = ["user: hi", "Yui: hello"];
    const cue = { id: "check_in", label: "Check in", context: "", gap_ms: 1_000 };
    const on = make({
      decide: decide as never,
      getConversation: () => line,
    } as never);
    await on.source.start();
    on.emit("A", "Doc");
    on.source.quiet(cue);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledOnce());
    expect(
      (decide.mock.calls[0]![0] as { state: Record<string, unknown> }).state.recent_conversation,
    ).toEqual(line);
    on.source.stop();

    const off = make({
      decide: decide as never,
      getConversation: () => undefined,
    } as never);
    await off.source.start();
    off.emit("A", "Doc");
    off.source.quiet(cue);
    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(
      (decide.mock.calls[1]![0] as { state: Record<string, unknown> }).state,
    ).not.toHaveProperty("recent_conversation");
    off.source.stop();
  });
});

describe("noticing source — after the record's deleted span", () => {
  const LATE: SpeakingReason = {
    ...STUCK,
    id: "late",
    label: "Overdoing it",
    applies: "You work late.",
    timing: "break",
  };

  it("aborts an in-flight request and clears the pending flag and current window", async () => {
    const signals: AbortSignal[] = [];
    const decide = vi.fn((_input: DecisionDecideInput, signal?: AbortSignal) => {
      signals.push(signal!);
      return new Promise<DecisionAnswer>(() => {});
    });
    const h = make({ decide });
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await vi.waitFor(() => expect(decide).toHaveBeenCalledOnce());

    poke(h);
    await macrotask();
    h.source.activityDeleted();
    expect(signals[0]!.aborted).toBe(true);

    h.recent.mockResolvedValue([]);
    h.now += 25_000;
    h.emit("A", "Doc");
    await macrotask();
    expect(decide).toHaveBeenCalledOnce();
    expect(h.pushed).toEqual([]);
  });

  it("clears the held reason and logs it as dropped because of the delete", async () => {
    const h = make({
      decide: vi.fn(async (input: DecisionDecideInput) => answerFor(input, [[LATE, 0.9]], 5)),
    });
    h.reasons = { entries: [LATE] };
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());

    h.source.activityDeleted();
    expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
      reason: "late",
      outcome: "dropped",
      why: "deleted",
    });
    h.now += 30_000;
    h.emit("A", "Doc", 60_000);
    await macrotask();
    expect(h.pushed).toEqual([]);
  });
});

describe("noticing source — readiness bars", () => {
  it.each([
    ["a normal row under the bar", "normal", 0.74, 0],
    ["a low row under the bar", "low", 0.89, 0],
    ["a low row at the bar", "low", 0.9, 1],
    ["a high row under the bar", "high", 0.59, 0],
    ["a high row at the bar", "high", 0.6, 1],
  ] as const)("checks the readiness bar for %s", async (_name, readiness, probability, pushes) => {
    const bar: SpeakingReason = { ...STUCK, id: "bar", label: "Bar", readiness };
    const h = make({
      reasons: () => ({ entries: [bar] }),
      decide: vi.fn(async (input: DecisionDecideInput) =>
        answerFor(input, [[bar, probability]], 5),
      ),
    });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    poke(h);
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());
    expect(h.pushed).toHaveLength(pushes);
    if (pushes === 1) expect(h.pushed[0]!.payload?.reason).toBe("bar");
  });
});

describe("noticing source — window pictures", () => {
  const LARGE = "data:image/jpeg;base64,AAAA";
  const SMALL = "data:image/jpeg;base64,BBBB";
  const PICTURE = { url: SMALL, questions: ["applies:stuck"] };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubJpeg() {
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage() {} }),
      toDataURL: () => SMALL,
    };
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 1280, height: 720, close: vi.fn() })),
    );
    vi.stubGlobal("document", {
      createElement: (tag: string) => {
        if (tag !== "canvas") throw new Error(`unexpected element ${tag}`);
        return canvas;
      },
    });
    return canvas;
  }

  function pictureMake(
    switchOn: boolean,
    capture?: () => Promise<ScreenCaptureResult>,
    timing?: NoticingSourceDeps["timing"],
  ) {
    const captureSpy = vi.fn(
      capture ??
        (async (): Promise<ScreenCaptureResult> => ({
          ok: true,
          data_url: LARGE,
          window: { app: "A", title: "Doc" },
        })),
    );
    const decide = vi.fn(
      async (input: DecisionDecideInput): Promise<DecisionAnswer> => ({
        ...stuckAnswer(input),
        ...(input.image === undefined ? {} : { imageRead: true as const }),
      }),
    );
    const h = make({
      decide: decide as never,
      capture: captureSpy as never,
      ...(timing === undefined ? {} : { timing }),
    });
    h.settings.sendWindowImage = switchOn;
    return { h, capture: captureSpy, decide };
  }

  async function settle(
    h: ReturnType<typeof make>,
    at: number,
    calls = 1,
    app = "A",
    title = "Doc",
  ): Promise<void> {
    h.now = at - 25_000;
    h.emit(app, title, 200_000);
    h.now = at - 20_000;
    h.emit(app, title, 500);
    h.now = at;
    h.emit(app, title, 500);
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledTimes(calls));
  }

  async function cameBack(h: ReturnType<typeof make>, at: number): Promise<void> {
    h.now = at;
    h.emit("A", "Doc", 500);
    h.now = at + 1_000;
    h.emit("A", "Doc", 200_000);
    h.now = at + 1_000 + 5 * 60_000;
    h.emit("A", "Doc", 500);
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalled());
  }

  it.each([
    ["settle with the switch on", true, "settle", true],
    ["settle with the switch off", false, "settle", false],
    ["came_back with the switch on", true, "came_back", false],
  ] as const)("%s", async (_name, switchOn, moment, picture) => {
    stubJpeg();
    const { h, capture } = pictureMake(switchOn);
    await h.source.start();
    if (moment === "settle") await settle(h, T0 + 60_000);
    else await cameBack(h, T0);

    if (picture) {
      expect(h.decide.mock.calls[0]![0].image).toEqual(PICTURE);
      expect(capture).toHaveBeenCalledOnce();
      await vi.waitFor(() => expect(h.pushed).toHaveLength(1));
      expect(h.source.pictureFor(h.pushed[0]!.seq_id)).toEqual({
        app: "A",
        title: "Doc",
        small: SMALL,
        large: LARGE,
      });
    } else {
      expect(h.decide.mock.calls[0]![0].image).toBeUndefined();
      expect(capture).not.toHaveBeenCalled();
    }
  });

  it("does not picture a window that replaced a pending settle before it settled", async () => {
    stubJpeg();
    const { h, capture, decide } = pictureMake(true, async () => ({
      ok: true,
      data_url: LARGE,
      window: { app: "B", title: "Mail" },
    }));
    await h.source.start();
    h.canStart = false;
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await macrotask();
    expect(h.decide).not.toHaveBeenCalled();

    h.canStart = true;
    h.now = T0 + 21_000;
    h.emit("B", "Mail");
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());

    expect(decide.mock.calls[0]![0].image).toBeUndefined();
    expect(capture).not.toHaveBeenCalled();
  });

  it("pictures the same window still in front after the wait", async () => {
    stubJpeg();
    const { h, capture } = pictureMake(true);
    await h.source.start();
    h.canStart = false;
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await macrotask();
    expect(h.decide).not.toHaveBeenCalled();

    h.canStart = true;
    h.now = T0 + 21_000;
    h.emit("A", "Doc");
    await vi.waitFor(() => expect(h.decide).toHaveBeenCalledOnce());

    expect(h.decide.mock.calls[0]![0].image).toEqual(PICTURE);
    expect(capture).toHaveBeenCalledOnce();
  });

  it.each([
    ["the default picture wait", 180_000, 120_000, 240_000],
    ["a one-minute picture wait", 60_000, 90_000, 120_000],
  ] as const)("asks the same window without a picture within %s of the model reading one and with one after", async (_name, pictureIntervalMs, withinAt, afterAt) => {
    stubJpeg();
    const { h, capture } = pictureMake(true, undefined, () => ({
      ...NOTICING_TIMING_DEFAULTS,
      picture_interval_ms: pictureIntervalMs,
    }));
    await h.source.start();

    await settle(h, T0 + 60_000);
    expect(h.decide.mock.calls[0]![0].image).toEqual(PICTURE);
    await vi.waitFor(() => expect(h.pushed).toHaveLength(1));

    await settle(h, T0 + withinAt, 2);
    expect(h.decide.mock.calls[1]![0].image).toBeUndefined();
    expect(capture).toHaveBeenCalledOnce();

    await settle(h, T0 + afterAt, 3);
    expect(h.decide.mock.calls[2]![0].image).toEqual(PICTURE);
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it("does not reset the three minutes when noticing pauses and resumes in between", async () => {
    stubJpeg();
    const { h, capture } = pictureMake(true);
    await h.source.start();

    await settle(h, T0 + 60_000);
    await vi.waitFor(() => expect(h.pushed).toHaveLength(1));

    h.now = T0 + 120_000;
    h.settings.paused = true;
    h.source.settingsChanged();
    h.settings.paused = false;
    h.source.settingsChanged();

    await settle(h, T0 + 210_000, 2);
    expect(h.decide.mock.calls[1]![0].image).toBeUndefined();
    expect(capture).toHaveBeenCalledOnce();

    await settle(h, T0 + 240_000, 3);
    expect(h.decide.mock.calls[2]![0].image).toEqual(PICTURE);
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it("does not start the three minutes when the request with the picture fails", async () => {
    stubJpeg();
    const capture = vi.fn(
      async (): Promise<ScreenCaptureResult> => ({
        ok: true,
        data_url: LARGE,
        window: { app: "A", title: "Doc" },
      }),
    );
    const decide = vi
      .fn()
      .mockResolvedValueOnce({ kind: "unreachable" })
      .mockImplementation(
        async (input: DecisionDecideInput): Promise<DecisionAnswer> => ({
          ...stuckAnswer(input),
          ...(input.image === undefined ? {} : { imageRead: true as const }),
        }),
      );
    const h = make({ decide: decide as never, capture: capture as never });
    h.settings.sendWindowImage = true;
    await h.source.start();

    await settle(h, T0 + 60_000);
    expect(h.decide.mock.calls[0]![0].image).toEqual(PICTURE);
    expect(h.pushed).toEqual([]);

    await settle(h, T0 + 120_000, 2);
    expect(h.decide.mock.calls[1]![0].image).toEqual(PICTURE);
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["another app", { app: "A", title: "Doc" }, { app: "B", title: "Doc" }],
    ["another window of the same app", { app: "A", title: "Doc" }, { app: "A", title: "Other" }],
    [
      "a title only equal after normalising",
      { app: "A", title: "(2) Budget" },
      { app: "A", title: "Budget" },
    ],
  ] as const)("sends no picture when the capture shows %s", async (_name, asked, captured) => {
    stubJpeg();
    const { h, decide } = pictureMake(true, async () => ({
      ok: true,
      data_url: LARGE,
      window: captured,
    }));
    await h.source.start();

    await settle(h, T0 + 60_000, 1, asked.app, asked.title);
    expect(decide.mock.calls[0]![0].image).toBeUndefined();
    await vi.waitFor(() => expect(h.pushed).toHaveLength(1));
    expect(h.source.pictureFor(h.pushed[0]!.seq_id)).toBeNull();
  });

  it("aborts a request carrying a picture when the switch turns off and asks again without it", async () => {
    stubJpeg();
    const signals: AbortSignal[] = [];
    const decide = vi.fn((input: DecisionDecideInput, signal?: AbortSignal) => {
      signals.push(signal!);
      if (signals.length === 1) {
        return new Promise<DecisionAnswer>((_resolve, reject) => {
          signal!.addEventListener("abort", () => reject(new Error("aborted")));
        });
      }
      return Promise.resolve({
        ...stuckAnswer(input),
        ...(input.image === undefined ? {} : { imageRead: true as const }),
      });
    });
    const capture = vi.fn(
      async (): Promise<ScreenCaptureResult> => ({
        ok: true,
        data_url: LARGE,
        window: { app: "A", title: "Doc" },
      }),
    );
    const h = make({ decide: decide as never, capture });
    h.settings.sendWindowImage = true;
    await h.source.start();

    await settle(h, T0 + 60_000);
    expect(decide.mock.calls[0]![0].image).toEqual(PICTURE);
    h.now = T0 + 60_050;
    h.settings.sendWindowImage = false;
    h.source.settingsChanged();

    await vi.waitFor(() => expect(decide).toHaveBeenCalledTimes(2));
    expect(signals[0]!.aborted).toBe(true);
    expect(decide.mock.calls[1]![0].image).toBeUndefined();
    expect(capture).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(h.pushed).toHaveLength(1));
    expect(h.source.pictureFor(h.pushed[0]!.seq_id)).toBeNull();
  });

  it.each([
    [
      "switch off",
      (h: ReturnType<typeof make>) => {
        h.settings.sendWindowImage = false;
        h.source.settingsChanged();
      },
    ],
    [
      "pause",
      (h: ReturnType<typeof make>) => {
        h.settings.paused = true;
        h.source.settingsChanged();
      },
    ],
    [
      "exclusion",
      (h: ReturnType<typeof make>) => {
        h.excluded.add("A");
        h.source.settingsChanged();
      },
    ],
    ["connection change", (h: ReturnType<typeof make>) => h.source.connectionChanged()],
    ["record deleted", (h: ReturnType<typeof make>) => h.source.activityDeleted()],
    ["stop", (h: ReturnType<typeof make>) => h.source.stop()],
  ] as const)("drops the kept picture on %s", async (_name, drop) => {
    stubJpeg();
    const { h } = pictureMake(true);
    await h.source.start();
    await settle(h, T0 + 60_000);
    await vi.waitFor(() => expect(h.pushed).toHaveLength(1));
    const seqId = h.pushed[0]!.seq_id;
    expect(seqId).toBeTypeOf("number");

    drop(h);

    expect(h.source.pictureFor(seqId)).toBeNull();
    h.source.stop();
  });
});
