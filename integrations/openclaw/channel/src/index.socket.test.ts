import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import entry from "./index.js";
import {
  CHAT,
  type Client,
  type Frame,
  fixtures,
  gate,
  HELLO,
  READY,
  startYui,
  toolNamed,
  turn,
  until,
  VERSION,
  type Yui,
} from "./test-support/yui.js";

let yui: Yui | undefined;
afterEach(async () => {
  await yui?.close();
  yui = undefined;
});

const SIZE = 300_000;

/** `frame` with a padding field that makes its wire text exactly `size` bytes. */
function frameOfSize(frame: Frame, size: number): Frame {
  const empty = { ...frame, padding: "" };
  return { ...empty, padding: "x".repeat(size - Buffer.byteLength(JSON.stringify(empty))) };
}

/** The generate_express cue object's declared properties. */
function cueProperties() {
  const parameters = toolNamed("generate_express")?.parameters as {
    properties: { cues: { items: { properties: Record<string, unknown> } } };
  };
  return parameters.properties.cues.items.properties;
}

type DropRow = {
  type: string;
  frame: Frame;
  /** The oversize frame is the socket's first frame, its hello. */
  first?: boolean;
  /** What the frame would have changed, and still has not; a frame with no other effect proves itself by its warning. */
  unchanged?: (yui: Yui, client: Client) => unknown;
};

/** The call's answer, or "unanswered" when none comes within a second. */
const answered = (result: Promise<unknown> | undefined) =>
  Promise.race([result, new Promise((resolve) => setTimeout(() => resolve("unanswered"), 1000))]);

describe("the YUI socket", () => {
  it("drops a text-only tool_result frame over 256 KiB before it answers a pending call", async () => {
    const release = gate();
    yui = await startYui({ key: fixtures.client.hello.key, dispatch: () => release.promise });
    const client = await yui.ready(fixtures.client.hello);
    await client.send(turn("1"));
    await until(() => yui?.dispatched.length === 1);
    const answer = toolNamed("body_action")?.execute("call-1", { action: "stand" });
    const [call] = await client.take(1);
    await client.send(frameOfSize({ type: "tool_result", id: call?.id, turn_id: "1", result: "ok" }, SIZE));
    expect(await answered(answer)).toBe("unanswered");
    expect(yui.warns).toEqual([`yui: dropped an oversize tool_result frame (${SIZE} bytes)`]);
    await client.send({ type: "tool_result", id: call?.id, turn_id: "1", result: "ok" });
    expect(await answer).toMatchObject({ content: [{ type: "text", text: "ok" }] });
  });

  it.each<DropRow>([
    {
      type: "tool_result",
      frame: frameOfSize({ type: "tool_result", id: "c-1", turn_id: "1", result: "ok", images: [1] }, SIZE),
    },
    {
      type: "vocabulary",
      frame: frameOfSize({ type: "vocabulary", vocabulary: { emotion_ids: ["boom"], motion_ids: [] } }, SIZE),
      unchanged: () => expect(cueProperties()).toEqual({ sentence: { type: "string", description: expect.any(String) } }),
    },
    {
      type: "hello",
      frame: frameOfSize(HELLO, SIZE),
      first: true,
      unchanged: async (_yui, client) => expect(await client.take(1, 100)).toEqual([]),
    },
  ])("drops a $type frame over 256 KiB and keeps the socket open", async ({ type, frame, first, unchanged }) => {
    yui = await startYui();
    const client = yui.connect(first ? null : HELLO);
    if (!first) await client.take(1);
    await client.send(frame);
    await until(() => yui !== undefined && yui.warns.length > 0);
    await unchanged?.(yui, client);
    expect(yui.warns).toEqual([`yui: dropped an oversize ${type} frame (${SIZE} bytes)`]);
    if (first) await client.send(HELLO);
    await client.send(turn("1"));
    await until(() => yui?.dispatched.length === 1);
    expect(yui.dispatched.map(({ ctxPayload }) => ctxPayload.message.body)).toEqual(["Hello?"]);
  });

  it("advertises the 4 MiB turn frame cap in ready", async () => {
    yui = await startYui();
    const client = yui.connect();
    expect(await client.take(1)).toEqual([READY]);
  });

  it("names the release of the app in ready", async () => {
    yui = await startYui();
    const client = yui.connect();
    const root = JSON.parse(readFileSync(new URL("../../../../package.json", import.meta.url), "utf8"));
    expect((await client.take(1))[0]?.version).toBe(root.version);
  });

  it("answers a hello from another release with ready and warns once with both releases", async () => {
    yui = await startYui();
    const client = yui.connect({ ...HELLO, version: "0.0.1" });
    expect(await client.take(1)).toEqual([READY]);
    expect(yui.warns).toEqual([`yui: client is on release 0.0.1, this channel is ${VERSION}`]);
  });

  it("accepts a turn frame over 256 KiB", async () => {
    yui = await startYui();
    const client = await yui.ready();
    const text = "x".repeat(300_000);
    await client.send(turn("1", text));
    await until(() => yui?.dispatched.length === 1);
    expect(yui.dispatched[0]?.ctxPayload.message.body).toBe(text);
  });

  it("closes a hello with the wrong key with 4401 and sends nothing", async () => {
    yui = await startYui({ key: "right" });
    const client = yui.connect({ type: "hello", chat_id: CHAT, key: "wrong" });
    expect(await client.closed).toBe(4401);
    expect(await client.take(1, 100)).toEqual([]);
  });

  it("closes the first socket of a chat with 4409 when a second hello takes the chat", async () => {
    yui = await startYui();
    const first = await yui.ready();
    const second = await yui.ready();
    expect(await first.closed).toBe(4409);
    second.close();
  });

  it("closes a socket whose first frame is not a hello", async () => {
    yui = await startYui();
    const client = yui.connect(null);
    await client.send(turn("1"));
    expect(await client.closed).toBe(1008);
  });

  it("refuses to serve a host beyond loopback without a key", async () => {
    const plugin = entry.channelPlugin;
    const cfg = { channels: { yui: { host: "0.0.0.0", port: 0 } } };
    const statuses: unknown[] = [];
    const refusal = "yui: refusing to serve 0.0.0.0 without channels.yui.key";
    await expect(
      plugin.gateway?.startAccount?.({
        cfg,
        accountId: "default",
        account: plugin.config.resolveAccount(cfg, "default"),
        abortSignal: AbortSignal.abort(),
        getStatus: () => ({ accountId: "default" }),
        setStatus: (status: unknown) => statuses.push(status),
        channelRuntime: {},
      } as never),
    ).rejects.toThrow(refusal);
    expect(statuses).toEqual([{ accountId: "default", running: false, lastError: refusal }]);
  });
});
