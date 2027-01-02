import { afterEach, describe, expect, it, vi } from "vitest";
import type { Logger } from "../../logger";
import {
  createDecisionClient,
  type DecisionConnection,
  isValidDecisionAddress,
} from "./decision-client";

const ALIBABA_ADDRESS = "https://token-plan.ap-southeast-1.maas.aliyuncs.com";
const GOOGLE_URL = "https://generativelanguage.googleapis.com/v1beta/decisions";
const ALIBABA_URL = `${ALIBABA_ADDRESS}/compatible-mode/v1/systemone`;
const KEY = "test-key";
const signal = new AbortController().signal;

const QUESTION = "Pick the one speaking reason that applies now.";
const QUESTIONS = { reason: QUESTION };

// Shaped from one Alibaba Cloud noul response.
const ALIBABA_RECORDED_ANSWER = {
  model: "decision-model",
  request_id: "3f65e448-b75b-98a7-87af-b8d67c36f622",
  answers: {
    reason: { type: "noul", noul: 0.96 },
  },
  usage: { input_tokens: 226, total_tokens: 226 },
  latency_ms: 86.8,
};

const PER_DAY_QUOTA_BODY = JSON.stringify({
  error: {
    code: 429,
    status: "RESOURCE_EXHAUSTED",
    message: "Quota exceeded.",
    details: [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] }],
  },
});

