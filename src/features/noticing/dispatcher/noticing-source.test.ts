/**
 * noticing-source.test.ts — the noticing source's decisions and envelopes over ticks, news and a
 * quiet cue, with a fake bus, clock and decision client.
 */

import { describe, expect, it, type Mock, vi } from "vitest";
import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { ActivityEntry } from "../../../io/activity/activity-client";
import type { DecisionAnswer, DecisionDecideInput } from "../../../io/decision/decision-client";
import type { OsEventListen, OsEventPayload } from "../../../io/window/tauri-listen";
import type { Logger } from "../../../logger";
import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";
import type { NoticingSettings } from "../../../settings/noticing/noticing-settings";
import type {
  SpeakingReason,
  SpeakingReasonsSettings,
} from "../../../settings/noticing/speaking-reasons-settings";
import { createNoticingSource, type NoticingSourceDeps } from "./noticing-source";

const T0 = new Date(2026, 11, 23, 15, 30).getTime();
const STUCK: SpeakingReason = {
  id: "stuck",
  label: "Stuck",
  applies: "The same error comes back.",
  skips: "You compare two files.",
  timing: "now",
  readiness: "normal",
  enabled: true,
};
const ANSWER: DecisionAnswer = {
  choice: "stuck",
  probabilities: { stuck: 0.9 },
  inputTokens: 20,
};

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

function logger(): Logger & { warn: ReturnType<typeof vi.fn> } {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never;
}

