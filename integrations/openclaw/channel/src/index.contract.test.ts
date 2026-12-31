import { afterEach, describe, expect, it } from "vitest";
import { fixtures, NO_DELEGATIONS, READY, startYui, turn, turnEnd, type Yui } from "./test-support/yui.js";

let yui: Yui | undefined;
afterEach(async () => {
  await yui?.close();
  yui = undefined;
});

describe("the WebSocket frame fixtures", () => {
  it("takes every client fixture frame without an error frame or a close", async () => {
    const { hello, ...frames } = fixtures.client;
    yui = await startYui({ key: hello.key });
    const client = yui.connect(hello);
    expect(await client.take(2)).toEqual([READY, NO_DELEGATIONS]);
    for (const frame of Object.values(frames)) await client.send(frame);
    await client.send(turn("2"));
    expect(await client.take(3)).toEqual([turnEnd(fixtures.client.turn.turn_id), turnEnd("2")]);
  });
});
