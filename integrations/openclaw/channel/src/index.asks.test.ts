// Cases: a core `ask_user` question presented as an Ask, and the sends that fall back to text.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { questionGateway } from "./test-support/gateway.js";
import { CHAT, KEY, MINTED, gate, NO_DELEGATIONS, READY, render, startYui, turn, turnEnd, until, type DispatchParams, type Frame, type Yui } from "./test-support/yui.js";

vi.mock("openclaw/plugin-sdk/gateway-runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("openclaw/plugin-sdk/gateway-runtime")>();
  const { FakeGatewayClient } = await import("./test-support/gateway.js");
  return { ...actual, GatewayClient: FakeGatewayClient };
});
vi.mock("openclaw/plugin-sdk/question-gateway-runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("openclaw/plugin-sdk/question-gateway-runtime")>();
  const { questionGateway } = await import("./test-support/gateway.js");
  return {
    ...actual,
    questionGatewayRuntime: {
      ...actual.questionGatewayRuntime,
      registerChannelDelivery: (delivery: { questionId: string; deliveryId: string; finalize: (statusLine: string) => void }) => {
        questionGateway.deliveries.push(delivery);
        if (questionGateway.finalizeOnRegister) delivery.finalize("Expired");
      },
    },
  };
});

let yui: Yui | undefined;
afterEach(async () => {
  await yui?.close();
  yui = undefined;
});
beforeEach(() => questionGateway.reset());

/** Lets an in-flight resolve settle before the calls are read. */
async function untilSettled(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
}

const EXPIRES = 1893456000000;
const HELLO_ASK = { type: "hello", chat_id: CHAT, key: KEY, accepts: ["error", "ask", "ask_end"] };

const singleSelect = {
  id: "rec-single",
  status: "pending",
  createdAtMs: 1,
  expiresAtMs: EXPIRES,
  questions: [
    {
      questionId: "deploy",
      header: "Deploy",
      question: "Ship build 41 to production?",
      options: [
        { label: "Ship it", description: "Runs the full release checklist", value: "ship" },
        { label: "Hold" },
      ],
      isOther: true,
    },
  ],
};
const singleSelectFrame: Frame = {
  type: "ask",
  ask: {
    ask_id: "rec-single",
    questions: [
      {
        id: "q1",
        prompt: "**Deploy**\n\nShip build 41 to production?\n\n- **Ship it**: Runs the full release checklist",
        choices: [
          { id: "c1", label: "Ship it" },
          { id: "c2", label: "Hold" },
        ],
        text: true,
      },
    ],
  },
  expires_at: EXPIRES,
};

const triple = {
  id: "rec-triple",
  status: "pending",
  createdAtMs: 1,
  expiresAtMs: EXPIRES,
  questions: [
    { questionId: "env", header: "", question: "Which environment?", options: [{ label: "Stage" }, { label: "Prod" }] },
    {
      questionId: "targets",
      header: "Targets",
      question: "Which targets?",
      multiSelect: true,
      isOther: true,
      options: [{ label: "API", value: "api" }, { label: "Web" }],
    },
    { questionId: "note", header: "Note", question: "Add a note?", isOther: true, options: [{ label: "Skip" }] },
  ],
};
const tripleFrame: Frame = {
  type: "ask",
  ask: {
    ask_id: "rec-triple",
    questions: [
      {
        id: "q1",
        prompt: "Which environment?",
        choices: [
          { id: "c1", label: "Stage" },
          { id: "c2", label: "Prod" },
        ],
        text: false,
      },
      {
        id: "q2",
        prompt: "**Targets**\n\nWhich targets?",
        choices: [
          { id: "c1", label: "API" },
          { id: "c2", label: "Web" },
        ],
        multiple: true,
        text: true,
      },
      { id: "q3", prompt: "**Note**\n\nAdd a note?", choices: [{ id: "c1", label: "Skip" }], text: true },
    ],
  },
  expires_at: EXPIRES,
};

