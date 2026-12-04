// Cases: a core `ask_user` question presented as an Ask, and the sends that fall back to text.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { questionGateway } from "./test-support/gateway.js";
import { CHAT, MINTED, render, startYui, turnEnd, type Frame, type Yui } from "./test-support/yui.js";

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
      registerChannelDelivery: (delivery: { questionId: string; deliveryId: string; finalize: (statusLine: string) => void }) =>
        questionGateway.deliveries.push(delivery),
    },
  };
});

let yui: Yui | undefined;
afterEach(async () => {
  await yui?.close();
  yui = undefined;
});
beforeEach(() => questionGateway.reset());

const EXPIRES = 1793690000000;
const HELLO_ASK = { type: "hello", chat_id: CHAT, accepts: ["error", "ask", "ask_end"] };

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
        text: false,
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
    yui = await startYui({ gateway: {} });
    const client = await yui.ready(HELLO_ASK);
    const result = await yui.sendPayload(questionPayload(record.id));
    expect(result).toEqual({ channel: "yui", messageId: record.id });
    expect(await client.take(1)).toEqual([frame]);
    expect(await client.take(1, 100)).toEqual([]);
  });
});

describe("a question that cannot be an Ask reaches the chat as text", () => {
  it.each([
    ["a hello without ask in accepts", { type: "hello", chat_id: CHAT, accepts: ["error"] } as Frame, questionPayload("rec-single")],
    ["a question record that cannot be read", HELLO_ASK, questionPayload("rec-missing")],
    ["a payload that names no question", HELLO_ASK, { text: "Pick one" }],
  ])("%s takes the text path", async (_name, hello, payload) => {
    yui = await startYui({ gateway: {} });
    const client = await yui.ready(hello);
    const result = await yui.sendPayload(payload);
    expect(result).toEqual({ channel: "yui", messageId: MINTED });
    expect(await client.take(2)).toEqual([render(MINTED, ["Pick one"]), turnEnd(MINTED)]);
    expect(await client.take(1, 100)).toEqual([]);
  });
});
