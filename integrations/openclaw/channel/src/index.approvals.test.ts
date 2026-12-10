// Cases: an OpenClaw exec or plugin approval delivered to a YUI chat as one Ask, and its answer.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHAT, MINTED, READY, render, startYui, turnEnd, until, type Frame, type Yui } from "./test-support/yui.js";

const gateway = vi.hoisted(() => ({ calls: [] as Record<string, unknown>[], applied: true, fail: false }));
vi.mock("openclaw/plugin-sdk/approval-gateway-runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("openclaw/plugin-sdk/approval-gateway-runtime")>();
  return {
    ...actual,
    resolveApprovalOverGateway: async (params: Record<string, unknown>) => {
      gateway.calls.push(params);
      if (gateway.fail) throw new Error("gateway went away");
      return { applied: gateway.applied, approval: {} };
    },
  };
});

let yui: Yui | undefined;
afterEach(async () => {
  await yui?.close();
  yui = undefined;
});
beforeEach(() => {
  gateway.calls.length = 0;
  gateway.applied = true;
  gateway.fail = false;
});

const EXPIRES = Date.now() + 120_000;
const HELLO_ASK = { type: "hello", chat_id: CHAT, accepts: ["error", "ask", "ask_end"] };
const ORIGIN = { turnSourceChannel: "yui", turnSourceTo: `yui:${CHAT}`, turnSourceAccountId: "default" };

const execRequest = (request: Record<string, unknown> = {}): Record<string, any> => ({
  id: "exec-1",
  approvalKind: "exec",
  createdAtMs: 1,
  expiresAtMs: EXPIRES,
  request: { command: "rm -rf build", cwd: "/tmp/project", warningText: "This command deletes files.", ...ORIGIN, ...request },
});
const pluginRequest = (request: Record<string, unknown> = {}): Record<string, any> => ({
  id: "plugin-1",
  approvalKind: "plugin",
  createdAtMs: 1,
  expiresAtMs: EXPIRES,
  request: {
    title: "Publish to the registry",
    description: "The plugin wants to publish the channel package.",
    detail: "It will run npm publish.",
    ...ORIGIN,
    ...request,
  },
});

const choices = (...ids: string[]) =>
  ids.map((id) => ({
    id,
    label: id === "allow-once" ? "Allow Once" : id === "allow-always" ? "Always Allow" : "Deny",
    ...(id === "allow-once" ? { tone: "primary" } : id === "deny" ? { tone: "danger" } : {}),
  }));
const ask = (askId: string, prompt: string, offered: string[]): Frame => ({
  type: "ask",
  ask: { ask_id: askId, questions: [{ id: "q1", prompt, choices: choices(...offered), text: false }] },
  expires_at: EXPIRES,
});
const execAsk = ask(
  "exec-1",
  "**Exec approval required**\n\n**This command deletes files.**\n\n```\nrm -rf build\n```\n\nWorking directory: `/tmp/project`",
  ["allow-once", "allow-always", "deny"],
);
const pluginAsk = ask(
  "plugin-1",
  "**Publish to the registry**\n\nThe plugin wants to publish the channel package.\n\nIt will run npm publish.",
  ["allow-once", "allow-always", "deny"],
);

/** Lets an in-flight resolve settle before the gateway calls are read. */
async function untilSettled(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
}

describe("an approval aimed at a YUI chat", () => {
  it.each([
    ["an exec approval", execRequest, execAsk],
    [
      "an exec approval whose command cannot always be allowed",
      () => execRequest({ unavailableDecisions: ["allow-always"] }),
      ask(
        "exec-1",
        "**Exec approval required**\n\n**This command deletes files.**\n\n```\nrm -rf build\n```\n\nWorking directory: `/tmp/project`",
        ["allow-once", "deny"],
      ),
    ],
    ["a plugin approval", pluginRequest, pluginAsk],
  ])("presents %s as one ask frame", async (_name, request, frame) => {
    yui = await startYui();
    const client = await yui.ready(HELLO_ASK);
    await yui.approvals.request(request());
    expect(await client.take(1)).toEqual([frame]);
    expect(await client.take(1, 100)).toEqual([]);
  });
});

