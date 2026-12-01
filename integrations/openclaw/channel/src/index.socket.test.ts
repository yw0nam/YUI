import { afterEach, describe, expect, it } from "vitest";
import { CHAT, startYui, turn, type Yui } from "./test-support/yui.js";

let yui: Yui | undefined;
afterEach(async () => {
  await yui?.close();
  yui = undefined;
});

describe("the YUI socket", () => {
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
});