// Shaped from Google's Decisions API documentation, not yet sent to the live service.
const GOOGLE_ANSWER = {
  answers: {
    reason: { type: "noul", noul: 0.91 },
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

function recordFetch(
  reply: (body: Record<string, unknown> | undefined) => Response | Promise<Response>,
) {
  const calls: RecordedCall[] = [];
  const fetchImpl: typeof globalThis.fetch = (input, init) => {
    const body =
      init?.body === undefined
        ? undefined
        : (JSON.parse(String(init.body)) as Record<string, unknown>);
    calls.push({
      url: String(input),
      init: init ?? {},
      headers: new Headers(init?.headers),
      body,
    });
    return Promise.resolve(reply(body));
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

  it("posts the state and each question as noul to Alibaba Cloud and reads the answers", async () => {
    const { fetchImpl, calls } = recordFetch((body) => {
      const ids = Object.keys((body?.questions as object) ?? {});
      return jsonResponse({
        answers: Object.fromEntries(
          ids.map((id, index) => [id, { type: "noul", noul: index === 0 ? 0.93 : 0.12 }]),
        ),
        usage: { input_tokens: 226, total_input_tokens: 226 },
      });
    });
    const state = {
      local_time: "2026-12-23T20:00:00+09:00",
      window: { app: "Editor", title: "notes.md" },
    };
    const asked = {
      again: "Does the following describe the user's situation now? Finding an old note.",
      stuck: "Is the following true? Comparing two files.",
    };

    const result = await createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
      { state, questions: asked },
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
        again: { type: "noul", instructions: asked.again },
        stuck: { type: "noul", instructions: asked.stuck },
      },
    });
    expect(result).toEqual({
      probabilities: { again: 0.93, stuck: 0.12 },
      inputTokens: 226,
    });
  });

  function pictureQuestions(applies: number, skips: number) {
    const questions: Record<string, string> = {};
    const appliesIds: string[] = [];
    const skipsIds: string[] = [];
    for (let i = 0; i < Math.max(applies, skips); i++) {
      if (i < applies) {
        const id = `applies:r${i}`;
        appliesIds.push(id);
        questions[id] = `Does reason ${i} apply?`;
      }
      if (i < skips) {
        const id = `skips:r${i}`;
        skipsIds.push(id);
        questions[id] = `Is skip ${i} true?`;
      }
    }
    return { questions, appliesIds, skipsIds };
  }

  it.each([
    ["Alibaba Cloud with 10 applies and 8 skips", 10, 8, 10, 8],
    ["Alibaba Cloud with 20 applies and 2 skips", 20, 2, 16, 6],
  ] as const)("sends only the applies questions with the picture on %s", async (_name, applies, skips, pictureCount, textCount) => {
    const { questions, appliesIds } = pictureQuestions(applies, skips);
    const image = { url: "data:image/jpeg;base64,AAAA", questions: appliesIds };
    const state = { window_now: { app: "Editor", title: "notes.md" } };
    const { fetchImpl, calls } = recordFetch((body) => {
      const ids = Object.keys((body?.questions as object) ?? {});
      return jsonResponse({
        answers: Object.fromEntries(ids.map((id) => [id, { type: "noul", noul: 0.5 }])),
        usage: { input_tokens: ids.length },
      });
    });

    const result = await createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
      { state, questions, image },
      signal,
    );

    expect(calls).toHaveLength(2);
    expect(Object.keys(calls[0]!.body?.questions as object)).toEqual(
      appliesIds.slice(0, pictureCount),
    );
    expect(calls[0]!.body).toMatchObject({ state, image: { data_base64: "AAAA" } });
    expect(calls[1]!.body).not.toHaveProperty("image");
    expect(Object.keys(calls[1]!.body?.questions as object)).toHaveLength(textCount);
    expect(result).toEqual({
      probabilities: Object.fromEntries(Object.keys(questions).map((id) => [id, 0.5])),
      inputTokens: applies + skips,
      imageRead: true,
    });
  });

  it.each([
    ["Alibaba Cloud", alibaba(), 3],
    ["Google", google(), 2],
  ] as const)("asks the picture questions once more without the picture when the picture request is unreachable on %s", async (_name, connection, totalCalls) => {
    const { questions, appliesIds } = pictureQuestions(10, 8);
    const image = { url: "data:image/jpeg;base64,AAAA", questions: appliesIds };
    const hasImage = (body: Record<string, unknown> | undefined) =>
      connection.provider === "alibaba" ? "image" in (body ?? {}) : Array.isArray(body?.input);
    const { fetchImpl, calls } = recordFetch((body) => {
      if (hasImage(body)) return new Response("bad image", { status: 400 });
      const ids = Object.keys((body?.questions as object) ?? {});
      return jsonResponse({
        answers: Object.fromEntries(ids.map((id) => [id, { type: "noul", noul: 0.5 }])),
        usage: { input_tokens: ids.length, total_input_tokens: ids.length },
      });
    });

    const result = await createDecisionClient(connection, { fetch: fetchImpl }).decide(
      { state: {}, questions, image },
      signal,
    );

    expect(calls).toHaveLength(totalCalls);
    expect(calls.filter((call) => hasImage(call.body))).toHaveLength(1);
    const retried = calls.at(-1)!;
    expect(hasImage(retried.body)).toBe(false);
    expect(Object.keys(retried.body?.questions as object)).toEqual(
      connection.provider === "alibaba" ? appliesIds : Object.keys(questions),
    );
    expect(result).toEqual({
      probabilities: Object.fromEntries(Object.keys(questions).map((id) => [id, 0.5])),
      inputTokens: 18,
    });
  });

  it("returns the picture failure when the retry fails too, even when another part answered", async () => {
    const { questions, appliesIds } = pictureQuestions(10, 8);
    const image = { url: "data:image/jpeg;base64,AAAA", questions: appliesIds };
    const { fetchImpl, calls } = recordFetch((body) => {
      const ids = Object.keys((body?.questions as object) ?? {});
      if (ids.every((id) => id.startsWith("skips:"))) {
        return jsonResponse({
          answers: Object.fromEntries(ids.map((id) => [id, { type: "noul", noul: 0.4 }])),
          usage: { input_tokens: ids.length },
        });
      }
      return new Response("bad request", { status: 400 });
    });

    const result = await createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
      { state: {}, questions, image },
      signal,
    );

    expect(calls).toHaveLength(3);
    expect(result).toEqual({ kind: "unreachable" });
  });

  it("does not ask again after a used-up picture request", async () => {
    const { questions, appliesIds } = pictureQuestions(10, 8);
    const image = { url: "data:image/jpeg;base64,AAAA", questions: appliesIds };
    const { fetchImpl, calls } = recordFetch((body) => {
      if ("image" in (body ?? {})) {
        return new Response(JSON.stringify({ error: { code: "insufficient_quota" } }), {
          status: 429,
        });
      }
      const ids = Object.keys((body?.questions as object) ?? {});
      return jsonResponse({
        answers: Object.fromEntries(ids.map((id) => [id, { type: "noul", noul: 0.5 }])),
        usage: { input_tokens: ids.length },
      });
    });

    const result = await createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
      { state: {}, questions, image },
      signal,
    );

    expect(calls).toHaveLength(2);
    expect(calls.filter((call) => "image" in (call.body ?? {}))).toHaveLength(1);
    expect(result).toEqual({ kind: "used_up" });
  });

  it("sends Google all 18 questions in one request with the state text and image blocks", async () => {
    const state = { window_now: { app: "Editor", title: "notes.md" } };
    const { questions, appliesIds } = pictureQuestions(10, 8);
    const image = { url: "data:image/jpeg;base64,AAAA", questions: appliesIds };
    const { fetchImpl, calls } = recordFetch(() => jsonResponse(GOOGLE_ANSWER));

    await createDecisionClient(google(), { fetch: fetchImpl }).decide(
      { state, questions, image },
      signal,
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toEqual({
      model: "gemini-decision-2",
      input: [
        { type: "text", text: JSON.stringify(state) },
        { type: "image", data: "AAAA", mime_type: "image/jpeg" },
      ],
      questions: Object.fromEntries(
        Object.entries(questions).map(([id, text]) => [id, { type: "noul", instructions: text }]),
      ),
    });
  });

  it("uses the response limit given when the client is made", async () => {
    vi.useFakeTimers();
    const fetchImpl: typeof globalThis.fetch = () => new Promise(() => {});
    const pending = createDecisionClient(alibaba(), { fetch: fetchImpl, timeoutMs: 3_000 }).decide(
      { state: {}, questions: QUESTIONS },
      signal,
    );
    let outcome: unknown;
    void pending.then((value) => {
      outcome = value;
    });

    await vi.advanceTimersByTimeAsync(2_999);
    expect(outcome).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);

    expect(outcome).toEqual({ kind: "unreachable" });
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
    ).decide({ state: {}, questions: QUESTIONS }, signal);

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
    }).decide({ state: {}, questions: QUESTIONS }, signal);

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
      { state: {}, questions: QUESTIONS },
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
    ).decide({ state: {}, questions: QUESTIONS }, signal);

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
      { state, questions: QUESTIONS },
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
  });

  it("makes no request with no question, and answers an empty answer", async () => {
    const { fetchImpl, calls } = recordFetch(() => jsonResponse(ALIBABA_RECORDED_ANSWER));

    const result = await createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
      { state: {}, questions: {} },
      signal,
    );

    expect(calls).toHaveLength(0);
    expect(result).toEqual({ probabilities: {}, inputTokens: 0 });
  });

  it("posts the state as JSON text and its noul questions to Google and reads the documented answer", async () => {
    const state = { window: { app: "Editor", title: "notes.md" } };
    const { fetchImpl, calls } = recordFetch(() => jsonResponse(GOOGLE_ANSWER));

    const result = await createDecisionClient(google(), { fetch: fetchImpl }).decide(
      { state, questions: QUESTIONS },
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
        reason: { type: "noul", instructions: QUESTION },
      },
    });
    expect(result).toEqual({
      probabilities: { reason: 0.91 },
      inputTokens: 321,
    });
  });

  it.each([
    [
      "a per-day quota",
      "2026-12-23T20:00:00.000Z",
      429,
      PER_DAY_QUOTA_BODY,
      { kind: "used_up", resetsAt: "2026-12-24T08:00:00.000Z" },
    ],
    [
      "a per-day quota in summer",
      "2026-07-01T20:00:00.000Z",
      429,
      PER_DAY_QUOTA_BODY,
      { kind: "used_up", resetsAt: "2026-07-02T07:00:00.000Z" },
    ],
    [
      "a per-minute quota",
      "2026-12-23T20:00:00.000Z",
      429,
      JSON.stringify({
        error: {
          code: 429,
          status: "RESOURCE_EXHAUSTED",
          message: "GenerateRequestsPerMinutePerProjectPerModel quota exceeded.",
        },
      }),
      { kind: "unreachable" },
    ],
    [
      "a permission denial",
      "2026-12-23T20:00:00.000Z",
      403,
      JSON.stringify({ error: { code: 403, status: "PERMISSION_DENIED" } }),
      { kind: "refused" },
    ],
    [
      "an invalid API key",
      "2026-12-23T20:00:00.000Z",
      400,
      JSON.stringify({
        error: {
          code: 400,
          status: "INVALID_ARGUMENT",
          message: "API key not valid. Please pass a valid API key.",
          details: [{ reason: "API_KEY_INVALID" }],
        },
      }),
      { kind: "refused" },
    ],
  ])("maps a Google response for %s to a failure", async (_name, now, status, body, expected) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(now));
    const { fetchImpl, calls } = recordFetch(() => jsonResponse(JSON.parse(body), status));

    const result = await createDecisionClient(google(), { fetch: fetchImpl }).decide(
      { state: {}, questions: QUESTIONS },
      signal,
    );

    expect(result).toEqual(expected);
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
      { state: {}, questions: QUESTIONS },
      signal,
    );

    expect(result).toEqual(expected);
    expect(calls).toHaveLength(1);
  });

  it("rejects when the caller's signal aborts the request", async () => {
    const controller = new AbortController();
    const fetchImpl: typeof globalThis.fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    const pending = createDecisionClient(alibaba(), { fetch: fetchImpl }).decide(
      { state: {}, questions: QUESTIONS },
      controller.signal,
    );
    controller.abort(new Error("paused"));

    await expect(pending).rejects.toThrow("paused");
  });

  it.each([
    { name: "Alibaba Cloud", connection: alibaba(), url: ALIBABA_URL, answer: 0 as number | null },
    { name: "Google", connection: google(), url: GOOGLE_URL, answer: 0 as number | null },
    {
      name: "Alibaba Cloud with a missing noul answer",
      connection: alibaba(),
      url: ALIBABA_URL,
      answer: null as number | null,
    },
  ])("check sends one noul question about the connection check to $name", async ({
    connection,
    url,
    answer,
  }) => {
    const { fetchImpl, calls } = recordFetch(() => {
      return jsonResponse({
        answers: { check: answer === null ? { type: "noul" } : { type: "noul", noul: answer } },
        usage: { input_tokens: 5, total_input_tokens: 5 },
      });
    });

    const result = await createDecisionClient(connection, { fetch: fetchImpl }).check(signal);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(url);
    expect(calls[0]?.body?.questions).toEqual({
      check: { type: "noul", instructions: "Is this state the connection check?" },
    });
    expect(result).toEqual(
      answer === null
        ? { kind: "unreachable" }
        : { probabilities: { check: answer }, inputTokens: 5 },
    );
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
      "https://user:pass@token-plan.ap-southeast-1.maas.aliyuncs.com",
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
      false,
    ]);
  });

  it.each([
    [undefined],
    ["https://evil.example/?next=.maas.aliyuncs.com"],
    ["https://user:pass@token-plan.ap-southeast-1.maas.aliyuncs.com"],
  ])("refuses the Alibaba address %s before sending anything", async (address) => {
    const { fetchImpl, calls } = recordFetch(() => jsonResponse(ALIBABA_RECORDED_ANSWER));

    const result = await createDecisionClient(
      { provider: "alibaba", address, key: KEY },
      { fetch: fetchImpl },
    ).decide({ state: {}, questions: QUESTIONS }, signal);

    expect(result).toEqual({ kind: "refused" });
    expect(calls).toHaveLength(0);
  });
});