async function flush(): Promise<void> {
  for (let i = 0; i < 12; i++) await Promise.resolve();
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

function make(over: Partial<NoticingSourceDeps> = {}) {
  let clock = T0;
  const pushed: BusEnvelope[] = [];
  const settings: NoticingSettings = {
    enabled: true,
    paused: false,
    provider: "google",
    address: { google: "", alibaba: "" },
    accepted: { google: true, alibaba: false },
  };
  let reasons: SpeakingReasonsSettings = { quiet: false, entries: [STUCK] };
  const connection = { provider: "google", key: "key-1" };
  let healthValue: DecisionHealth = { kind: "ok" };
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
  const decide = vi.fn(async (_input: DecisionDecideInput, _signal?: AbortSignal) => ANSWER);
  const recent = vi.fn(async (_minutes: number): Promise<ActivityEntry[]> => []);
  const similar = vi.fn(async (_title: string): Promise<ActivityEntry[]> => []);
  const log = logger();
  const listen = fakeListen();
  let line = "line";
  const excluded = new Set<string>();
  const chosenDecide = (over.decide ?? decide) as unknown as Mock & typeof decide;
  const chosenRecent = (over.recent ?? recent) as unknown as Mock & typeof recent;
  const chosenSimilar = (over.similar ?? similar) as unknown as Mock & typeof similar;
  const chosenLog = (over.logger ?? log) as typeof log;
  const spendReason = (over.spendReason ?? vi.fn()) as unknown as Mock & ((id: string) => void);
  const source = createNoticingSource({
    bus: {
      push: (env) => {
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
    getWaitingThreadTitles: () => [],
    getCardText: () => "",
    getSpokenLine: () => line,
    spendReason,
    logger: chosenLog,
    ...over,
  });
  const emit = (app: string | null, title: string | null, idle = 500) =>
    listen.emit({
      event_name: "os_idle_tick",
      ts: clock,
      data: {
        os_idle_ms: idle,
        ...(app === null ? {} : { frontmost_app: app, frontmost_title: title }),
      },
    });
  return {
    source,
    pushed,
    decide: chosenDecide as unknown as Mock & typeof decide,
    recent: chosenRecent as unknown as Mock & typeof recent,
    similar: chosenSimilar as unknown as Mock & typeof similar,
    health,
    log: chosenLog,
    spendReason,
    settings,
    connection,
    excluded,
    emit,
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
    set line(value: string) {
      line = value;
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
    await flush();
    expect(h.decide).not.toHaveBeenCalled();

    h.source.news();
    await flush();
    expect(h.decide).not.toHaveBeenCalled();

    h.canStart = true;
    h.recent.mockResolvedValue([{ ts: h.now, type: "app_change", app: "B", title: "Mail" }]);
    h.now = T0 + 30_000;
    h.emit("B", "Mail");
    await flush();

    expect(h.decide).toHaveBeenCalledOnce();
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

  it("discards an answer that arrives after a hold began and asks again with the new state", async () => {
    let release!: (answer: DecisionAnswer) => void;
    let first = true;
    const decide = vi.fn(
      (_input: DecisionDecideInput, _signal?: AbortSignal): Promise<DecisionAnswer> => {
        if (first) {
          first = false;
          return new Promise<DecisionAnswer>((resolve) => {
            release = resolve;
          });
        }
        return Promise.resolve(ANSWER);
      },
    );
    const h = make({ decide });
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await flush();
    expect(decide).toHaveBeenCalledOnce();

    h.canStart = false;
    release(ANSWER);
    await flush();
    expect(h.pushed).toEqual([]);

    h.canStart = true;
    h.recent.mockResolvedValue([
      { ts: h.now + 10_000, type: "app_change", app: "B", title: "Mail" },
    ]);
    h.now = T0 + 30_000;
    h.emit("B", "Mail");
    await flush();

    expect(decide).toHaveBeenCalledTimes(2);
    expect((decide.mock.calls[1]![0].state as { window_now: unknown }).window_now).toEqual({
      app: "B",
      title: "Mail",
    });
    expect(h.pushed).toHaveLength(1);
  });

  it.each([
    ["z_none", { choice: "z_none", probabilities: { z_none: 0.95 }, inputTokens: 10 }],
    [
      "a probability under the bar",
      { choice: "stuck", probabilities: { stuck: 0.74 }, inputTokens: 10 },
    ],
  ] as const)("pushes no turn for %s", async (_name, answer) => {
    const h = make({ decide: vi.fn(async () => answer as DecisionAnswer) });
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await flush();

    expect(h.decide).toHaveBeenCalledOnce();
    expect(h.pushed).toEqual([]);
  });

  it.each([
    [
      "idle 60 s while present",
      (h: ReturnType<typeof make>) => {
        h.now += 30_000;
        h.emit("A", "Doc", 60_000);
      },
    ],
    [
      "the front app changes",
      (h: ReturnType<typeof make>) => {
        h.now += 5_000;
        h.emit("B", "Mail", 500);
      },
    ],
  ] as const)("holds a break reason until %s", async (_name, release) => {
    const late: SpeakingReason = {
      ...STUCK,
      id: "late",
      label: "Overdoing it",
      applies: "You work late.",
      timing: "break",
    };
    const h = make({
      reasons: () => ({ quiet: false, entries: [late] }),
      decide: vi.fn(async () => ({
        choice: "late",
        probabilities: { late: 0.8 },
        inputTokens: 5,
      })),
    });
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await flush();
    expect(h.decide).toHaveBeenCalledOnce();
    expect(h.pushed).toEqual([]);

    h.now += 30_000;
    h.emit("A", "Doc", 30_000);
    await flush();
    expect(h.pushed).toEqual([]);

    release(h);
    await flush();
    expect(h.pushed).toHaveLength(1);
    expect(h.pushed[0]!.payload?.reason).toBe("late");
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
    [
      "an excluded app in front",
      (h: ReturnType<typeof make>) => {
        h.excluded.add("Slack");
        h.emit("Slack", "Chat");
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
    await flush();
    expect(decide).toHaveBeenCalledOnce();

    abort(h);
    await flush();
    expect(signals[0]!.aborted).toBe(true);
    expect(h.pushed).toEqual([]);
  });

  it("lets two pet windows each decide once about the same moment", async () => {
    const shared = fakeListen();
    const decide = vi.fn(async () => ANSWER);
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
    await flush();

    expect(decide).toHaveBeenCalledTimes(2);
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

  it("does not take over while no speaking reason is enabled, and offers its rows again", async () => {
    const h = make();
    h.reasons = { quiet: false, entries: [{ ...STUCK, enabled: false }] };
    await h.source.start();

    expect([h.source.active(), h.source.takesOver()]).toEqual([true, false]);
  });

  it("takes over only while her agent is connected, and asks nothing while it is not", async () => {
    let connected = false;
    const h = make({ agentConnected: () => connected } as never);
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();

    expect(h.source.takesOver()).toBe(false);
    h.source.news();
    await flush();
    expect(h.decide).not.toHaveBeenCalled();

    connected = true;
    expect(h.source.takesOver()).toBe(true);
  });
});

describe("noticing source — the moments", () => {
  it("reports a settled window once, 20 s after it last changed", async () => {
    const h = make();
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 19_000;
    h.emit("A", "Doc");
    await flush();
    expect(h.decide).not.toHaveBeenCalled();

    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await flush();
    expect(h.decide).toHaveBeenCalledOnce();
    expect(h.pushed[0]!.payload?.moment).toBe("settle");

    h.now = T0 + 25_000;
    h.emit("A", "Doc");
    await flush();
    expect(h.decide).toHaveBeenCalledOnce();
  });

  it("reports coming back after at least five minutes away", async () => {
    const h = make();
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 10_000;
    h.emit("A", "Doc", 200_000);
    h.now = T0 + 10_000 + 5 * 60_000;
    h.emit("A", "Doc", 500);
    await flush();

    expect(h.decide).toHaveBeenCalledOnce();
    expect(h.pushed[0]!.payload?.moment).toBe("came_back");
  });

  it("reports news as a moment", async () => {
    const h = make();
    await h.source.start();
    h.emit("A", "Doc");
    h.source.news();
    await flush();
    expect(h.decide).toHaveBeenCalledOnce();
    expect(h.pushed[0]!.payload?.moment).toBe("news");
  });

  it("reports a quiet cue only when the character's quiet flag is on", async () => {
    const h = make();
    await h.source.start();
    h.emit("A", "Doc");
    h.source.quiet();
    await flush();
    expect(h.decide).not.toHaveBeenCalled();

    h.reasons = { quiet: true, entries: [STUCK] };
    h.source.quiet();
    await flush();
    expect(h.decide).toHaveBeenCalledOnce();
    expect(h.pushed[0]!.payload?.moment).toBe("quiet");
  });
});

describe("noticing source — the state and question", () => {
  it("sends the state with the caps, English question, and the user's row texts as they are", async () => {
    const now = T0;
    const rows: SpeakingReason[] = [
      {
        id: "again",
        label: "다시 찾는 중",
        applies: "문서를 다시 찾고 있을 때",
        skips: "처음 보는 페이지를 볼 때",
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
    let stateReasons: SpeakingReasonsSettings = { quiet: false, entries: rows };
    const h = make({
      reasons: () => stateReasons,
      settings: () => ({
        enabled: true,
        paused: false,
        provider: "google",
        address: { google: "", alibaba: "" },
        accepted: { google: true, alibaba: false },
      }),
      getWaitingThreadTitles: () => Array.from({ length: 12 }, (_, i) => `Thread ${i}`),
      getCardText: () => "가".repeat(1200),
    });
    h.recent.mockResolvedValue(recentEntries);
    h.similar.mockResolvedValue(similarEntries);
    await h.source.start();
    for (let i = 0; i < 6; i++) {
      h.now = now - (6 - i) * 60_000;
      h.line = `line-${i}`;
      h.source.onTurnSpoken(NOTICE_ENV(h.now, "again"), true);
    }
    h.now = now - 20_000;
    h.emit("App24", "Title24");
    h.now = now;
    h.emit("App24", "Title24");
    await flush();

    expect(h.decide).toHaveBeenCalledOnce();
    const input = h.decide.mock.calls[0]![0];
    expect(input.question).toEqual({
      id: "reason",
      instructions:
        "Pick the one speaking reason that applies to what the user is doing now, or z_none if none applies. Do not pick a reason for something she has just spoken about.",
    });
    expect(input.options).toEqual({
      again: "문서를 다시 찾고 있을 때 Not when: 처음 보는 페이지를 볼 때",
    });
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
    expect(state.recent_lines).toEqual([
      { reason: "again", line: "line-1", minutes_ago: 5 },
      { reason: "again", line: "line-2", minutes_ago: 4 },
      { reason: "again", line: "line-3", minutes_ago: 3 },
      { reason: "again", line: "line-4", minutes_ago: 2 },
      { reason: "again", line: "line-5", minutes_ago: 1 },
    ]);

    // No enabled row asks nothing.
    stateReasons = { quiet: false, entries: [{ ...STUCK, enabled: false }] };
    h.source.news();
    await flush();
    expect(h.decide).toHaveBeenCalledOnce();
  });
});

describe("noticing source — health and logging", () => {
  it("logs each decision at warn with no title or label", async () => {
    let h: ReturnType<typeof make>;
    const decide = vi.fn(async () => {
      h.now += 50;
      return { choice: "stuck", probabilities: { stuck: 0.82 }, inputTokens: 42 };
    });
    h = make({ decide });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.source.news();
    await flush();

    expect(h.log.warn).toHaveBeenCalledWith("decision", {
      moment: "news",
      reason: "stuck",
      probability: 0.82,
      tokens: 42,
      ms: 50,
    });

    const failed = make({ decide: vi.fn().mockRejectedValue(new Error("boom")) });
    failed.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await failed.source.start();
    failed.source.news();
    await flush();
    expect(failed.log.warn).toHaveBeenCalledWith("decision_failed", {
      moment: "news",
      error: "Error: boom",
    });
    expect(failed.pushed).toEqual([]);
  });

  it("blocks a refused answer until the key changes", async () => {
    const decide = vi.fn().mockResolvedValueOnce({ kind: "refused" }).mockResolvedValue(ANSWER);
    const h = make({ decide });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.source.news();
    await flush();
    expect(h.health.set).toHaveBeenCalledWith({ kind: "refused" });
    expect(decide).toHaveBeenCalledTimes(1);

    h.source.news();
    await flush();
    expect(decide).toHaveBeenCalledTimes(1);

    h.connection.key = "key-2";
    h.source.connectionChanged();
    h.source.news();
    await flush();
    expect(decide).toHaveBeenCalledTimes(2);
    expect(h.health.set).toHaveBeenLastCalledWith({ kind: "ok" });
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
    const decide = vi.fn().mockResolvedValueOnce(first).mockResolvedValue(ANSWER);
    const h = make({ decide });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.source.news();
    await flush();
    expect(h.health.set).toHaveBeenCalledWith(health);
    expect(decide).toHaveBeenCalledTimes(1);

    h.now = T0 + advance - 1;
    h.source.news();
    await flush();
    expect(decide).toHaveBeenCalledTimes(1);

    h.now = T0 + advance;
    h.source.news();
    await flush();
    expect(decide).toHaveBeenCalledTimes(2);
    expect(h.health.set).toHaveBeenLastCalledWith({ kind: "ok" });
  });

  it("keeps asking after an unreachable answer", async () => {
    const decide = vi.fn().mockResolvedValueOnce({ kind: "unreachable" }).mockResolvedValue(ANSWER);
    const h = make({ decide });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.source.news();
    await flush();
    expect(h.health.set).toHaveBeenCalledWith({ kind: "unreachable" });

    h.source.news();
    await flush();
    expect(decide).toHaveBeenCalledTimes(2);
    expect(h.health.set).toHaveBeenLastCalledWith({ kind: "ok" });
  });
});

describe("noticing source — a one-use row", () => {
  it("spends the row from onTurnSpoken only when its turn spoke text", async () => {
    const once: SpeakingReason = { ...STUCK, id: "once", once: true };
    const h = make({
      reasons: () => ({ quiet: false, entries: [once] }),
      decide: vi.fn(async () => ({
        choice: "once",
        probabilities: { once: 0.9 },
        inputTokens: 5,
      })),
    });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.source.news();
    await flush();
    expect(h.pushed).toHaveLength(1);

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
    const decide = vi.fn((_input: DecisionDecideInput, signal?: AbortSignal) => {
      signals.push(signal!);
      if (signals.length === 1) {
        return new Promise<DecisionAnswer>((resolve) => {
          releaseFirst = resolve;
        });
      }
      return Promise.resolve(ANSWER);
    });
    const h = make({ decide });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.source.news();
    await flush();
    expect(decide).toHaveBeenCalledOnce();

    h.connection.key = "key-2";
    h.source.connectionChanged();
    expect(signals[0]!.aborted).toBe(true);
    releaseFirst(ANSWER);
    await flush();
    expect(h.pushed).toEqual([]);
    expect(h.health.set).not.toHaveBeenCalled();

    h.source.news();
    await flush();
    expect(decide).toHaveBeenCalledTimes(2);
    expect(h.pushed).toHaveLength(1);
  });

  it("clears the last answer of an earlier connection and resumes when a key check writes ok", async () => {
    const unreachable = make({
      decide: vi.fn(async () => ({ kind: "unreachable" as const })),
    });
    unreachable.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await unreachable.source.start();
    unreachable.source.news();
    await flush();
    expect(unreachable.health.set).toHaveBeenCalledWith({ kind: "unreachable" });

    unreachable.connection.key = "key-2";
    unreachable.source.connectionChanged();
    expect(unreachable.health.set).toHaveBeenLastCalledWith({ kind: "ok" });

    const resetsAt = new Date(T0 + 3_600_000).toISOString();
    const usedUp = make({
      decide: vi
        .fn()
        .mockResolvedValueOnce({ kind: "used_up", resetsAt })
        .mockResolvedValue(ANSWER),
    });
    usedUp.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await usedUp.source.start();
    usedUp.source.news();
    await flush();
    expect(usedUp.decide).toHaveBeenCalledTimes(1);
    usedUp.source.news();
    await flush();
    expect(usedUp.decide).toHaveBeenCalledTimes(1);

    // The settings page's key check writes ok; the next moment asks again.
    usedUp.health.set({ kind: "ok" });
    usedUp.source.news();
    await flush();
    expect(usedUp.decide).toHaveBeenCalledTimes(2);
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

  async function heldBreak(decide: ReturnType<typeof vi.fn>): Promise<ReturnType<typeof make>> {
    const h = make({ decide: decide as never });
    h.reasons = { quiet: false, entries: [STUCK, LATE, LATE2] };
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await flush();
    return h;
  }

  it("keeps a moment that arrives during a request in flight and asks it on a later tick, once the dispatcher has seen the notice", async () => {
    let release!: (answer: DecisionAnswer) => void;
    let calls = 0;
    const decide = vi.fn(
      (_input: DecisionDecideInput, _signal?: AbortSignal): Promise<DecisionAnswer> => {
        calls++;
        if (calls === 1) {
          return new Promise<DecisionAnswer>((resolve) => {
            release = resolve;
          });
        }
        return Promise.resolve(ANSWER);
      },
    );
    const h = make({ decide });
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await flush();
    expect(decide).toHaveBeenCalledOnce();

    h.source.news();
    await flush();
    expect(decide).toHaveBeenCalledOnce();

    release(ANSWER);
    await flush();
    expect(decide).toHaveBeenCalledOnce();
    expect(h.pushed.map((e) => e.payload?.moment)).toEqual(["settle"]);

    h.now += 5_000;
    h.emit("A", "Doc");
    await flush();
    expect(decide).toHaveBeenCalledTimes(2);
  });

  it("speaks one reason when the break arrives while a later moment is being asked", async () => {
    let release!: (answer: DecisionAnswer) => void;
    const late = { choice: "late", probabilities: { late: 0.9 }, inputTokens: 5 };
    const decide = vi
      .fn()
      .mockResolvedValueOnce(late)
      .mockImplementationOnce(
        () =>
          new Promise<DecisionAnswer>((resolve) => {
            release = resolve;
          }),
      );
    const h = await heldBreak(decide);
    h.source.news();
    await flush();
    expect(decide).toHaveBeenCalledTimes(2);

    h.now += 5_000;
    h.emit("B", "Mail");
    await flush();
    expect(h.pushed).toEqual([]);

    release(ANSWER);
    await flush();
    h.now += 5_000;
    h.emit("B", "Mail");
    await flush();
    expect(h.pushed.map((e) => e.payload?.reason)).toEqual(["stuck"]);
  });

  it("keeps the first 10 minutes when a moment picks the held reason again", async () => {
    const decide = vi
      .fn()
      .mockResolvedValue({ choice: "late", probabilities: { late: 0.9 }, inputTokens: 5 });
    const h = await heldBreak(decide);
    h.now += 9 * 60_000;
    h.source.news();
    await flush();
    expect(decide).toHaveBeenCalledTimes(2);
    expect(h.log.warn).not.toHaveBeenCalledWith("reason_ended", expect.anything());

    h.now += 60_000;
    h.emit("A", "Doc");
    await flush();
    expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
      reason: "late",
      outcome: "dropped",
      why: "after 10 minutes",
    });
  });

  it("lets a now reason replace a held break reason and drops the held one", async () => {
    const decide = vi
      .fn()
      .mockResolvedValueOnce({ choice: "late", probabilities: { late: 0.9 }, inputTokens: 5 })
      .mockResolvedValue(ANSWER);
    const h = await heldBreak(decide);
    expect(decide).toHaveBeenCalledOnce();
    expect(h.pushed).toEqual([]);

    h.source.news();
    await flush();
    expect(decide).toHaveBeenCalledTimes(2);
    expect(h.pushed).toHaveLength(1);
    expect(h.pushed[0]!.payload?.reason).toBe("stuck");
    expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
      reason: "late",
      outcome: "dropped",
      why: "replaced",
    });

    h.now += 30_000;
    h.emit("A", "Doc", 60_000);
    await flush();
    expect(h.pushed).toHaveLength(1);
  });

  it("lets a new break reason replace a held one", async () => {
    const decide = vi
      .fn()
      .mockResolvedValueOnce({ choice: "late", probabilities: { late: 0.9 }, inputTokens: 5 })
      .mockResolvedValue({ choice: "late2", probabilities: { late2: 0.9 }, inputTokens: 5 });
    const h = await heldBreak(decide);

    h.source.news();
    await flush();
    expect(decide).toHaveBeenCalledTimes(2);
    expect(h.pushed).toEqual([]);
    expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
      reason: "late",
      outcome: "dropped",
      why: "replaced",
    });

    h.now += 30_000;
    h.emit("A", "Doc", 60_000);
    await flush();
    expect(h.pushed).toHaveLength(1);
    expect(h.pushed[0]!.payload).toMatchObject({ reason: "late2", label: "Still late" });
  });

  it("leaves a held break reason in place when the moment picks none", async () => {
    const decide = vi
      .fn()
      .mockResolvedValueOnce({ choice: "late", probabilities: { late: 0.9 }, inputTokens: 5 })
      .mockResolvedValue({ choice: "z_none", probabilities: { z_none: 0.9 }, inputTokens: 5 });
    const h = await heldBreak(decide);

    h.source.news();
    await flush();
    expect(decide).toHaveBeenCalledTimes(2);
    expect(h.pushed).toEqual([]);
    expect(h.log.warn).not.toHaveBeenCalledWith("reason_ended", expect.anything());

    h.now += 30_000;
    h.emit("A", "Doc", 60_000);
    await flush();
    expect(h.pushed).toHaveLength(1);
    expect(h.pushed[0]!.payload?.reason).toBe("late");
  });

  it("aborts an in-flight request for an excluded app, keeps the moment pending, and asks it after", async () => {
    const signals: AbortSignal[] = [];
    let first = true;
    const decide = vi.fn((_input: DecisionDecideInput, signal?: AbortSignal) => {
      signals.push(signal!);
      if (first) {
        first = false;
        return new Promise<DecisionAnswer>(() => {});
      }
      return Promise.resolve(ANSWER);
    });
    const h = make({ decide });
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await flush();
    expect(decide).toHaveBeenCalledOnce();

    h.excluded.add("Slack");
    h.emit("Slack", "Chat");
    await flush();
    expect(signals[0]!.aborted).toBe(true);
    expect(h.pushed).toEqual([]);

    h.now = T0 + 25_000;
    h.emit("A", "Doc");
    await flush();
    expect(decide).toHaveBeenCalledTimes(2);
    expect(h.pushed).toHaveLength(1);
  });

  it("keeps a held reason while an excluded app is in front, and drops it after 10 minutes", async () => {
    const decide = vi.fn().mockResolvedValue({
      choice: "late",
      probabilities: { late: 0.9 },
      inputTokens: 5,
    });
    const h = await heldBreak(decide);

    h.excluded.add("Slack");
    h.now += 1_000;
    h.emit("Slack", "Chat");
    await flush();
    expect(h.log.warn).not.toHaveBeenCalledWith("reason_ended", expect.anything());

    h.now = T0 + 20_000 + 600_000;
    h.emit("Slack", "Chat");
    await flush();
    expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
      reason: "late",
      outcome: "dropped",
      why: "after 10 minutes",
    });

    h.now += 30_000;
    h.emit("A", "Doc", 60_000);
    await flush();
    expect(h.pushed).toEqual([]);
  });

  it("drops a held reason after 10 minutes and logs it", async () => {
    const decide = vi.fn().mockResolvedValue({
      choice: "late",
      probabilities: { late: 0.9 },
      inputTokens: 5,
    });
    const h = await heldBreak(decide);

    h.now = T0 + 20_000 + 600_000;
    h.emit("A", "Doc", 500);
    await flush();
    expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
      reason: "late",
      outcome: "dropped",
      why: "after 10 minutes",
    });

    h.now += 30_000;
    h.emit("A", "Doc", 60_000);
    await flush();
    expect(h.pushed).toEqual([]);
  });
  it("drops a held reason when its window's app is excluded by now", async () => {
    const decide = vi.fn().mockResolvedValue({
      choice: "late",
      probabilities: { late: 0.9 },
      inputTokens: 5,
    });
    const h = await heldBreak(decide);

    h.excluded.add("A");
    h.now += 5_000;
    h.emit("B", "Mail");
    await flush();

    expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
      reason: "late",
      outcome: "dropped",
      why: "excluded",
    });
    expect(h.pushed).toEqual([]);
  });

  it("drops a held reason whose earlier window's app is excluded by now", async () => {
    const decide = vi.fn().mockResolvedValue({
      choice: "late",
      probabilities: { late: 0.9 },
      inputTokens: 5,
    });
    const h = make({ decide });
    h.reasons = { quiet: false, entries: [STUCK, LATE] };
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
    await flush();

    h.excluded.add("Slack");
    h.now += 5_000;
    h.emit("B", "Mail");
    await flush();

    expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
      reason: "late",
      outcome: "dropped",
      why: "excluded",
    });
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
    const decide = vi.fn(async () => ({
      choice: "z_none",
      probabilities: { z_none: 0.9 },
      inputTokens: 1,
    }));
    const h = make({ recent, decide });
    h.excluded.add("Slack");
    h.similar.mockResolvedValue([
      { ts: new Date(2026, 11, 22, 12).getTime(), type: "app_change", app: "Slack", title: "Chat" },
      { ts: new Date(2026, 11, 21, 12).getTime(), type: "app_change", app: "A", title: "Doc" },
    ]);
    await h.source.start();
    h.emit("A", "Doc");
    h.source.news();
    await flush();
    resolveRecent([
      { ts: T0 - 60_000, type: "app_change", app: "Slack", title: "Chat" },
      { ts: T0, type: "app_change", app: "A", title: "Doc" },
    ]);
    await flush();

    expect(h.decide).toHaveBeenCalledOnce();
    const state = h.decide.mock.calls[0]![0].state as Record<string, unknown>;
    expect(state.recent_windows).toEqual([{ app: "A", title: "Doc", minutes_ago: 0 }]);
    expect(state.similar_earlier).toEqual([{ app: "A", title: "Doc", day: "2026-12-21" }]);
  });

  it("withdraws a noticed turn when noticing turns off, pauses, or excludes its app", async () => {
    const h = make();
    const pending: BusEnvelope = {
      source: "noticing",
      event_name: "proactive.noticed",
      ts: T0,
      payload: {
        reason: "stuck",
        window: { app: "Slack", title: "Chat" },
        earlier: { app: "Notes", title: "Groceries", day: "2026-12-20" },
      },
    };

    expect(h.source.maySend?.(pending)).toBe(true);
    h.settings.enabled = false;
    expect(h.source.maySend?.(pending)).toBe(false);
    h.settings.enabled = true;
    h.settings.paused = true;
    expect(h.source.maySend?.(pending)).toBe(false);
    h.settings.paused = false;
    h.excluded.add("Slack");
    expect(h.source.maySend?.(pending)).toBe(false);
    h.excluded.delete("Slack");
    h.excluded.add("Notes");
    expect(h.source.maySend?.(pending)).toBe(false);
  });
});

