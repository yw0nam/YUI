import { afterEach, describe, expect, it } from "vitest";
import entry from "./index.js";
import { CHAT, READY, startYui, turn, until, type Yui } from "./test-support/yui.js";

let yui: Yui | undefined;
afterEach(async () => {
  await yui?.close();
  yui = undefined;
});

describe("the YUI socket", () => {
  it("advertises the 4 MiB turn frame cap in ready", async () => {
    yui = await startYui();
    const client = yui.connect();
    expect(await client.take(1)).toEqual([READY]);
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