const requiredAction = {
  id: "rec-action",
  status: "pending",
  createdAtMs: 1,
  expiresAtMs: EXPIRES,
  questions: [
    {
      questionId: "required_action",
      header: "Manual step",
      question: "Complete the sign-in at https://example.com/sign-in, then recheck.",
      url: "https://example.com/sign-in",
      options: [{ label: "Ready to recheck" }, { label: "Stop this task" }],
    },
  ],
};
const requiredActionFrame: Frame = {
  type: "ask",
  ask: {
    ask_id: "rec-action",
    questions: [
      {
        id: "q1",
        prompt: "**Manual step**\n\nComplete the sign-in at https://example.com/sign-in, then recheck.",
        choices: [
          { id: "c1", label: "Ready to recheck" },
          { id: "c2", label: "Stop this task" },
        ],
        text: false,
      },
    ],
  },
  expires_at: EXPIRES,
};

const questionPayload = (questionId: string): Record<string, unknown> => ({
  text: "Pick one",
  channelData: { askUser: { questionId } },
});

describe("a core question delivered to a YUI chat", () => {
  it.each([
    ["one single-select question with a header, a described option and free text", singleSelect, singleSelectFrame],
    ["three questions with one multi-select", triple, tripleFrame],
    ["the requiredAction form", requiredAction, requiredActionFrame],
  ])("presents %s as one ask frame", async (_name, record, frame) => {
    questionGateway.records.set(record.id, record);
    yui = await startYui();
    const client = await yui.ready(HELLO_ASK);
    const result = await yui.sendPayload(questionPayload(record.id));
    expect(result).toEqual({ channel: "yui", messageId: record.id });
    expect(await client.take(1)).toEqual([frame]);
    expect(await client.take(1, 100)).toEqual([]);
  });
});

describe("an answer to an open Ask", () => {
  const TRIPLE_ANSWERS = { q1: { choice: "c1" }, q2: { choices: ["c1"] }, q3: { text: "note" } };
  const TRIPLE_RESOLVED = { env: ["Stage"], targets: ["api"], note: ["note"] };
  let client: Awaited<ReturnType<Yui["ready"]>>;

  beforeEach(async () => {
    questionGateway.records.set(triple.id, triple);
    yui = await startYui();
    client = await yui.ready(HELLO_ASK);
    await yui.sendPayload(questionPayload(triple.id));
    await client.take(1);
    questionGateway.calls.length = 0;
  });

  it.each([
    ["one choice pick", { ...TRIPLE_ANSWERS, q2: { choices: ["c1"] } }, TRIPLE_RESOLVED],
    ["multi picks in the question's option order", { ...TRIPLE_ANSWERS, q2: { choices: ["c2", "c1"] } }, { ...TRIPLE_RESOLVED, targets: ["api", "Web"] }],
    ["multi picks with free text", { q1: { choice: "c2" }, q2: { choices: ["c1"], text: "Both" }, q3: { choice: "c1" } }, { env: ["Prod"], targets: ["api", "Both"], note: ["Skip"] }],
    ["free text alone on a question that takes it", { ...TRIPLE_ANSWERS, q3: { text: "Ship it anyway" } }, { ...TRIPLE_RESOLVED, note: ["Ship it anyway"] }],
    ["a choice with free text on a question that takes both", { ...TRIPLE_ANSWERS, q3: { choice: "c1", text: "Skip it" } }, { ...TRIPLE_RESOLVED, note: ["Skip: Skip it"] }],
    ["free text alone on the multi-select question", { q1: { choice: "c1" }, q2: { text: "only text" }, q3: { choice: "c1" } }, { env: ["Stage"], targets: ["only text"], note: ["Skip"] }],
  ])("resolves %s with one question.resolve call", async (_name, answers, expected) => {
    await client.send({ type: "answer", ask_id: triple.id, answers });
    await until(() => questionGateway.calls.length === 1);
    expect(questionGateway.calls).toEqual([
      { method: "question.resolve", params: { id: triple.id, answers: { answers: expected }, resolvedBy: `yui:${CHAT}` } },
    ]);
  });
});

describe("a question that cannot be an Ask reaches the chat as text", () => {
  it.each([
    ["a hello without ask in accepts", { type: "hello", chat_id: CHAT, key: KEY, accepts: ["error"] } as Frame, questionPayload("rec-single")],
    ["a question record that cannot be read", HELLO_ASK, questionPayload("rec-missing")],
    ["a payload that names no question", HELLO_ASK, { text: "Pick one" }],
  ])("%s takes the text path", async (_name, hello, payload) => {
    yui = await startYui();
    const client = await yui.ready(hello);
    const result = await yui.sendPayload(payload);
    expect(result).toEqual({ channel: "yui", messageId: MINTED });
    expect(await client.take(2)).toEqual([render(MINTED, ["Pick one"]), turnEnd(MINTED)]);
    expect(await client.take(1, 100)).toEqual([]);
  });
});

