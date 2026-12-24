/** decision-client.noul.test.ts — noul questions and split requests. */

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createDecisionClient,
  type DecisionAnswer,
  type DecisionConnection,
} from "./decision-client";

const ALIBABA_ADDRESS = "https://token-plan.ap-southeast-1.maas.aliyuncs.com";
const KEY = "test-key";
const signal = new AbortController().signal;

type RecordedCall = {
  url: string;
  init: RequestInit;
  body: Record<string, unknown> | undefined;
};

function alibaba(key = KEY): DecisionConnection {
  return { provider: "alibaba", address: ALIBABA_ADDRESS, key };
}

function google(key = KEY): DecisionConnection {
  return { provider: "google", key };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function recordFetch(
  reply: (body: Record<string, unknown> | undefined) => Response | Promise<Response>,
) {
  const calls: RecordedCall[] = [];
  const fetchImpl: typeof globalThis.fetch = (input, init) => {
    const body =
      init?.body === undefined
        ? undefined
        : (JSON.parse(String(init.body)) as Record<string, unknown>);
    calls.push({ url: String(input), init: init ?? {}, body });
    return Promise.resolve(reply(body));
  };
  return { fetchImpl, calls };
}

async function settle<T>(promise: Promise<T>): Promise<{ value: T } | { error: unknown }> {
  return promise.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
}

function questions(count: number): Record<string, string> {
  return Object.fromEntries(Array.from({ length: count }, (_, i) => [`q${i}`, `Question ${i}?`]));
}

describe("decision noul questions", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["Google", google()],
    ["Alibaba Cloud", alibaba()],
  ])("sends %s what yes and no mean beside a question that says so", async (_name, connection) => {
    const { fetchImpl, calls } = recordFetch(() => jsonResponse({ answers: { now: { noul: 1 } } }));
    const now = {
      instructions: "Must the user know now?",
      criteria: { true: "Someone waits.", false: "It can wait." },
    };

    const answer = await createDecisionClient(connection, { fetch: fetchImpl }).decide(
      { state: {}, questions: { now } },
      signal,
    );

    expect(calls[0]?.body?.questions).toEqual({ now: { type: "noul", ...now } });
    expect(answer).toMatchObject({ probabilities: { now: 1 } });
  });

  it("leaves out an answer that is missing or not a number from 0 to 1", async () => {
    const asked = { a: "A?", b: "B?", c: "C?", d: "D?", e: "E?", f: "F?" };
    const { fetchImpl } = recordFetch(() =>
      jsonResponse({
        answers: {
          a: { type: "noul", noul: 0.4 },
          b: { type: "noul", noul: 1.2 },
          c: { type: "noul", noul: -0.1 },
          d: { type: "noul", noul: "0.5" },
          e: { type: "noul" },
        },
        usage: { input_tokens: 12 },
      }),
    );

    const outcome = await settle(
      createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
        { state: {}, questions: asked },
        signal,
      ),
    );

    expect(outcome).toEqual({ value: { probabilities: { a: 0.4 }, inputTokens: 12 } });
  });

  it.each([
    ["Alibaba Cloud", 16, 17, alibaba()],
    ["Google", 1000, 1001, google()],
  ] as const)("splits %s's questions into requests of at most %i", async (_name, limit, total, connection) => {
    const asked = questions(total);
    const { fetchImpl, calls } = recordFetch((body) => {
      const ids = Object.keys((body?.questions as object) ?? {});
      return jsonResponse({
        answers: Object.fromEntries(ids.map((id) => [id, { type: "noul", noul: 0.5 }])),
        usage: { input_tokens: ids.length, total_input_tokens: ids.length },
      });
    });

    const outcome = await settle(
      createDecisionClient(connection, { fetch: fetchImpl }).decide(
        { state: {}, questions: asked },
        signal,
      ),
    );

    expect(outcome).toEqual({
      value: { probabilities: expect.any(Object), inputTokens: total },
    });
    const answer = (outcome as { value: DecisionAnswer }).value;
    expect(Object.keys(answer.probabilities)).toHaveLength(total);
    expect(calls).toHaveLength(2);
    expect(calls.map((call) => Object.keys((call.body?.questions as object) ?? {}).length)).toEqual(
      [limit, total - limit],
    );
  });

  it("sends questions past one request in parallel and sums their answers and tokens", async () => {
    const asked = questions(17);
    const requests: string[][] = [];
    const pending: Array<() => void> = [];
    const fetchImpl: typeof globalThis.fetch = (_input, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const ids = Object.keys((body.questions as object) ?? {});
      const index = requests.push(ids) - 1;
      return new Promise<Response>((resolve) => {
        pending.push(() =>
          resolve(
            jsonResponse({
              answers: Object.fromEntries(
                ids.map((id) => [id, { type: "noul", noul: index === 0 ? 0.7 : 0.3 }]),
              ),
              usage: { input_tokens: index === 0 ? 11 : 13 },
            }),
          ),
        );
      });
    };
    const running = createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
      { state: {}, questions: asked },
      signal,
    );
    const outcome = settle(running);
    for (let i = 0; i < 20 && pending.length < 2; i++) await Promise.resolve();

    expect(pending).toHaveLength(2);
    for (const resolve of pending) resolve();

    expect(await outcome).toEqual({
      value: {
        probabilities: {
          ...Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`q${i}`, 0.7])),
          q16: 0.3,
        },
        inputTokens: 24,
      },
    });
    expect(requests.map((ids) => ids.length)).toEqual([16, 1]);
  });

  it.each([
    { count: 1, label: "one question" },
    { count: 17, label: "seventeen questions" },
  ])("puts $label under one 8 s deadline with no retry", async ({ count }) => {
    vi.useFakeTimers();
    const asked = questions(count);
    const signals: AbortSignal[] = [];
    let fetches = 0;
    const fetchImpl: typeof globalThis.fetch = (_input, init) => {
      fetches++;
      signals.push(init?.signal ?? new AbortController().signal);
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    };
    const outcome = settle(
      createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
        { state: {}, questions: asked },
        signal,
      ),
    );
    const expectedFetches = count > 16 ? 2 : 1;
    // The poll interval is 0 so waitFor does not advance the faked clock.
    await vi.waitFor(() => expect(fetches).toBe(expectedFetches), { interval: 0 });

    let done = false;
    void outcome.then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(7_999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await outcome).toEqual({ value: { kind: "unreachable" } });
    expect(fetches).toBe(expectedFetches);
    expect(signals.every((entry) => entry.aborted)).toBe(true);
  });

  it("counts the answers of the requests that succeed when another fails", async () => {
    const asked = questions(17);
    let call = 0;
    const { fetchImpl } = recordFetch((body) => {
      call++;
      if (call === 2) return new Response("server error", { status: 500 });
      const ids = Object.keys((body?.questions as object) ?? {});
      return jsonResponse({
        answers: Object.fromEntries(ids.map((id) => [id, { type: "noul", noul: 0.6 }])),
        usage: { input_tokens: 9 },
      });
    });

    const outcome = await settle(
      createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
        { state: {}, questions: asked },
        signal,
      ),
    );

    expect(outcome).toEqual({
      value: {
        probabilities: Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`q${i}`, 0.6])),
        inputTokens: 9,
      },
    });
  });

  it("returns the first failure when every request fails", async () => {
    const asked = questions(17);
    let call = 0;
    const { fetchImpl } = recordFetch(() => {
      call++;
      return new Response("error", { status: call === 1 ? 500 : 401 });
    });

    const outcome = await settle(
      createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
        { state: {}, questions: asked },
        signal,
      ),
    );

    expect(outcome).toEqual({ value: { kind: "unreachable" } });
  });
});