describe("noticing source — held reasons read again at release", () => {
  const LATE: SpeakingReason = {
    ...STUCK,
    id: "late",
    label: "Overdoing it",
    applies: "You work late.",
    timing: "break",
  };

  async function held(): Promise<ReturnType<typeof make>> {
    const h = make({
      decide: vi.fn(async () => ({
        choice: "late",
        probabilities: { late: 0.9 },
        inputTokens: 5,
      })),
    });
    h.reasons = { quiet: false, entries: [LATE] };
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await flush();
    return h;
  }

  it("speaks an edited row with its current text at release", async () => {
    const h = await held();
    h.reasons = {
      quiet: false,
      entries: [{ ...LATE, label: "Still late", applies: "Edited applies." }],
    };
    h.now += 30_000;
    h.emit("A", "Doc", 60_000);
    await flush();
    expect(h.pushed).toHaveLength(1);
    expect(h.pushed[0]!.payload).toMatchObject({
      reason: "late",
      label: "Still late",
      applies: "Edited applies.",
    });
  });

  it.each([
    ["removed", []],
    ["turned off", [{ ...LATE, enabled: false }]],
  ] as const)("drops a held reason when its row is %s", async (_name, entries) => {
    const h = await held();
    h.reasons = { quiet: false, entries: entries as unknown as SpeakingReason[] };
    h.now += 30_000;
    h.emit("A", "Doc", 60_000);
    await flush();
    expect(h.pushed).toEqual([]);
    expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
      reason: "late",
      outcome: "dropped",
      why: "row gone",
    });
  });
});