describe("an answer that breaks a rule of the answer contract", () => {
  const TRIPLE_ANSWERS = { q1: { choice: "c1" }, q2: { choices: ["c1"] }, q3: { text: "note" } };
  const TRIPLE_RESOLVED = { env: ["Stage"], targets: ["api"], note: ["note"] };
  const expired = { ...singleSelect, id: "rec-expired", expiresAtMs: 1 };
  let client: Awaited<ReturnType<Yui["ready"]>>;

  beforeEach(async () => {
    questionGateway.records.set(triple.id, triple);
    questionGateway.records.set(expired.id, expired);
    yui = await startYui();
    client = await yui.ready(HELLO_ASK);
  });

  type RefusedRow = [string, string, Frame, string, Record<string, unknown>, Record<string, string[]>, string?];

  it.each<RefusedRow>([
    ["names an unknown Ask", "rec-triple", { type: "answer", ask_id: "rec-other", answers: TRIPLE_ANSWERS }, triple.id, TRIPLE_ANSWERS, TRIPLE_RESOLVED],
    ["omits a question", "rec-triple", { type: "answer", ask_id: triple.id, answers: { q1: { choice: "c1" } } }, triple.id, TRIPLE_ANSWERS, TRIPLE_RESOLVED],
    ["adds an unknown key", "rec-triple", { type: "answer", ask_id: triple.id, answers: { ...TRIPLE_ANSWERS, q9: { choice: "c1" } } }, triple.id, TRIPLE_ANSWERS, TRIPLE_RESOLVED],
    ["names a choice the question did not offer", "rec-triple", { type: "answer", ask_id: triple.id, answers: { ...TRIPLE_ANSWERS, q1: { choice: "c9" } } }, triple.id, TRIPLE_ANSWERS, TRIPLE_RESOLVED],
    ["names a choice the question did not offer and carries text", "rec-triple", { type: "answer", ask_id: triple.id, answers: { ...TRIPLE_ANSWERS, q3: { choice: "c9", text: "x" } } }, triple.id, TRIPLE_ANSWERS, TRIPLE_RESOLVED],
    ["carries a non-string choice and text", "rec-triple", { type: "answer", ask_id: triple.id, answers: { ...TRIPLE_ANSWERS, q3: { choice: 7, text: "y" } } }, triple.id, TRIPLE_ANSWERS, TRIPLE_RESOLVED],
    ["sends choices to a single-select question", "rec-triple", { type: "answer", ask_id: triple.id, answers: { ...TRIPLE_ANSWERS, q1: { choices: ["c1"] } } }, triple.id, TRIPLE_ANSWERS, TRIPLE_RESOLVED],
    ["sends text where the question takes none", "rec-triple", { type: "answer", ask_id: triple.id, answers: { ...TRIPLE_ANSWERS, q1: { text: "no" } } }, triple.id, TRIPLE_ANSWERS, TRIPLE_RESOLVED],
    ["carries a non-object answers value", "rec-triple", { type: "answer", ask_id: triple.id, answers: "yes" }, triple.id, TRIPLE_ANSWERS, TRIPLE_RESOLVED],
    ["carries empty choices", "rec-triple", { type: "answer", ask_id: triple.id, answers: { ...TRIPLE_ANSWERS, q2: { choices: [] } } }, triple.id, TRIPLE_ANSWERS, TRIPLE_RESOLVED],
    ["keys a question by a non-canonical id", "rec-triple", { type: "answer", ask_id: triple.id, answers: { q01: { choice: "c1" }, q2: { choices: ["c1"] }, q3: { text: "note" } } }, triple.id, TRIPLE_ANSWERS, TRIPLE_RESOLVED],
    ["names a choice by a non-canonical id", "rec-triple", { type: "answer", ask_id: triple.id, answers: { ...TRIPLE_ANSWERS, q1: { choice: "c01" } } }, triple.id, TRIPLE_ANSWERS, TRIPLE_RESOLVED],
    ["repeats a pick", "rec-triple", { type: "answer", ask_id: triple.id, answers: { ...TRIPLE_ANSWERS, q2: { choices: ["c1", "c1"] } } }, triple.id, TRIPLE_ANSWERS, TRIPLE_RESOLVED],
    ["arrives after expires_at", "rec-expired", { type: "answer", ask_id: expired.id, answers: { q1: { choice: "c1" } } }, triple.id, TRIPLE_ANSWERS, TRIPLE_RESOLVED, triple.id],
  ])("keeps the Ask open when the answer %s, and a later valid answer resolves", async (_name, openId, refused, validId, validAnswers, validResolved, alsoOpen) => {
    for (const id of [openId, ...(alsoOpen ? [alsoOpen] : [])]) {
      await yui?.sendPayload(questionPayload(id));
      await client.take(1);
    }
    questionGateway.calls.length = 0;
    await client.send(refused);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(questionGateway.calls).toEqual([]);
    await client.send({ type: "answer", ask_id: validId, answers: validAnswers });
    await until(() => questionGateway.calls.length === 1);
    expect(questionGateway.calls).toEqual([
      { method: "question.resolve", params: { id: validId, answers: { answers: validResolved }, resolvedBy: `yui:${CHAT}` } },
    ]);
  });
});

