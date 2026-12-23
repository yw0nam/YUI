import { afterEach, describe, expect, it, vi } from "vitest";
import type { Logger } from "../../logger";
import {
  createDecisionClient,
  DECISION_NONE,
  type DecisionConnection,
  isValidDecisionAddress,
} from "./decision-client";

const ALIBABA_ADDRESS = "https://token-plan.ap-southeast-1.maas.aliyuncs.com";
const GOOGLE_URL = "https://generativelanguage.googleapis.com/v1beta/decisions";
const ALIBABA_URL = `${ALIBABA_ADDRESS}/compatible-mode/v1/systemone`;
const KEY = "test-key";
const signal = new AbortController().signal;

const QUESTION = { id: "reason", instructions: "Pick a speaking reason." };
const OPTIONS = {
  looking_again: "A document is searched for again.",
  stuck: "The same error back and forth.",
  overdoing: "Working far too late.",
};

// Recorded from one real request to the Alibaba Cloud decision model.
const ALIBABA_RECORDED_ANSWER = {
  model: "decision-model",
  request_id: "3f65e448-b75b-98a7-87af-b8d67c36f622",
  answers: {
    reason: {
      type: "choice",
      choice: "stuck",
      confidence: 0.9493749141693115,
      probabilities: {
        looking_again: 0.02143898978829384,
        stuck: 0.9620311856269836,
        overdoing: 2.135625691153109e-4,
        none: 0.01631634496152401,
      },
    },
  },
  usage: { input_tokens: 226, total_tokens: 226 },
  latency_ms: 86.8,
};

// Shaped from Google's Decisions API documentation, not yet sent to the live service.
const GOOGLE_ANSWER = {
  answers: {
    reason: {
      type: "choice",
      choice: "stuck",
      probabilities: { stuck: 0.91, overdoing: 0.09 },
    },
  },
  usage: { total_input_tokens: 321 },
};