describe("an answer to an open approval Ask", () => {
  let client: Awaited<ReturnType<Yui["ready"]>>;

  beforeEach(async () => {
    yui = await startYui();
    client = await yui.ready(HELLO_ASK);
    await yui.approvals.request(execRequest());
    await client.take(1);
    gateway.calls.length = 0;
  });

  it("resolves the approval with kind, id, reviewer and the chosen decision, and sends no ask_end", async () => {
    await client.send({ type: "answer", ask_id: "exec-1", answers: { q1: { choice: "allow-always" } } });
    await until(() => gateway.calls.length === 1);
    expect(gateway.calls).toEqual([
      {
        cfg: yui?.cfg,
        approvalId: "exec-1",
        approvalKind: "exec",
        decision: "allow-always",
        channel: "yui",
        accountId: "default",
        senderId: CHAT,
      },
    ]);
    expect(await client.take(1, 100)).toEqual([]);
  });

  it("closes the Ask when another reviewer won", async () => {
    gateway.applied = false;
    await client.send({ type: "answer", ask_id: "exec-1", answers: { q1: { choice: "deny" } } });
    await until(() => gateway.calls.length === 1);
    expect(await client.take(1)).toEqual([{ type: "ask_end", ask_id: "exec-1" }]);
  });

  it("refuses an answer from another chat and leaves the Ask open", async () => {
    const other = await yui?.ready({ type: "hello", chat_id: "yui-other", accepts: ["error", "ask", "ask_end"] });
    await other?.send({ type: "answer", ask_id: "exec-1", answers: { q1: { choice: "allow-once" } } });
    await untilSettled();
    expect(gateway.calls).toEqual([]);
    await client.send({ type: "answer", ask_id: "exec-1", answers: { q1: { choice: "allow-once" } } });
    await until(() => gateway.calls.length === 1);
  });

  it("keeps the Ask open, makes no Gateway call and resends the frame when the answer names no offered decision", async () => {
    await client.send({ type: "answer", ask_id: "exec-1", answers: { q1: { choice: "maybe" } } });
    expect(await client.take(1)).toEqual([execAsk]);
    expect(gateway.calls).toEqual([]);
    await client.send({ type: "answer", ask_id: "exec-1", answers: { q1: { choice: "deny" } } });
    await until(() => gateway.calls.length === 1);
    expect(gateway.calls.map((call) => call.decision)).toEqual(["deny"]);
  });

  it("keeps the Ask open and resends the frame when the Gateway resolve fails", async () => {
    gateway.fail = true;
    await client.send({ type: "answer", ask_id: "exec-1", answers: { q1: { choice: "deny" } } });
    expect(await client.take(1)).toEqual([execAsk]);
    gateway.fail = false;
    await client.send({ type: "answer", ask_id: "exec-1", answers: { q1: { choice: "deny" } } });
    await until(() => gateway.calls.length === 2);
    expect(gateway.calls.map((call) => call.decision)).toEqual(["deny", "deny"]);
  });

  it("drops the open approval Ask on reset", async () => {
    await client.send({ type: "reset" });
    expect(await client.take(1)).toEqual([{ type: "ask_end", ask_id: "exec-1" }]);
  });
});

describe("the account's approval context", () => {
  it("is disposed on teardown, so a later approval finds no handler", async () => {
    yui = await startYui();
    const closed = yui;
    await closed.close();
    yui = undefined;
    await expect(closed.approvals.request(execRequest())).rejects.toThrow("no approval handler");
  });
});

describe("an approval Ask that ends elsewhere", () => {
  it("sends ask_end when it is resolved elsewhere or expires, and does not replay it on reconnect", async () => {
    yui = await startYui();
    const client = await yui.ready(HELLO_ASK);
    await yui.approvals.request(execRequest());
    await client.take(1);
    await yui.approvals.resolve({ id: "exec-1", decision: "deny", resolvedBy: "another-surface", ts: 1 });
    expect(await client.take(1)).toEqual([{ type: "ask_end", ask_id: "exec-1" }]);

    await yui.approvals.request(pluginRequest());
    await client.take(1);
    await yui.approvals.expire("plugin-1");
    expect(await client.take(1)).toEqual([{ type: "ask_end", ask_id: "plugin-1" }]);

    client.close();
    const second = await yui.connect(HELLO_ASK);
    expect(await second.take(1)).toEqual([READY]);
    expect(await second.take(1, 100)).toEqual([]);
  });
});

describe("an approval on a chat that does not accept ask", () => {
  it("opens no Ask and leaves the approval text to the fallback", async () => {
    yui = await startYui();
    const client = await yui.ready({ type: "hello", chat_id: CHAT, accepts: ["error"] });
    await yui.approvals.request(execRequest());
    expect(await client.take(1, 100)).toEqual([]);
    expect(
      await yui.approvals.capability.delivery.shouldSuppressForwardingFallbackAsync({
        cfg: yui.cfg,
        approvalKind: "exec",
        target: { channel: "yui", to: `yui:${CHAT}`, accountId: "default" },
        request: execRequest() as never,
      }),
    ).toBe(false);
    await yui.sendPayload({ text: "Reply with: /approve exec-1 allow-once|allow-always|deny" });
    expect(await client.take(2)).toEqual([
      render(MINTED, ["Reply with: /approve exec-1 allow-once|allow-always|deny"]),
      turnEnd(MINTED),
    ]);
  });

  it("opens one Ask and suppresses the fallback on a chat that accepts ask", async () => {
    yui = await startYui();
    const client = await yui.ready(HELLO_ASK);
    await yui.approvals.request(execRequest());
    expect(await client.take(1)).toEqual([execAsk]);
    expect(
      await yui.approvals.capability.delivery.shouldSuppressForwardingFallbackAsync({
        cfg: yui.cfg,
        approvalKind: "exec",
        target: { channel: "yui", to: `yui:${CHAT}`, accountId: "default" },
        request: execRequest() as never,
      }),
    ).toBe(true);
    expect(await client.take(1, 100)).toEqual([]);
  });
});