describe("the end of a question record", () => {
  let client: Awaited<ReturnType<Yui["ready"]>>;

  beforeEach(async () => {
    questionGateway.records.set(singleSelect.id, singleSelect);
    yui = await startYui();
    client = await yui.ready(HELLO_ASK);
    await yui.sendPayload(questionPayload(singleSelect.id));
    await client.take(1);
  });

  it("sends ask_end when the record ends without this client's answer, and stays quiet after its own", async () => {
    questionGateway.deliver(singleSelect.id, "Expired");
    expect(await client.take(1)).toEqual([{ type: "ask_end", ask_id: singleSelect.id }]);

    questionGateway.records.set(triple.id, triple);
    await yui?.sendPayload(questionPayload(triple.id));
    await client.take(1);
    await client.send({ type: "answer", ask_id: triple.id, answers: { q1: { choice: "c1" }, q2: { choices: ["c1"] }, q3: { text: "note" } } });
    await until(() => questionGateway.calls.some((call) => call.method === "question.resolve"));
    questionGateway.deliver(triple.id, "Answered: Stage");
    expect(await client.take(1, 100)).toEqual([]);
  });

  it("sends no ask_end when the record ends inside this client's own resolve call", async () => {
    questionGateway.onResolve = (params) => questionGateway.deliver(String(params.id), "Answered: Ship it");
    await client.send({ type: "answer", ask_id: singleSelect.id, answers: { q1: { choice: "c1" } } });
    await until(() => questionGateway.calls.some((call) => call.method === "question.resolve"));
    expect(await client.take(1, 100)).toEqual([]);
  });

  it("resolves an Ask once when two answers arrive in a row", async () => {
    const release = gate();
    questionGateway.onResolve = () => release.promise;
    await client.send({ type: "answer", ask_id: singleSelect.id, answers: { q1: { choice: "c1" } } });
    await client.send({ type: "answer", ask_id: singleSelect.id, answers: { q1: { choice: "c1" } } });
    release.open();
    await until(() => questionGateway.calls.some((call) => call.method === "question.resolve"));
    await untilSettled();
    expect(questionGateway.calls.filter((call) => call.method === "question.resolve")).toEqual([
      { method: "question.resolve", params: { id: singleSelect.id, answers: { answers: { deploy: ["ship"] } }, resolvedBy: `yui:${CHAT}` } },
    ]);
  });
});

