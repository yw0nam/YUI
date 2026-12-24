/** noticing-source.reasons.test.ts — one noul question per enabled row, the picked row and the state facts. */

import { describe, expect, it, type Mock, vi } from "vitest";
import type { BusEnvelope } from "../../../dispatcher/core/event-bus";
import type { ActivityEntry, ActivityFacts } from "../../../io/activity/activity-client";
import type { DecisionAnswer, DecisionDecideInput } from "../../../io/decision/decision-client";
import type { OsEventListen, OsEventPayload } from "../../../io/window/tauri-listen";
import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";
import type { NoticingSettings } from "../../../settings/noticing/noticing-settings";
import type {
  SpeakingReason,
  SpeakingReasonsSettings,
} from "../../../settings/noticing/speaking-reasons-settings";
import { createNoticingSource, type NoticingSourceDeps } from "./noticing-source";

const T0 = new Date(2026, 11, 23, 15, 30).getTime();
const APPLIES = "Does the following describe the user's situation now?";
const IS_TRUE = "Is the following true?";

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

interface AnswerPick {
  row: SpeakingReason;
  applies?: number | null;
  skips?: number | null;
}

function answerFor(
  input: DecisionDecideInput,
  picks: readonly AnswerPick[],
  inputTokens = 10,
): DecisionAnswer {
  const probabilities: Record<string, number> = {};
  for (const { row: item, applies, skips = 0 } of picks) {
    if (applies !== undefined && applies !== null) {
      for (const id of questionIds(input, `${APPLIES} ${item.applies}`))
        probabilities[id] = applies;
    }
    if (item.skips.trim() !== "" && skips !== null) {
      for (const id of questionIds(input, `${IS_TRUE} ${item.skips}`)) probabilities[id] = skips;
    }
  }
  return { probabilities, inputTokens };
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

async function flush(): Promise<void> {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

function make(over: Partial<NoticingSourceDeps> = {}) {
  let clock = T0;
  const pushed: BusEnvelope[] = [];
  const settings: NoticingSettings = {
    enabled: true,
    paused: false,
    sendConversation: false,
    provider: "google",
    address: { google: "", alibaba: "" },
    accepted: { google: true, alibaba: false },
  };
  let reasons: SpeakingReasonsSettings = { quiet: false, entries: [row("stuck")] };
  let healthValue: DecisionHealth = { kind: "ok" };
  const health = {
    get: () => healthValue,
    set: vi.fn((next: DecisionHealth) => {
      healthValue = next;
    }),
  };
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
  const chosenFacts = (over.facts ?? facts) as unknown as Mock & typeof facts;
  const chosenSimilar = (over.similar ?? similar) as unknown as Mock & typeof similar;
  const source = createNoticingSource({
    bus: {
      push: (env) => {
        pushed.push(env);
        return true;
      },
    },
    canStart: () => true,
    decide: chosenDecide,
    now: () => clock,
    listen: listen.listen,
    settings: () => settings,
    reasons: () => reasons,
    health,
    isExcluded: () => false,
    presentMaxIdleMs: () => 180_000,
    recent,
    similar: chosenSimilar,
    facts: chosenFacts,
    getWaitingThreadTitles: () => [],
    getConversation: () => undefined,
    getCardText: () => "",
    spendReason: vi.fn(),
    logger: log,
    lull: { isInLull: () => false, subscribe: () => () => {} },
    agentConnected: () => true,
    ...over,
  });
  return {
    source,
    pushed,
    decide: chosenDecide,
    facts: chosenFacts,
    similar: chosenSimilar,
    log,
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
  };
}

describe("noticing source — speaking reason questions", () => {
  it("asks each enabled row whether it applies, and its own when-not text as a second question", async () => {
    const withSkips = row("with", { skips: "You compare two files." });
    const withoutSkips = row("plain", { skips: "   " });
    const h = make({
      decide: vi.fn(async (input: DecisionDecideInput) =>
        answerFor(input, [{ row: withSkips, applies: 0.9 }]),
      ) as never,
    });
    h.reasons = { quiet: false, entries: [withSkips, withoutSkips] };
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await flush();

    const input = h.decide.mock.calls[0]![0] as DecisionDecideInput;
    expect(Object.values(input.questions ?? {}).sort()).toEqual(
      [
        `${APPLIES} ${withSkips.applies}`,
        `${IS_TRUE} ${withSkips.skips}`,
        `${APPLIES} ${withoutSkips.applies}`,
      ].sort(),
    );
    expect(h.pushed.map((env) => env.payload?.reason)).toEqual(["with"]);
  });

  it("picks the highest row above its bar, dropping when-not answers at one half or missing", async () => {
    const unanswered = row("unanswered");
    const cancelled = row("cancelled", { skips: "Stop." });
    const silent = row("silent", { skips: "Quiet." });
    const winner = row("winner", { skips: "Not." });
    const exact = row("exact", { skips: "Edge." });
    const h = make({
      decide: vi.fn(async (input: DecisionDecideInput) =>
        answerFor(input, [
          { row: cancelled, applies: 0.95, skips: 0.5 },
          { row: silent, applies: 0.99, skips: null },
          { row: winner, applies: 0.8, skips: 0.49 },
          { row: exact, applies: 0.75, skips: 0.1 },
        ]),
      ) as never,
    });
    h.reasons = { quiet: false, entries: [unanswered, cancelled, silent, winner, exact] };
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await flush();

    expect(h.pushed.map((env) => env.payload?.reason)).toEqual(["winner"]);
  });

  it("breaks a tie between rows at the same probability by list order", async () => {
    const first = row("first", { skips: "" });
    const second = row("second", { skips: "" });
    const h = make({
      decide: vi.fn(async (input: DecisionDecideInput) =>
        answerFor(input, [
          { row: first, applies: 0.8 },
          { row: second, applies: 0.8 },
        ]),
      ) as never,
    });
    h.reasons = { quiet: false, entries: [first, second] };
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await flush();

    expect(h.pushed.map((env) => env.payload?.reason)).toEqual(["first"]);
  });

  it.each([
    [
      "removed",
      (h: ReturnType<typeof make>) => {
        h.reasons = { quiet: false, entries: [] };
      },
    ],
    [
      "turned off",
      (h: ReturnType<typeof make>) => {
        h.reasons = { quiet: false, entries: [{ ...row("stuck"), enabled: false }] };
      },
    ],
    [
      "edited",
      (h: ReturnType<typeof make>) => {
        h.reasons = {
          quiet: false,
          entries: [{ ...row("stuck"), applies: "Edited applies." }],
        };
      },
    ],
  ] as const)("drops the answer when its row is %s while the model answers", async (_name, change) => {
    let release!: (answer: DecisionAnswer) => void;
    let asked!: DecisionDecideInput;
    const decide = vi.fn((input: DecisionDecideInput) => {
      asked = input;
      return new Promise<DecisionAnswer>((resolve) => {
        release = resolve;
      });
    });
    const h = make({ decide: decide as never });
    const stuck = row("stuck");
    h.reasons = { quiet: false, entries: [stuck] };
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await flush();
    expect(decide).toHaveBeenCalledOnce();
    expect(asked.questions).toEqual(expect.any(Object));
    const answer = answerFor(asked, [{ row: stuck, applies: 0.9 }]);
    change(h);
    release(answer);
    await flush();

    expect(h.pushed).toEqual([]);
  });

  it.each([
    ["moved to another app", "B", "Mail", 0],
    ["stayed on the asked app with another title", "A", "Other", 1],
  ] as const)("checks the front window after the answer: %s", async (_name, app, title, pushes) => {
    let release!: (answer: DecisionAnswer) => void;
    let asked!: DecisionDecideInput;
    const decide = vi.fn((input: DecisionDecideInput) => {
      asked = input;
      return new Promise<DecisionAnswer>((resolve) => {
        release = resolve;
      });
    });
    const h = make({ decide: decide as never });
    const stuck = row("stuck");
    h.reasons = { quiet: false, entries: [stuck] };
    await h.source.start();
    h.emit("A", "Doc");
    h.now = T0 + 20_000;
    h.emit("A", "Doc");
    await flush();
    expect(decide).toHaveBeenCalledOnce();
    expect(asked.questions).toEqual(expect.any(Object));
    const answer = answerFor(asked, [{ row: stuck, applies: 0.9 }]);
    h.now += 5_000;
    h.emit(app, title);
    await flush();
    release(answer);
    await flush();

    expect(h.pushed.map((env) => env.payload?.reason)).toEqual(pushes === 0 ? [] : ["stuck"]);
  });

  it.each([
    ["at the bars", 180, 5, 4, true],
    ["under the bars", 179, 4, 5, false],
  ] as const)("sends the state facts: %s", async (_name, worked, days, hour, expected) => {
    const facts = vi.fn(async () => ({ worked_minutes: worked, days_seen: days }));
    const decide = vi.fn(async () => ({ kind: "unreachable" as const }));
    const h = make({ facts, decide: decide as never });
    const base = new Date(2026, 11, 23, hour, 30).getTime();
    await h.source.start();
    h.now = base;
    h.emit("A", "Doc");
    h.now = base + 20_000;
    h.emit("A", "Doc");
    await flush();

    const state = h.decide.mock.calls[0]![0].state as Record<string, unknown>;
    expect(state).toMatchObject({
      worked_over_three_hours_without_a_break: expected,
      past_midnight: expected,
      same_window_seen_on_five_or_more_days: expected,
    });
    expect(state).not.toHaveProperty("recent_lines");
    expect(facts).toHaveBeenCalledWith("A", "Doc");
  });

  it("asks the activity record for facts beside the similar windows, before asking the model", async () => {
    const calls: string[] = [];
    const similar = vi.fn(async () => {
      calls.push("similar");
      return [];
    });
    const facts = vi.fn(async () => {
      calls.push("facts");
      return { worked_minutes: 0, days_seen: 0 };
    });
    const decide = vi.fn(async (input: DecisionDecideInput) => {
      calls.push("decide");
      return answerFor(input, [{ row: row("stuck"), applies: 0.9 }]);
    });
    const h = make({ similar, facts, decide: decide as never });
    await h.source.start();
    h.emit("A", "Doc");
    h.now += 20_000;
    h.emit("A", "Doc");
    await flush();

    expect(similar).toHaveBeenCalledWith("Doc");
    expect(facts).toHaveBeenCalledWith("A", "Doc");
    expect(calls.indexOf("facts")).toBeLessThan(calls.indexOf("decide"));
    expect(h.pushed.map((env) => env.payload?.reason)).toEqual(["stuck"]);
  });

  it("logs the picked reason, probability, tokens, ms and the number of questions asked", async () => {
    const decide = vi.fn(async (input: DecisionDecideInput) =>
      answerFor(input, [{ row: row("stuck"), applies: 0.82 }], 42),
    );
    const h = make({ decide: decide as never });
    await h.source.start();
    h.emit("A", "Doc");
    h.now += 20_000;
    h.emit("A", "Doc");
    await flush();

    expect(h.log.warn).toHaveBeenCalledWith("decision", {
      moment: "settle",
      reason: "stuck",
      probability: 0.82,
      tokens: 42,
      ms: 0,
      asked: 2,
    });

    const failed = make({ decide: vi.fn(async () => ({ kind: "refused" as const })) as never });
    await failed.source.start();
    failed.emit("A", "Doc");
    failed.now += 20_000;
    failed.emit("A", "Doc");
    await flush();
    expect(failed.log.warn).toHaveBeenCalledWith("decision", {
      moment: "settle",
      kind: "refused",
      probability: 0,
      tokens: 0,
      ms: 0,
      asked: 2,
    });
  });
});
