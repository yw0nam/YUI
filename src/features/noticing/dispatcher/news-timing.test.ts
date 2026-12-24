/** One now-or-later question per batched signal group, asked while noticing takes over. */

import { describe, expect, it, type Mock, vi } from "vitest";
import type { SignalGroup } from "../../../contract";
import type {
  DecisionAnswer,
  DecisionDecideInput,
  DecisionFailure,
} from "../../../io/decision/decision-client";
import type { Logger } from "../../../logger";
import type { DecisionHealth } from "../../../settings/noticing/decision-health-settings";
import { createNewsTiming, type NewsTimingDeps } from "./news-timing";

const T0 = new Date(2026, 11, 24, 12, 0).getTime();
const OCC1 = T0 - 60_000;
const OCC2 = T0 - 30_000;

const QUESTION = {
  now: {
    instructions: "Must the user know this news right now, stopping what they are doing?",
    criteria: {
      true: "Knowing it a few minutes late makes loss or damage grow, someone is waiting for an answer now, or the user asked to be told at once.",
      false:
        "It can be told with other news when the work pauses. It is advertising, progress, or a notice that has come often before.",
    },
  },
};

function group(
  over: Partial<SignalGroup["envelope"]> = {},
  items = [{ body: "SECRET" }],
): SignalGroup {
  return {
    envelope: {
      source: "메일",
      event_type: "mail",
      delivery: "batched",
      event_id: "m1",
      occurred_at: OCC1,
      label: "긴급: 결제",
      ...over,
    },
    items,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

function logger(): Logger & { warn: ReturnType<typeof vi.fn> } {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never;
}

type Decide = (
  input: DecisionDecideInput,
  signal?: AbortSignal,
) => Promise<DecisionAnswer | DecisionFailure>;

function make(over: Partial<NewsTimingDeps> = {}) {
  let active = true;
  let enabled = true;
  let takingOver = true;
  let window: { app: string; title: string } | null = { app: "VS Code", title: "refund.ts" };
  let conversation: string[] | undefined = ["사용자: 환불 API 끝나면 바로 알려줘."];
  let excluded = false;
  let health: DecisionHealth = { kind: "ok" };
  const healthStore = {
    get: () => health,
    set: vi.fn((next: DecisionHealth) => {
      health = next;
    }),
  };
  const decide = vi.fn(
    async (
      _input: DecisionDecideInput,
      _signal?: AbortSignal,
    ): Promise<DecisionAnswer | DecisionFailure> => ({
      probabilities: { now: 0.8 },
      inputTokens: 10,
    }),
  );
  const counts = {
    record: vi.fn(async (_source: string, _title: string, _occurredAt: number) => {}),
    count: vi.fn(async (_source: string, _title: string, _occurredAt: number) => 2),
    clear: vi.fn(),
  };
  const promote = vi.fn();
  const log = logger();
  const chosenDecide = (over.decide ?? decide) as Mock<Decide>;
  const timing = createNewsTiming({
    decide: chosenDecide,
    health: healthStore,
    counts,
    isActive: () => active,
    isEnabled: () => enabled,
    takesOver: () => takingOver,
    isExcluded: () => excluded,
    getWindow: () => window,
    getConversation: () => conversation,
    conversationOn: () => conversation !== undefined,
    promote,
    now: () => T0,
    logger: log,
    ...over,
  });
  return {
    timing,
    decide: chosenDecide,
    counts,
    promote,
    healthStore,
    log,
    setActive: (next: boolean) => {
      active = next;
    },
    setEnabled: (next: boolean) => {
      enabled = next;
    },
    setTakingOver: (next: boolean) => {
      takingOver = next;
    },
    setWindow: (next: { app: string; title: string } | null) => {
      window = next;
    },
    setConversation: (next: string[] | undefined) => {
      conversation = next;
    },
    setExcluded: (next: boolean) => {
      excluded = next;
    },
  };
}

describe("news timing", () => {
  it("asks the now question with the message, window and conversation, and promotes the group", async () => {
    const h = make();
    h.timing.onGroup(group());
    await flush();

    expect(h.decide).toHaveBeenCalledOnce();
    const input = h.decide.mock.calls[0]![0];
    expect(input).toEqual({
      state: {
        message: {
          from: "메일",
          title: "긴급: 결제",
          times_same_notice_came_in_7_days: 2,
        },
        window_now: { app: "VS Code", title: "refund.ts" },
        recent_conversation: ["사용자: 환불 API 끝나면 바로 알려줘."],
      },
      questions: QUESTION,
    });
    expect(JSON.stringify(input.state)).not.toContain("SECRET");
    expect(h.counts.record).toHaveBeenCalledWith("메일", "긴급: 결제", OCC1);
    expect(h.promote).toHaveBeenCalledWith("m1", OCC1);
    expect(h.log.warn).toHaveBeenCalledWith("news_timing", { probability: 0.8, now: true });
  });

  it("leaves recent_conversation out when no conversation is offered", async () => {
    const h = make();
    h.setConversation(undefined);
    h.timing.onGroup(group());
    await flush();

    const state = h.decide.mock.calls[0]![0].state as Record<string, unknown>;
    expect(state).not.toHaveProperty("recent_conversation");
  });

  it("aborts a request in flight when the conversation switch turns off", async () => {
    const signals: AbortSignal[] = [];
    const h = make({
      decide: vi.fn((_input: DecisionDecideInput, signal?: AbortSignal) => {
        signals.push(signal!);
        return new Promise<DecisionAnswer>(() => {});
      }) as never,
    });
    h.timing.onGroup(group());
    await flush();
    expect(signals[0]!.aborted).toBe(false);

    h.setConversation(undefined);
    h.timing.settingsChanged();
    expect(signals[0]!.aborted).toBe(true);
  });

  it("leaves window_now out when the front app is excluded", async () => {
    const h = make();
    h.setExcluded(true);
    h.timing.onGroup(group());
    await flush();

    const state = h.decide.mock.calls[0]![0].state as Record<string, unknown>;
    expect(state).toEqual({
      message: { from: "메일", title: "긴급: 결제", times_same_notice_came_in_7_days: 2 },
      recent_conversation: ["사용자: 환불 API 끝나면 바로 알려줘."],
    });
  });

  it("does not ask for a group with no label, or when noticing is off or not taking over", async () => {
    const h = make({
      decide: vi.fn(async () => ({ probabilities: { now: 0.1 }, inputTokens: 1 })),
    });
    h.timing.onGroup(group());
    await flush();
    expect(h.decide).toHaveBeenCalledTimes(1);

    h.timing.onGroup(group({ event_id: "m2", occurred_at: OCC2, label: undefined }));
    await flush();
    expect(h.decide).toHaveBeenCalledTimes(1);

    h.setActive(false);
    h.timing.onGroup(group({ event_id: "m3", occurred_at: OCC2 }));
    await flush();
    expect(h.decide).toHaveBeenCalledTimes(1);
    expect(h.counts.record).toHaveBeenCalledTimes(1);

    h.setActive(true);
    h.setTakingOver(false);
    h.timing.onGroup(group({ event_id: "m4", occurred_at: OCC2 }));
    await flush();
    expect(h.decide).toHaveBeenCalledTimes(1);
  });

  it("promotes only at 0.5 or more and waits below or with no answer", async () => {
    const outcomes: Array<{ probability: number | null; promoted: boolean; logged: unknown }> = [];
    for (const probability of [0.5, 0.49, null] as const) {
      const h = make({
        decide: vi.fn(
          async (): Promise<DecisionAnswer> => ({
            probabilities: probability === null ? {} : { now: probability },
            inputTokens: 1,
          }),
        ),
      });
      h.timing.onGroup(group());
      await flush();
      outcomes.push({
        probability,
        promoted: h.promote.mock.calls.length > 0,
        logged: h.log.warn.mock.calls.find(([event]) => event === "news_timing")?.[1],
      });
    }
    expect(outcomes).toEqual([
      { probability: 0.5, promoted: true, logged: { probability: 0.5, now: true } },
      { probability: 0.49, promoted: false, logged: { probability: 0.49, now: false } },
      { probability: null, promoted: false, logged: { probability: 0, now: false } },
    ]);
  });

  it("notes a failure in the decision health and leaves the group waiting", async () => {
    const cases: DecisionFailure[] = [{ kind: "refused" }, { kind: "unreachable" }];
    const seen: unknown[] = [];
    for (const failure of cases) {
      const h = make({ decide: vi.fn(async () => failure) });
      h.timing.onGroup(group());
      await flush();
      seen.push({
        health: h.healthStore.set.mock.calls[0]?.[0],
        promoted: h.promote.mock.calls.length > 0,
      });
    }
    expect(seen).toEqual([
      { health: { kind: "refused" }, promoted: false },
      { health: { kind: "unreachable" }, promoted: false },
    ]);
  });

  it("aborts and forgets on a connection change without writing the old failure to health", async () => {
    const signals: AbortSignal[] = [];
    const h0 = make();
    expect(h0.timing.connectionChanged).toBeTypeOf("function");
    let resolve!: (answer: DecisionAnswer | DecisionFailure) => void;
    const h = make({
      decide: vi.fn((_input: DecisionDecideInput, signal?: AbortSignal) => {
        signals.push(signal!);
        if (signals.length === 1) {
          return new Promise<DecisionAnswer | DecisionFailure>((r) => (resolve = r));
        }
        return Promise.resolve({ probabilities: { now: 0.2 }, inputTokens: 1 });
      }) as never,
    });
    h.timing.onGroup(group());
    await flush();
    expect(signals[0]!.aborted).toBe(false);

    h.timing.connectionChanged();
    expect(signals[0]!.aborted).toBe(true);
    resolve({ kind: "refused" });
    await flush();
    expect(h.healthStore.set).not.toHaveBeenCalled();

    h.timing.onGroup(group());
    await flush();
    expect(h.decide).toHaveBeenCalledTimes(2);
  });

  it("loses promotion when noticing no longer may ask", async () => {
    const unpromote = vi.fn();
    const h = make();
    expect(h.timing.bindUnpromote).toBeTypeOf("function");
    h.timing.bindUnpromote(unpromote);
    h.timing.onGroup(group());
    await flush();
    expect(h.promote).toHaveBeenCalledWith("m1", OCC1);
    expect(unpromote).not.toHaveBeenCalled();

    h.setTakingOver(false);
    h.timing.conditionsChanged();
    expect(unpromote).toHaveBeenCalledOnce();

    const stopped = make();
    const unpromoteStopped = vi.fn();
    stopped.timing.bindUnpromote(unpromoteStopped);
    stopped.timing.onGroup(group());
    await flush();
    stopped.setActive(false);
    stopped.timing.settingsChanged();
    expect(unpromoteStopped).toHaveBeenCalledOnce();
  });

  it("asks one group at a time, uses the newest state queued for it, and asks once per occurred_at", async () => {
    const first = deferred<DecisionAnswer>();
    const second = deferred<DecisionAnswer>();
    const answers = [first, second];
    const h = make({
      decide: vi.fn(async () => {
        const next = answers.shift();
        if (next) return next.promise;
        return { probabilities: { now: 0.1 }, inputTokens: 1 };
      }),
    });

    h.timing.onGroup(group({ event_id: "m1", label: "one" }));
    await flush();
    expect(h.decide).toHaveBeenCalledTimes(1);

    h.timing.onGroup(group({ event_id: "m2", label: "two", occurred_at: OCC2 }));
    h.timing.onGroup(group({ event_id: "m2", label: "two newest", occurred_at: OCC2 }));
    await flush();
    expect(h.decide).toHaveBeenCalledTimes(1);

    first.resolve({ probabilities: { now: 0.8 }, inputTokens: 1 });
    await flush();
    expect(h.decide).toHaveBeenCalledTimes(2);
    const secondState = h.decide.mock.calls[1]![0].state as {
      message: { title: string };
    };
    expect(secondState.message.title).toBe("two newest");
    second.resolve({ probabilities: { now: 0.8 }, inputTokens: 1 });
    await flush();
    expect(h.promote.mock.calls).toEqual([
      ["m1", OCC1],
      ["m2", OCC2],
    ]);

    h.timing.onGroup(group({ event_id: "m1", label: "one changed", occurred_at: OCC1 }));
    await flush();
    expect(h.decide).toHaveBeenCalledTimes(2);

    h.timing.onGroup(group({ event_id: "m1", label: "one again", occurred_at: OCC2 }));
    await flush();
    expect(h.decide).toHaveBeenCalledTimes(3);
  });

  it("aborts and forgets on pause, off, or an activity delete, and clears counts only when off or deleted", async () => {
    const scenarios = ["paused", "off", "deleted"] as const;
    const outcomes: Array<{ aborted: boolean; cleared: number; promoted: number }> = [];
    for (const scenario of scenarios) {
      const answer = deferred<DecisionAnswer>();
      let signal: AbortSignal | undefined;
      const h = make({
        decide: vi.fn(async (_input: DecisionDecideInput, s?: AbortSignal) => {
          signal = s;
          return answer.promise;
        }),
      });
      h.timing.onGroup(group());
      await flush();
      if (scenario === "deleted") {
        h.timing.activityDeleted();
      } else {
        h.setActive(false);
        if (scenario === "off") h.setEnabled(false);
        h.timing.settingsChanged();
      }
      answer.resolve({ probabilities: { now: 0.9 }, inputTokens: 1 });
      await flush();
      outcomes.push({
        aborted: signal?.aborted === true,
        cleared: h.counts.clear.mock.calls.length,
        promoted: h.promote.mock.calls.length,
      });
    }
    expect(outcomes).toEqual([
      { aborted: true, cleared: 0, promoted: 0 },
      { aborted: true, cleared: 1, promoted: 0 },
      { aborted: true, cleared: 1, promoted: 0 },
    ]);
  });
});
