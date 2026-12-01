import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type Client,
  fixtures,
  gate,
  startYui,
  toolNamed,
  toolsFor,
  turn,
  until,
  type Yui,
} from "./test-support/yui.js";

// The fixture hello declares body_action and a vocabulary.
const BODY_ACTION = fixtures.client.hello.tools[0].function;

const json = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

let yui: Yui | undefined;
afterEach(async () => {
  vi.useRealTimers();
  await yui?.close();
  yui = undefined;
});

/** A chat whose hello declared body_action, with turn 1 running until the test ends. */
async function runningChat() {
  const release = gate();
  yui = await startYui({ key: fixtures.client.hello.key, dispatch: () => release.promise });
  const client = await yui.ready(fixtures.client.hello);
  await client.send(turn("1"));
  await until(() => yui?.dispatched.length === 1);
  return client;
}

const stand = () => toolNamed("body_action")?.execute("call-1", { action: "stand" });

/** The call's answer, or "unanswered" when none comes within a second. */
const answered = (result: Promise<unknown> | undefined) =>
  Promise.race([result, new Promise((resolve) => setTimeout(() => resolve("unanswered"), 1000))]);

describe("client tools on the YUI socket", () => {
  it("declares in the manifest the contract's built-in client tools", () => {
    expect([...json("../openclaw.plugin.json").contracts.tools].sort()).toEqual(
      [...json("../../../../src/contract/builtin-client-tools.json")].sort(),
    );
  });

  it("gives a YUI chat's run generate_express and the tools its hello declared, and another channel's run none", async () => {
    await runningChat();
    const tools = toolsFor();
    expect(tools.map((tool) => tool.name).sort()).toEqual(["body_action", "generate_express"]);
    expect(tools.find((tool) => tool.name === "body_action")?.parameters).toEqual(BODY_ACTION.parameters);
    expect(toolsFor({ messageChannel: "telegram", nativeChannelId: "4242", agentAccountId: "default" })).toEqual([]);
  });

  it.each([
    { answer: "text", images: undefined, content: [{ type: "text", text: "ok" }] },
    {
      answer: "an image",
      images: ["data:image/png;base64,iVBORw0KGgo="],
      content: [
        { type: "text", text: "ok" },
        { type: "image", mimeType: "image/png", data: "iVBORw0KGgo=" },
      ],
    },
  ])("forwards a body_action call as a tool_call and returns the client's $answer", async ({ images, content }) => {
    const client = await runningChat();
    const result = stand();
    const [call] = await client.take(1);
    expect(call).toEqual({ type: "tool_call", id: expect.any(String), turn_id: "1", name: "body_action", arguments: { action: "stand" } });
    await client.send({ type: "tool_result", id: call?.id, turn_id: "1", result: "ok", ...(images ? { images } : {}) });
    expect(await result).toMatchObject({ content });
  });

  it("sends a chat's calls one at a time", async () => {
    const client = await runningChat();
    const first = stand();
    const second = stand();
    const sent = await client.take(2, 300);
    expect(sent.map((frame) => frame.type)).toEqual(["tool_call"]);
    const [call] = sent;
    await client.send({ type: "tool_result", id: call?.id, turn_id: "1", result: "ok" });
    await first;
    const [next] = await client.take(1);
    expect(next).toMatchObject({ type: "tool_call", name: "body_action" });
    expect(next?.id).not.toBe(call?.id);
    await client.send({ type: "tool_result", id: next?.id, turn_id: "1", result: "busy" });
    expect(await second).toMatchObject({ content: [{ type: "text", text: "busy" }] });
  });

  it("answers a call the client leaves unanswered once its wait passes", async () => {
    const client = await runningChat();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    const result = stand();
    await client.take(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await answered(result)).toMatchObject({ content: [{ type: "text", text: "error: no reply from the client within 20 s" }] });
  });

  it.each([
    { ending: "a stop of its turn", end: (client: Client) => client.send({ type: "stop", turn_ids: ["1"] }), result: "error: turn stopped" },
    { ending: "a reset", end: (client: Client) => client.send({ type: "reset" }), result: "error: turn stopped" },
    { ending: "the socket closing", end: async (client: Client) => client.close(), result: "error: client disconnected" },
    {
      ending: "another socket taking the chat",
      end: async () => {
        await yui?.ready(fixtures.client.hello);
      },
      result: "error: client disconnected",
    },
  ])("answers a forwarded call at once on $ending", async ({ end, result }) => {
    const client = await runningChat();
    const answer = stand();
    await client.take(1);
    await end(client);
    expect(await answered(answer)).toMatchObject({ content: [{ type: "text", text: result }] });
  });
});
