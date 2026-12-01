import { afterEach, describe, expect, it } from "vitest";
import {
  gate,
  MINTED,
  render,
  SESSION,
  speech,
  startYui,
  turn,
  turnEnd,
  until,
  type DispatchParams,
  type Yui,
} from "./test-support/yui.js";

let yui: Yui | undefined;
afterEach(async () => {
  await yui?.close();
  yui = undefined;
});

describe("replies on the YUI socket", () => {
  it.each([{ snapshots: ["One. Two. Thr"] }, { snapshots: ["One. Tw", "One. Two. Thr"] }])(
    "speaks each streamed sentence once and renders only the unsent tail ($snapshots)",
    async ({ snapshots }) => {
      yui = await startYui({
        dispatch: async ({ replyOptions, delivery }: DispatchParams) => {
          for (const text of snapshots) await replyOptions.onPartialReply({ text });
          await delivery.deliver({ text: "One. Two. Three." }, { kind: "final" });
          replyOptions.onAgentRunTerminalOutcome("completed");
        },
      });
      const client = await yui.ready();
      await client.send(turn("1", "Count to three."));
      expect(await client.take(5)).toEqual([
        speech("1", "One."),
        speech("1", "Two."),
        render("1", ["Three."]),
        turnEnd("1"),
      ]);
    },
  );

  it("renders a reply the agent sends with the message tool once, under the running turn", async () => {
    yui = await startYui({
      dispatch: async ({ replyOptions }: DispatchParams) => {
        await yui?.sendText("All green.", SESSION);
        replyOptions.onAgentRunTerminalOutcome("completed");
      },
    });
    const client = await yui.ready();
    await client.send(turn("1", "How did the tests go?"));
    expect(await client.take(3)).toEqual([render("1", ["All green."]), turnEnd("1")]);
  });

  it("says each part of a run's reply once across speech, a message-tool send and the final", async () => {
    yui = await startYui({
      dispatch: async ({ replyOptions, delivery }: DispatchParams) => {
        await replyOptions.onPartialReply({ text: "One. Tw" });
        await yui?.sendText("One. Two.", SESSION);
        await delivery.deliver({ text: "One. Two." }, { kind: "final" });
        replyOptions.onAgentRunTerminalOutcome("completed");
      },
    });
    const client = await yui.ready();
    await client.send(turn("1", "Count to two."));
    expect(await client.take(4)).toEqual([speech("1", "One."), render("1", ["Two."]), turnEnd("1")]);
  });

  it("trims a render over 256 KiB to fit the frame size", async () => {
    yui = await startYui();
    const client = await yui.ready();
    await yui.sendText("a".repeat(300_000), SESSION);
    const [frame] = await client.take(1);
    expect(Buffer.byteLength(JSON.stringify(frame))).toBeLessThanOrEqual(262_144);
    expect(frame?.segments[0].speech.length).toBeGreaterThan(260_000);
  });

  it("renders a send with no turn running under a minted id and ends it", async () => {
    yui = await startYui();
    const client = await yui.ready();
    await yui.sendText("Build finished.", SESSION);
    expect(await client.take(3)).toEqual([render(MINTED, ["Build finished."]), turnEnd(MINTED)]);
  });

  it("holds a send while the socket is away and flushes it after the next ready", async () => {
    yui = await startYui();
    const first = await yui.ready();
    first.close();
    await first.closed;
    await yui.sendText("Build finished.", SESSION);
    const second = yui.connect();
    expect(await second.take(4)).toEqual([
      { type: "ready", chat_id: "yui-3f9a2c1d" },
      render(MINTED, ["Build finished."]),
      turnEnd(MINTED),
    ]);
  });

  it("renders a send from another session as backend-started speech while a turn runs", async () => {
    const release = gate();
    yui = await startYui({
      dispatch: async ({ replyOptions, delivery }: DispatchParams) => {
        await release.promise;
        await delivery.deliver({ text: "Done." }, { kind: "final" });
        replyOptions.onAgentRunTerminalOutcome("completed");
      },
    });
    const client = await yui.ready();
    await client.send(turn("1", "Wait for it."));
    await until(() => yui?.dispatched.length === 1);
    await yui.sendText("The nightly job passed.", "agent:main:cron:job-1:run:run-1");
    release.open();
    expect(await client.take(5)).toEqual([
      render(MINTED, ["The nightly job passed."]),
      turnEnd(MINTED),
      render("1", ["Done."]),
      turnEnd("1"),
    ]);
  });
});