describe("reset of a chat's Asks", () => {
  it.each([
    ["a chat that accepts ask_end", ["error", "ask", "ask_end"], [{ type: "ask_end", ask_id: singleSelect.id }]],
    ["a chat that does not accept ask_end", ["error", "ask"], []],
  ])("cancels the open question on reset for %s and closes the Ask", async (_name, accepts, expected) => {
    questionGateway.records.set(singleSelect.id, singleSelect);
    yui = await startYui();
    const client = await yui.ready({ type: "hello", chat_id: CHAT, key: KEY, accepts });
    await yui.sendPayload(questionPayload(singleSelect.id));
    await client.take(1);
    await client.send({ type: "reset" });
    await until(() => questionGateway.calls.some((call) => call.method === "question.resolve"));
    expect(questionGateway.calls.filter((call) => call.method === "question.resolve")).toEqual([
      { method: "question.resolve", params: { id: singleSelect.id, cancel: true } },
    ]);
    expect(await client.take(expected.length, expected.length ? 1500 : 100)).toEqual(expected);
  });

  it("cancels a question whose record is still being read, and never shows it", async () => {
    questionGateway.records.set(singleSelect.id, singleSelect);
    yui = await startYui();
    const client = await yui.ready(HELLO_ASK);
    const release = gate();
    questionGateway.holdGet = release.promise;
    const pending = yui.sendPayload(questionPayload(singleSelect.id));
    await until(() => questionGateway.calls.length === 1);
    await client.send({ type: "reset" });
    await until(() => yui?.dispatched.length === 1);
    release.open();
    expect(await pending).toEqual({ channel: "yui", messageId: singleSelect.id });
    await untilSettled();
    expect(await client.take(1, 100)).toEqual([]);
    expect(questionGateway.calls.filter((call) => call.method === "question.resolve")).toEqual([
      { method: "question.resolve", params: { id: singleSelect.id, cancel: true } },
    ]);
  });
});

describe("the replay of open Asks", () => {
  it("sends an open Ask again after ready and drops the expired one", async () => {
    const expired = { ...singleSelect, id: "rec-expired", expiresAtMs: 1 };
    questionGateway.records.set(singleSelect.id, singleSelect);
    questionGateway.records.set(expired.id, expired);
    yui = await startYui();
    const first = await yui.ready(HELLO_ASK);
    await yui.sendPayload(questionPayload(singleSelect.id));
    await first.take(1);
    await yui.sendPayload(questionPayload(expired.id));
    await first.take(1);
    first.close();
    const second = await yui.connect(HELLO_ASK);
    expect(await second.take(3)).toEqual([READY, NO_DELEGATIONS, singleSelectFrame]);
    expect(await second.take(1, 100)).toEqual([]);
  });
});

describe("a question that cannot be shown whole reaches the chat as text", () => {
  it.each([
    ["a secret question", { ...singleSelect, id: "rec-secret", questions: [{ ...singleSelect.questions[0], isSecret: true }] }],
    ["a record whose ask frame exceeds the frame size cap", { ...singleSelect, id: "rec-big", questions: [{ ...singleSelect.questions[0], question: "x".repeat(300_000) }] }],
  ])("%s takes the text path", async (_name, record) => {
    questionGateway.records.set(record.id, record);
    yui = await startYui();
    const client = await yui.ready(HELLO_ASK);
    const result = await yui.sendPayload(questionPayload(record.id));
    expect(result).toEqual({ channel: "yui", messageId: MINTED });
    expect(await client.take(2)).toEqual([render(MINTED, ["Pick one"]), turnEnd(MINTED)]);
    expect(await client.take(1, 100)).toEqual([]);
  });
});

describe("a question the turn's own delivery carries", () => {
  let toolPayload: Record<string, unknown> | undefined;

  beforeEach(async () => {
    toolPayload = undefined;
    questionGateway.records.set(singleSelect.id, singleSelect);
    yui = await startYui({
      dispatch: async ({ delivery, replyOptions }: DispatchParams) => {
        if (toolPayload) await delivery.deliver(toolPayload as never, { kind: "tool" });
        replyOptions.onAgentRunTerminalOutcome("completed");
        return { admission: { kind: "dispatch" }, dispatched: true, dispatchResult: {} };
      },
    });
  });

  it.each([
    ["a chat that accepts ask presents the question and sends no text", HELLO_ASK, questionPayload(singleSelect.id), [singleSelectFrame, turnEnd("1")]],
    ["a chat that does not accept ask gets the text in its turn", { type: "hello", chat_id: CHAT, key: KEY, accepts: ["error"] }, questionPayload(singleSelect.id), [render("1", ["Pick one"]), turnEnd("1")]],
    ["a tool delivery that names no question sends nothing", HELLO_ASK, { text: "Working" }, [turnEnd("1")]],
  ])("%s", async (_name, hello, payload, expected) => {
    toolPayload = payload;
    const client = (await yui?.ready(hello)) as Awaited<ReturnType<Yui["ready"]>>;
    await client.send(turn("1"));
    expect(await client.take(expected.length)).toEqual(expected);
  });
});