describe("noticing source — stop, waited members, options and logs", () => {
  it("starts no request from news or quiet after stop", async () => {
    const h = make();
    h.reasons = { quiet: true, entries: [STUCK] };
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.source.stop();
    h.source.news();
    h.source.quiet();
    await flush();
    expect(h.decide).not.toHaveBeenCalled();
    expect(h.log.warn).not.toHaveBeenCalled();
  });

  it("spends a noticed candidate that rode a user turn as a waited member without storing her line", async () => {
    const waitedRow: SpeakingReason = { ...STUCK, id: "waited", once: true };
    const h = make({
      reasons: () => ({ quiet: false, entries: [waitedRow] }),
      decide: vi.fn(async () => ({
        choice: "z_none",
        probabilities: { z_none: 0.9 },
        inputTokens: 1,
      })),
    });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    const turn: BusEnvelope = {
      source: "user_input_source",
      event_name: "user.text_submitted",
      ts: T0,
      payload: { waited: [NOTICE_ENV(T0, "waited")] },
    };

    h.source.onTurnSpoken(turn, false);
    expect(h.spendReason).not.toHaveBeenCalled();
    h.source.onTurnSpoken(turn, true);
    expect(h.spendReason).toHaveBeenCalledExactlyOnceWith("waited");

    h.source.news();
    await flush();
    expect(h.decide).toHaveBeenCalledOnce();
    const state = h.decide.mock.calls[0]![0].state as Record<string, unknown>;
    expect(state.recent_lines).toEqual([]);
  });

  it.each([
    "refused",
    "used_up",
    "unreachable",
  ] as const)("logs a failed request's kind %s without reason none", async (kind) => {
    const h = make({
      decide: vi.fn(async () => (kind === "used_up" ? { kind } : { kind })),
    });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.source.news();
    await flush();
    expect(h.log.warn).toHaveBeenCalledWith("decision", {
      moment: "news",
      kind,
      probability: 0,
      tokens: 0,
      ms: 0,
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

  it("ends an option description at applies when the row has no when-not text", async () => {
    const plain: SpeakingReason = { ...STUCK, id: "plain", skips: "   " };
    const h = make({
      reasons: () => ({ quiet: false, entries: [plain] }),
      decide: vi.fn(async () => ({
        choice: "z_none",
        probabilities: { z_none: 0.9 },
        inputTokens: 1,
      })),
    });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.source.news();
    await flush();
    expect(h.decide).toHaveBeenCalledOnce();
    expect(h.decide.mock.calls[0]![0].options).toEqual({
      plain: "The same error comes back.",
    });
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
    await flush();
    expect(decide).toHaveBeenCalledOnce();

    h.source.news();
    await flush();
    h.source.activityDeleted();
    expect(signals[0]!.aborted).toBe(true);

    h.recent.mockResolvedValue([]);
    h.now += 25_000;
    h.emit("A", "Doc");
    await flush();
    expect(decide).toHaveBeenCalledOnce();
    expect(h.pushed).toEqual([]);
  });

  it("clears the held reason and logs it as dropped because of the delete", async () => {
    const h = make({
      decide: vi.fn(async () => ({
        choice: "late",
        probabilities: { late: 0.9 },
        inputTokens: 5,
      })),
    });
    h.reasons = { quiet: false, entries: [LATE] };
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await flush();

    h.source.activityDeleted();
    expect(h.log.warn).toHaveBeenCalledWith("reason_ended", {
      reason: "late",
      outcome: "dropped",
      why: "deleted",
    });
    h.now += 30_000;
    h.emit("A", "Doc", 60_000);
    await flush();
    expect(h.pushed).toEqual([]);
  });
  it("clears her stored lines when the record is deleted", async () => {
    const decide = vi.fn(async () => ({
      choice: "z_none",
      probabilities: { z_none: 0.9 },
      inputTokens: 1,
    }));
    const h = make({ decide });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.source.onTurnSpoken(NOTICE_ENV(T0, "stuck"), true);
    h.source.activityDeleted();
    h.source.news();
    await flush();

    expect(h.decide).toHaveBeenCalledOnce();
    const state = h.decide.mock.calls[0]![0].state as Record<string, unknown>;
    expect(state.recent_lines).toEqual([]);
  });
});

describe("noticing source — readiness bars", () => {
  it.each([
    ["a low row under the bar", "low", 0.89, 0],
    ["a low row at the bar", "low", 0.9, 1],
    ["a high row under the bar", "high", 0.59, 0],
    ["a high row at the bar", "high", 0.6, 1],
  ] as const)("checks the readiness bar for %s", async (_name, readiness, probability, pushes) => {
    const row: SpeakingReason = { ...STUCK, id: "bar", label: "Bar", readiness };
    const h = make({
      reasons: () => ({ quiet: false, entries: [row] }),
      decide: vi.fn(async () => ({
        choice: "bar",
        probabilities: { bar: probability },
        inputTokens: 5,
      })),
    });
    h.recent.mockResolvedValue([{ ts: T0, type: "app_change", app: "A", title: "Doc" }]);
    await h.source.start();
    h.source.news();
    await flush();
    expect(h.decide).toHaveBeenCalledOnce();
    expect(h.pushed).toHaveLength(pushes);
    if (pushes === 1) expect(h.pushed[0]!.payload?.reason).toBe("bar");
  });
});
