import { afterEach, describe, expect, it } from "vitest";
import entry from "./index.js";
import {
  CHAT,
  type Client,
  type DispatchParams,
  fixtures,
  gate,
  startYui,
  turn,
  turnEnd,
  until,
  type Yui,
} from "./test-support/yui.js";

type Tool = { name: string; parameters: unknown; execute: (id: string, params: unknown, signal?: AbortSignal) => Promise<unknown> };
type Factory = (ctx: Record<string, unknown>) => Tool | Tool[] | null | undefined;

/** The tools the entry's factories build for one run, as the host would ask for them. */
function toolsFor(ctx: Record<string, unknown>): Tool[] {
  const factories: Factory[] = [];
  entry.register({
    registrationMode: "full",
    runtime: {},
    registerChannel: () => {},
    registerTool: (factory: Factory) => factories.push(factory),
    on: () => {},
  } as never);
  return factories.flatMap((factory) => factory(ctx) ?? []);
}

const YUI_RUN = { messageChannel: "yui", nativeChannelId: CHAT, agentAccountId: "default" };
// The fixture hello declares body_action and a vocabulary.
const BODY_ACTION = fixtures.client.hello.tools[0].function;

let yui: Yui | undefined;
afterEach(async () => {
  await yui?.close();
  yui = undefined;
});

/** A chat whose hello declared body_action, with turn 1 running until `release` opens. */
async function runningChat(dispatch?: (params: DispatchParams) => unknown) {
  const release = gate();
  yui = await startYui({ key: fixtures.client.hello.key, dispatch: dispatch ?? (() => release.promise) });
  const client = await yui.ready(fixtures.client.hello);
  await client.send(turn("1"));
  await until(() => yui?.dispatched.length === 1);
  return { client, release };
}

describe("client tools on the YUI socket", () => {
  it("gives a YUI chat's run generate_express and the tools its hello declared, and another channel's run none", async () => {
    await runningChat();
    const tools = toolsFor(YUI_RUN);
    expect(tools.map((tool) => tool.name).sort()).toEqual(["body_action", "generate_express"]);
    expect(tools.find((tool) => tool.name === "body_action")?.parameters).toEqual(BODY_ACTION.parameters);
    expect(toolsFor({ messageChannel: "telegram", nativeChannelId: "4242", agentAccountId: "default" })).toEqual([]);
  });

  it("forwards a body_action call as a tool_call and returns the client's tool_result", async () => {
    const { client } = await runningChat();
    const bodyAction = toolsFor(YUI_RUN).find((tool) => tool.name === "body_action");
    const result = bodyAction?.execute("call-1", { action: "stand" });
    const [call] = await client.take(1);
    expect(call).toEqual({ type: "tool_call", id: expect.any(String), turn_id: "1", name: "body_action", arguments: { action: "stand" } });
    await client.send({ type: "tool_result", id: call?.id, turn_id: "1", result: "ok" });
    expect(await result).toMatchObject({ content: [{ type: "text", text: "ok" }] });
  });

  it.each([
    { ending: "a stop of its turn", end: (client: Client) => client.send({ type: "stop", turn_ids: ["1"] }), result: "error: turn stopped" },
    { ending: "the socket closing", end: async (client: Client) => client.close(), result: "error: client disconnected" },
  ])("answers a forwarded call at once on $ending", async ({ end, result }) => {
    const { client } = await runningChat();
    const bodyAction = toolsFor(YUI_RUN).find((tool) => tool.name === "body_action");
    const answer = bodyAction?.execute("call-1", { action: "stand" });
    await client.take(1);
    await end(client);
    expect(await answer).toMatchObject({ content: [{ type: "text", text: result }] });
  });

  it("places a generate_express cue on the sentence of the reply it names", async () => {
    const { client } = await runningChat(async ({ replyOptions, delivery }: DispatchParams) => {
      const express = toolsFor(YUI_RUN).find((tool) => tool.name === "generate_express");
      await express?.execute("call-1", { cues: [{ emotion_id: "sad", sentence: "Two failed" }] });
      await delivery.deliver({ text: "All green. Two failed, though." }, { kind: "final" });
      replyOptions.onAgentRunTerminalOutcome("completed");
    });
    expect(await client.take(2)).toEqual([
      {
        type: "render",
        turn_id: "1",
        source: "openclaw",
        segments: [
          { cues: [], speech: "All green." },
          { cues: [{ emotion_id: "sad" }], speech: "Two failed, though." },
        ],
      },
      turnEnd("1"),
    ]);
  });
});