describe("an already-ended question record", () => {
  it("sends the ask frame before it registers the record's end", async () => {
    questionGateway.finalizeOnRegister = true;
    questionGateway.records.set(singleSelect.id, singleSelect);
    yui = await startYui();
    const client = await yui.ready(HELLO_ASK);
    await yui.sendPayload(questionPayload(singleSelect.id));
    expect(await client.take(2)).toEqual([singleSelectFrame, { type: "ask_end", ask_id: singleSelect.id }]);
  });
});

describe("the same question delivered twice", () => {
  it("opens one Ask for both routes", async () => {
    let deliver: ((payload: Record<string, unknown>, info: { kind: string }) => Promise<unknown>) | undefined;
    const release = gate();
    questionGateway.records.set(singleSelect.id, singleSelect);
    yui = await startYui({
      dispatch: async ({ delivery, replyOptions }: DispatchParams) => {
        deliver = delivery.deliver as never;
        await release.promise;
        replyOptions.onAgentRunTerminalOutcome("completed");
        return { admission: { kind: "dispatch" }, dispatched: true, dispatchResult: {} };
      },
    });
    const client = await yui.ready(HELLO_ASK);
    await client.send(turn("1"));
    await until(() => deliver !== undefined);
    await yui.sendPayload(questionPayload(singleSelect.id));
    await deliver?.(questionPayload(singleSelect.id), { kind: "tool" });
    release.open();
    expect(await client.take(2)).toEqual([singleSelectFrame, turnEnd("1")]);
    expect(await client.take(1, 100)).toEqual([]);
  });
});

describe("the replay of an Ask whose answer is in flight", () => {
  it("sends no second ask while the resolve is held", async () => {
    const release = gate();
    questionGateway.onResolve = () => release.promise;
    questionGateway.records.set(singleSelect.id, singleSelect);
    yui = await startYui();
    const first = await yui.ready(HELLO_ASK);
    await yui.sendPayload(questionPayload(singleSelect.id));
    await first.take(1);
    await first.send({ type: "answer", ask_id: singleSelect.id, answers: { q1: { choice: "c1" } } });
    await until(() => questionGateway.calls.some((call) => call.method === "question.resolve"));
    first.close();
    const second = await yui.connect(HELLO_ASK);
    expect(await second.take(2)).toEqual([READY, NO_DELEGATIONS]);
    expect(await second.take(1, 100)).toEqual([]);
    release.open();
  });
});

describe("a resolve that fails", () => {
  beforeEach(async () => {
    questionGateway.records.set(singleSelect.id, singleSelect);
    yui = await startYui();
  });

  it("presents the Ask again with no ask_end when the resolve fails, and a second answer resolves it", async () => {
    const client = (await yui?.ready(HELLO_ASK)) as Awaited<ReturnType<Yui["ready"]>>;
    await yui?.sendPayload(questionPayload(singleSelect.id));
    await client.take(1);
    questionGateway.onResolve = () => {
      throw new Error("gateway went away");
    };
    await client.send({ type: "answer", ask_id: singleSelect.id, answers: { q1: { choice: "c1" } } });
    await until(() => questionGateway.calls.some((call) => call.method === "question.resolve"));
    await untilSettled();
    expect(await client.take(1)).toEqual([singleSelectFrame]);
    expect(await client.take(1, 100)).toEqual([]);
    questionGateway.onResolve = undefined;
    questionGateway.calls.length = 0;
    await client.send({ type: "answer", ask_id: singleSelect.id, answers: { q1: { choice: "c1" } } });
    await until(() => questionGateway.calls.some((call) => call.method === "question.resolve"));
    expect(questionGateway.calls).toEqual([
      {
        method: "question.resolve",
        params: { id: singleSelect.id, answers: { answers: { deploy: ["ship"] } }, resolvedBy: `yui:${CHAT}` },
      },
    ]);
  });

  it("sends ask_end when the record ended in flight and the resolve then fails", async () => {
    const client = (await yui?.ready(HELLO_ASK)) as Awaited<ReturnType<Yui["ready"]>>;
    await yui?.sendPayload(questionPayload(singleSelect.id));
    await client.take(1);
    const release = gate();
    questionGateway.onResolve = () => {
      questionGateway.deliver(singleSelect.id, "Answered: Ship it");
      return release.promise.then(() => {
        throw new Error("gateway went away");
      });
    };
    await client.send({ type: "answer", ask_id: singleSelect.id, answers: { q1: { choice: "c1" } } });
    await until(() => questionGateway.calls.some((call) => call.method === "question.resolve"));
    release.open();
    await untilSettled();
    expect(await client.take(1)).toEqual([{ type: "ask_end", ask_id: singleSelect.id }]);
  });
});

