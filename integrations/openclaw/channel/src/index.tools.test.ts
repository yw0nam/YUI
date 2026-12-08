import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type Client,
  fixtures,
  type Frame,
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

/** A hello declaring every forwarded client tool beside body_action, so a YUI run assembles all six. */
const ALL_TOOLS_HELLO = {
  ...fixtures.client.hello,
  tools: [
    ...fixtures.client.hello.tools,
    ...["address_character", "rate_relation", "yui_look_screen", "yui_run"].map((name) => ({
      type: "function",
      function: {
        name,
        description: `${name}, as the client declares it`,
        parameters: { type: "object", properties: {}, additionalProperties: false },
      },
    })),
  ],
};

const json = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

let yui: Yui | undefined;
afterEach(async () => {
  vi.useRealTimers();
  await yui?.close();
  yui = undefined;
});

/** A chat whose hello is `hello`, with turn 1 running until the test ends. */
async function runningChat(hello: Frame = fixtures.client.hello) {
  const release = gate();
  yui = await startYui({ key: hello.key, dispatch: () => release.promise });
  const client = await yui.ready(hello);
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

  it("finds a YUI run's chat by its session when the run carries no nativeChannelId, as on the Claude CLI runtime", async () => {
    await runningChat();
    const sessionKey = yui?.dispatched[0]?.route.sessionKey;
    const cliRun = { messageChannel: "yui", agentAccountId: "default", sessionKey };

    expect(toolsFor(cliRun).map((tool) => tool.name).sort()).toEqual(["body_action", "generate_express"]);
    expect(toolsFor({ ...cliRun, sessionKey: "agent:main:cron:nightly" })).toEqual([]);
  });

  it("declares every client tool of a YUI run directly visible under Tool Search", async () => {
    await runningChat(ALL_TOOLS_HELLO);
    const tools = toolsFor();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "address_character",
      "body_action",
      "generate_express",
      "rate_relation",
      "yui_look_screen",
      "yui_run",
    ]);
    for (const tool of tools) expect(tool.catalogMode).toBe("direct-only");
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

  it("accepts a tool_result frame over 256 KiB and returns its image", async () => {
    const client = await runningChat();
    const result = stand();
    const [call] = await client.take(1);
    const data = "i".repeat(300_000);
    await client.send({ type: "tool_result", id: call?.id, turn_id: "1", result: "ok", images: [`data:image/png;base64,${data}`] });
    expect(await answered(result)).toMatchObject({
      content: [
        { type: "text", text: "ok" },
        { type: "image", mimeType: "image/png", data },
      ],
    });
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

  it("forwards yui_look_screen and answers it after its 20 s wait", async () => {
    const client = await runningChat(ALL_TOOLS_HELLO);
    const tool = toolNamed("yui_look_screen");
    expect(tool?.name).toBe("yui_look_screen");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    const result = tool!.execute("call-1", {});
    await client.take(1);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(await answered(result)).toMatchObject({
      content: [{ type: "text", text: "error: no reply from the client within 20 s" }],
    });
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