type RecordedCall = {
  url: string;
  init: RequestInit;
  headers: Headers;
  body: Record<string, unknown> | undefined;
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function recordFetch(reply: () => Response | Promise<Response>) {
  const calls: RecordedCall[] = [];
  const fetchImpl: typeof globalThis.fetch = (input, init) => {
    calls.push({
      url: String(input),
      init: init ?? {},
      headers: new Headers(init?.headers),
      body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
    });
    return Promise.resolve(reply());
  };
  return { fetchImpl, calls };
}

function recordLogger() {
  const calls: { level: string; event: string; fields: unknown }[] = [];
  const push =
    (level: string) =>
    (event: string, ...args: unknown[]): void => {
      calls.push({ level, event, fields: args[0] });
    };
  const logger: Logger = {
    debug: push("debug"),
    info: push("info"),
    warn: push("warn"),
    error: push("error"),
  };
  return { logger, calls };
}

function alibaba(key = KEY): DecisionConnection {
  return { provider: "alibaba", address: ALIBABA_ADDRESS, key };
}

function google(key = KEY): DecisionConnection {
  return { provider: "google", key };
}

describe("createDecisionClient", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("posts the state and one choice question to Alibaba Cloud and reads the recorded answer", async () => {
    const { fetchImpl, calls } = recordFetch(() => jsonResponse(ALIBABA_RECORDED_ANSWER));
    const state = {
      local_time: "2026-12-23T20:00:00+09:00",
      window: { app: "Editor", title: "notes.md" },
    };

    const result = await createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
      { state, question: QUESTION, options: OPTIONS },
      signal,
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(ALIBABA_URL);
    expect(calls[0]?.headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(calls[0]?.init).toMatchObject({
      method: "POST",
      redirect: "error",
      maxRedirections: 0,
    });
    expect(calls[0]?.body).toEqual({
      model: "decision-model",
      state,
      questions: {
        reason: {
          type: "choice",
          instructions: QUESTION.instructions,
          criteria: { ...OPTIONS, [DECISION_NONE]: expect.any(String) },
        },
      },
    });
    expect(result).toEqual({
      choice: "stuck",
      probabilities: ALIBABA_RECORDED_ANSWER.answers.reason.probabilities,
      inputTokens: 226,
    });
  });

  it("requests the address origin plus the systemone path when the address has a path", async () => {
    const { fetchImpl, calls } = recordFetch(() => jsonResponse(ALIBABA_RECORDED_ANSWER));

    await createDecisionClient(
      {
        provider: "alibaba",
        address: `${ALIBABA_ADDRESS}/compatible-mode/v1`,
        key: KEY,
      },
      { fetch: fetchImpl },
    ).decide({ state: {}, question: QUESTION, options: OPTIONS }, signal);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(ALIBABA_URL);
  });

  it("logs a failed HTTP response at warn with its status and no body", async () => {
    const { logger, calls } = recordLogger();
    const body = JSON.stringify({ error: { message: "private response body" } });
    const { fetchImpl } = recordFetch(() => new Response(body, { status: 401 }));

    const result = await createDecisionClient(alibaba("secret-key"), {
      fetch: fetchImpl,
      logger,
    }).decide({ state: {}, question: QUESTION, options: OPTIONS }, signal);

    expect(result).toEqual({ kind: "refused" });
    expect(calls).toEqual([
      {
        level: "warn",
        event: "decision_call",
        fields: {
          provider: "alibaba",
          outcome: "refused",
          status: 401,
          tokens: 0,
          ms: expect.any(Number),
        },
      },
    ]);
  });

  it("logs a failed request without a response at warn without a status", async () => {
    const { logger, calls } = recordLogger();
    const fetchImpl: typeof globalThis.fetch = () => Promise.reject(new TypeError("network down"));

    const result = await createDecisionClient(alibaba(), { fetch: fetchImpl, logger }).decide(
      { state: {}, question: QUESTION, options: OPTIONS },
      signal,
    );

    expect(result).toEqual({ kind: "unreachable" });
    expect(calls).toEqual([
      {
        level: "warn",
        event: "decision_call",
        fields: {
          provider: "alibaba",
          outcome: "unreachable",
          tokens: 0,
          ms: expect.any(Number),
        },
      },
    ]);
  });

  it.each([
    ["a newline", "key\n"],
    ["a tab", "key\t"],
    ["a non-ASCII character", "keyé"],
  ])("refuses a key with %s before sending anything", async (_name, key) => {
    const { fetchImpl, calls } = recordFetch(() => jsonResponse(ALIBABA_RECORDED_ANSWER));

    const result = await createDecisionClient(
      { provider: "alibaba", address: ALIBABA_ADDRESS, key },
      { fetch: fetchImpl },
    ).decide({ state: {}, question: QUESTION, options: OPTIONS }, signal);

    expect(result).toEqual({ kind: "refused" });
    expect(calls).toHaveLength(0);
  });

  it("logs provider, outcome, tokens and ms without the key or the state", async () => {
    const logs: { event: string; fields: unknown }[] = [];
    const logger: Logger = {
      debug: () => {},
      info: (event, ...args) => logs.push({ event, fields: args[0] }),
      warn: () => {},
      error: () => {},
    };
    const state = { window: { title: "Private notes.md" } };
    const { fetchImpl } = recordFetch(() => jsonResponse(ALIBABA_RECORDED_ANSWER));

    await createDecisionClient({ ...alibaba("secret-key") }, { fetch: fetchImpl, logger }).decide(
      { state, question: QUESTION, options: OPTIONS },
      signal,
    );

    expect(logs).toEqual([
      {
        event: "decision_call",
        fields: {
          provider: "alibaba",
          outcome: "ok",
          tokens: 226,
          ms: expect.any(Number),
        },
      },
    ]);
    expect(JSON.stringify(logs)).not.toContain("secret-key");
    expect(JSON.stringify(logs)).not.toContain("Private notes.md");
  });

  it.each([
    ["no enabled reason", {}],
    ["only the none option", { [DECISION_NONE]: "Nothing to say." }],
  ])("makes no request with %s", async (_name, options) => {
    const { fetchImpl, calls } = recordFetch(() => jsonResponse(ALIBABA_RECORDED_ANSWER));

    const result = await createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
      { state: {}, question: QUESTION, options },
      signal,
    );

    expect(calls).toHaveLength(0);
    expect(result).toEqual({ choice: DECISION_NONE, probabilities: {}, inputTokens: 0 });
  });

  it("counts a choice outside the options as none", async () => {
    const { fetchImpl } = recordFetch(() =>
      jsonResponse({
        answers: {
          reason: { type: "choice", choice: "not_offered", probabilities: { stuck: 0.4 } },
        },
        usage: { input_tokens: 12 },
      }),
    );

    const result = await createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
      { state: {}, question: QUESTION, options: OPTIONS },
      signal,
    );

    expect(result).toEqual({
      choice: DECISION_NONE,
      probabilities: { stuck: 0.4 },
      inputTokens: 12,
    });
  });

  it("keeps only finite probabilities between 0 and 1", async () => {
    const body = JSON.stringify({
      answers: {
        reason: {
          type: "choice",
          choice: "stuck",
          probabilities: {
            stuck: 0.7,
            overdoing: 1.5,
            looking_again: -0.1,
            other: 0.2,
            text: "0.5",
            nothing: null,
          },
        },
      },
      usage: { input_tokens: 20 },
    });
    const { fetchImpl } = recordFetch(() => new Response(body, { status: 200 }));

    const result = await createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
      { state: {}, question: QUESTION, options: OPTIONS },
      signal,
    );

    expect(result).toEqual({
      choice: "stuck",
      probabilities: { stuck: 0.7, other: 0.2 },
      inputTokens: 20,
    });
  });

  it.each([
    ["missing", { overdoing: 0.2 }],
    ["above 1", { stuck: 1.2 }],
    ["negative", { stuck: -0.1 }],
    ["not a number", { stuck: "0.5" }],
  ])("rejects an answer whose offered choice has a probability %s", async (_name, probabilities) => {
    const body = JSON.stringify({
      answers: { reason: { type: "choice", choice: "stuck", probabilities } },
      usage: { input_tokens: 20 },
    });
    const { fetchImpl } = recordFetch(() => new Response(body, { status: 200 }));

    const result = await createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
      { state: {}, question: QUESTION, options: OPTIONS },
      signal,
    );

    expect(result).toEqual({ kind: "unreachable" });
  });

  it("posts the state as JSON text and the options as criteria to Google and reads the documented answer", async () => {
    const state = { window: { app: "Editor", title: "notes.md" } };
    const { fetchImpl, calls } = recordFetch(() => jsonResponse(GOOGLE_ANSWER));

    const result = await createDecisionClient(google(), { fetch: fetchImpl }).decide(
      { state, question: QUESTION, options: OPTIONS },
      signal,
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(GOOGLE_URL);
    expect(calls[0]?.headers.get("x-goog-api-key")).toBe(KEY);
    expect(calls[0]?.init).toMatchObject({
      method: "POST",
      redirect: "error",
      maxRedirections: 0,
    });
    expect(calls[0]?.body).toEqual({
      model: "gemini-decision-2",
      input: JSON.stringify(state),
      questions: {
        reason: {
          type: "choice",
          instructions: QUESTION.instructions,
          criteria: { ...OPTIONS, [DECISION_NONE]: expect.any(String) },
        },
      },
    });
    expect(result).toEqual({
      choice: "stuck",
      probabilities: { stuck: 0.91, overdoing: 0.09 },
      inputTokens: 321,
    });
  });

  it.each([
    [
      "a per-day quota",
      "2026-12-23T20:00:00.000Z",
      JSON.stringify({
        error: {
          code: 429,
          status: "RESOURCE_EXHAUSTED",
          message: "Quota exceeded.",
          details: [
            { violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] },
          ],
        },
      }),
      { kind: "used_up", resetsAt: "2026-12-24T08:00:00.000Z" },
    ],
    [
      "a per-day quota in summer",
      "2026-07-01T20:00:00.000Z",
      JSON.stringify({
        error: {
          code: 429,
          status: "RESOURCE_EXHAUSTED",
          message: "Quota exceeded.",
          details: [
            { violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] },
          ],
        },
      }),
      { kind: "used_up", resetsAt: "2026-07-02T07:00:00.000Z" },
    ],
    [
      "a per-minute quota",
      "2026-12-23T20:00:00.000Z",
      JSON.stringify({
        error: {
          code: 429,
          status: "RESOURCE_EXHAUSTED",
          message: "GenerateRequestsPerMinutePerProjectPerModel quota exceeded.",
        },
      }),
      { kind: "unreachable" },
    ],
  ])("maps a Google 429 on %s", async (_name, now, body, expected) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(now));
    const { fetchImpl, calls } = recordFetch(() => jsonResponse(JSON.parse(body), 429));

    const result = await createDecisionClient(google(), { fetch: fetchImpl }).decide(
      { state: {}, question: QUESTION, options: OPTIONS },
      signal,
    );

    expect(result).toEqual(expected);
    expect(calls).toHaveLength(1);
  });

  it("maps a Google 400 naming API_KEY_INVALID to refused", async () => {
    const body = JSON.stringify({
      error: {
        code: 400,
        status: "INVALID_ARGUMENT",
        message: "API key not valid. Please pass a valid API key.",
        details: [{ reason: "API_KEY_INVALID" }],
      },
    });
    const { fetchImpl, calls } = recordFetch(() => new Response(body, { status: 400 }));

    const result = await createDecisionClient(google(), { fetch: fetchImpl }).decide(
      { state: {}, question: QUESTION, options: OPTIONS },
      signal,
    );

    expect(result).toEqual({ kind: "refused" });
    expect(calls).toHaveLength(1);
  });

  it.each([
    [
      "401",
      401,
      JSON.stringify({ error: { message: "Invalid API-key provided." } }),
      { kind: "refused" },
    ],
    [
      "429 insufficient_quota",
      429,
      JSON.stringify({ error: { code: "insufficient_quota", message: "Used up." } }),
      { kind: "used_up" },
    ],
    [
      "429 rate limit",
      429,
      JSON.stringify({ error: { message: "Too many requests." } }),
      { kind: "unreachable" },
    ],
    ["500", 500, "server error", { kind: "unreachable" }],
    ["200 without an answer", 200, "{}", { kind: "unreachable" }],
  ])("maps an Alibaba %s response to a failure", async (_name, status, body, expected) => {
    const { fetchImpl, calls } = recordFetch(() => new Response(body, { status }));

    const result = await createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
      { state: {}, question: QUESTION, options: OPTIONS },
      signal,
    );

    expect(result).toEqual(expected);
    expect(calls).toHaveLength(1);
  });

  it("gives up after 8 s with no retry", async () => {
    vi.useFakeTimers();
    let fetches = 0;
    const fetchImpl: typeof globalThis.fetch = (_input, init) => {
      fetches++;
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    };
    const pending = createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
      { state: {}, question: QUESTION, options: OPTIONS },
      signal,
    );
    let settled = false;
    void pending.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );
    await vi.advanceTimersByTimeAsync(7_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual({ kind: "unreachable" });
    expect(fetches).toBe(1);
  });

  it("rejects when the caller's signal aborts the request", async () => {
    const controller = new AbortController();
    const fetchImpl: typeof globalThis.fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    const pending = createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
      { state: {}, question: QUESTION, options: OPTIONS },
      controller.signal,
    );
    controller.abort(new Error("paused"));

    await expect(pending).rejects.toThrow("paused");
  });

  it.each([
    ["Alibaba Cloud", alibaba(), ALIBABA_URL],
    ["Google", google(), GOOGLE_URL],
  ])("check sends one made-up choice question to %s", async (_name, connection, expectedUrl) => {
    const calls: RecordedCall[] = [];
    const fetchImpl: typeof globalThis.fetch = (input, init) => {
      const body = JSON.parse(String(init?.body)) as {
        questions: Record<
          string,
          { type: string; instructions: string; criteria: Record<string, string> }
        >;
      };
      calls.push({
        url: String(input),
        init: init ?? {},
        headers: new Headers(init?.headers),
        body,
      });
      const questionId = Object.keys(body.questions)[0] ?? "";
      return Promise.resolve(
        jsonResponse({
          answers: {
            [questionId]: { type: "choice", choice: "yes", probabilities: { yes: 0.9, no: 0.1 } },
          },
          usage: { input_tokens: 5, total_input_tokens: 5 },
        }),
      );
    };

    const result = await createDecisionClient(connection, { fetch: fetchImpl }).check(signal);

    expect(result).toEqual({
      choice: "yes",
      probabilities: { yes: 0.9, no: 0.1 },
      inputTokens: 5,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(expectedUrl);
    const questions = calls[0]?.body?.questions as Record<
      string,
      { type: string; instructions: string; criteria: Record<string, string> }
    >;
    const questionIds = Object.keys(questions);
    expect(questionIds).toHaveLength(1);
    const question = questions[questionIds[0] ?? ""];
    expect(question?.type).toBe("choice");
    expect(question?.instructions).toEqual(expect.any(String));
    expect(Object.keys(question?.criteria ?? {})).toEqual(["yes", "no", DECISION_NONE]);
  });

  it("accepts only https Alibaba addresses on a host under .maas.aliyuncs.com", () => {
    const addresses = [
      "https://token-plan.ap-southeast-1.maas.aliyuncs.com",
      "https://ws-123.ap-southeast-1.maas.aliyuncs.com/",
      "http://token-plan.ap-southeast-1.maas.aliyuncs.com",
      "https://maas.aliyuncs.com",
      "https://evil.example",
      "https://evil.example/?next=.maas.aliyuncs.com",
      "https://maas.aliyuncs.com.evil.example",
      "https://evil.maas.aliyuncs.com.evil.example",
      "not a url",
      "",
    ];

    expect(addresses.map(isValidDecisionAddress)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it("refuses an Alibaba address carrying credentials", async () => {
    const address = "https://user:pass@token-plan.ap-southeast-1.maas.aliyuncs.com";
    expect(isValidDecisionAddress(address)).toBe(false);
    const { fetchImpl, calls } = recordFetch(() => jsonResponse(ALIBABA_RECORDED_ANSWER));

    const result = await createDecisionClient(
      { provider: "alibaba", address, key: KEY },
      { fetch: fetchImpl },
    ).decide({ state: {}, question: QUESTION, options: OPTIONS }, signal);

    expect(result).toEqual({ kind: "refused" });
    expect(calls).toHaveLength(0);
  });

  it.each([
    [undefined],
    [""],
    ["http://token-plan.ap-southeast-1.maas.aliyuncs.com"],
    ["https://maas.aliyuncs.com"],
    ["https://evil.example/?next=.maas.aliyuncs.com"],
    ["https://maas.aliyuncs.com.evil.example"],
  ])("refuses the Alibaba address %s before sending anything", async (address) => {
    const { fetchImpl, calls } = recordFetch(() => jsonResponse(ALIBABA_RECORDED_ANSWER));

    const result = await createDecisionClient(
      { provider: "alibaba", address, key: KEY },
      { fetch: fetchImpl },
    ).decide({ state: {}, question: QUESTION, options: OPTIONS }, signal);

    expect(result).toEqual({ kind: "refused" });
    expect(calls).toHaveLength(0);
  });
});