describe("a question record the mapping cannot show", () => {
  const record = (id: string, question: unknown): Record<string, unknown> => ({
    id,
    status: "pending",
    createdAtMs: 1,
    expiresAtMs: EXPIRES,
    questions: [question],
  });
  const labels = (count: number) => Array.from({ length: count }, (_v, i) => ({ label: `Option ${i + 1}` }));

  it.each([
    ["more than six options", record("rec-wide", { questionId: "wide", header: "", question: "Pick one?", options: labels(7) })],
    ["no option and no free text", record("rec-bare", { questionId: "bare", header: "", question: "Pick something?", isOther: false })],
    ["an empty prompt", record("rec-empty", { questionId: "empty", header: "", question: "", options: [{ label: "A" }] })],
    [
      "a multi-select question with no options",
      record("rec-multi", { questionId: "multi", header: "", question: "Pick?", options: [], multiSelect: true, isOther: true }),
    ],
    ["a null option", record("rec-null-option", { questionId: "nullopt", header: "", question: "Pick?", options: [null] })],
    ["a null question", record("rec-null-question", null)],
  ])("%s takes the text path and leaves open unrejected", async (_name, malformed) => {
    questionGateway.records.set(malformed.id as string, malformed);
    yui = await startYui();
    const client = await yui.ready(HELLO_ASK);
    await expect(yui.sendPayload(questionPayload(malformed.id as string))).resolves.toEqual({ channel: "yui", messageId: MINTED });
    expect(await client.take(2)).toEqual([render(MINTED, ["Pick one"]), turnEnd(MINTED)]);
    expect(await client.take(1, 100)).toEqual([]);
  });
});

describe("the account's question client", () => {
  it("stops with the account and answers no late call", async () => {
    let deliver: ((payload: Record<string, unknown>, info: { kind: string }) => Promise<unknown>) | undefined;
    questionGateway.records.set(singleSelect.id, singleSelect);
    yui = await startYui({
      dispatch: async ({ delivery }: DispatchParams) => {
        deliver = delivery.deliver as never;
        return { admission: { kind: "dispatch" }, dispatched: true, dispatchResult: {} };
      },
    });
    const client = await yui.ready(HELLO_ASK);
    await client.send(turn("1"));
    await until(() => deliver !== undefined);
    await yui.sendPayload(questionPayload(singleSelect.id));
    await until(() => questionGateway.clients.length === 1);
    await yui.close();
    yui = undefined;
    expect(questionGateway.clients[0]?.stopped).toBe(true);
    questionGateway.calls.length = 0;
    await deliver?.(questionPayload(singleSelect.id), { kind: "tool" });
    await untilSettled();
    expect(questionGateway.clients.length).toBe(1);
    expect(questionGateway.calls.some((call) => call.method === "question.get")).toBe(false);
  });
});

describe("the question client after the account has stopped", () => {
  it("answers the late cancel of a raced record read with no client and no call", async () => {
    questionGateway.records.set(singleSelect.id, singleSelect);
    yui = await startYui();
    const client = await yui.ready(HELLO_ASK);
    const release = gate();
    questionGateway.holdGet = release.promise;
    const pending = yui.sendPayload(questionPayload(singleSelect.id));
    await until(() => questionGateway.calls.length === 1);
    await client.send({ type: "reset" });
    await until(() => yui?.dispatched.length === 1);
    await yui.close();
    yui = undefined;
    release.open();
    await expect(pending).resolves.toEqual({ channel: "yui", messageId: singleSelect.id });
    await untilSettled();
    expect(questionGateway.clients.length).toBe(1);
    expect(questionGateway.clients[0]?.stopped).toBe(true);
    expect(questionGateway.calls.some((call) => call.method === "question.resolve")).toBe(false);
  });
});
