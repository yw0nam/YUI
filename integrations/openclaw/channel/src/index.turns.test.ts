import { afterEach, describe, expect, it } from "vitest";
import {
  aborted,
  CHAT,
  HELLO,
  gate,
  render,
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

describe("turns on the YUI socket", () => {
  it("aborts a stopped turn's run and ends the turn", async () => {
    let signal: AbortSignal | undefined;
    yui = await startYui({
      dispatch: async ({ replyOptions }: DispatchParams) => {
        signal = replyOptions.abortSignal;
        await aborted(signal);
      },
    });
    const client = await yui.ready();
    await client.send(turn("1"));
    await until(() => yui?.dispatched.length === 1);
    await client.send({ type: "stop", turn_ids: ["1"] });
    expect(await client.take(2)).toEqual([turnEnd("1")]);
    expect(signal?.aborted).toBe(true);
  });

  it("sends a run's reply under the later turn that steered into it and ends both turns", async () => {
    const release = gate();
    yui = await startYui({
      dispatch: async ({ replyOptions, delivery }: DispatchParams) => {
        if (yui?.dispatched.length === 2) {
          return { admission: { kind: "dispatch" }, dispatched: true, dispatchResult: { deferredToActiveRun: "steer" } };
        }
        await release.promise;
        await delivery.deliver({ text: "Both done." }, { kind: "final" });
        replyOptions.onAgentRunTerminalOutcome("completed");
      },
    });
    const client = await yui.ready();
    await client.send(turn("1", "Start."));
    await until(() => yui?.dispatched.length === 1);
    await client.send(turn("2", "And this too."));
    await until(() => yui?.dispatched.length === 2);
    release.open();
    expect(await client.take(4)).toEqual([render("2", ["Both done."]), turnEnd("1"), turnEnd("2")]);
  });

  it("stops only the named turn when a later turn queues behind it", async () => {
    const signals: AbortSignal[] = [];
    let queued: DispatchParams | undefined;
    yui = await startYui({
      dispatch: async ({ replyOptions }: DispatchParams) => {
        signals.push(replyOptions.abortSignal);
        if (signals.length === 2) {
          queued = replyOptions;
          return { admission: { kind: "dispatch" }, dispatched: true, dispatchResult: { deferredToActiveRun: "followup" } };
        }
        await aborted(replyOptions.abortSignal);
      },
    });
    const client = await yui.ready();
    await client.send(turn("1", "Start."));
    await until(() => yui?.dispatched.length === 1);
    await client.send(turn("2", "Then this."));
    await until(() => yui?.dispatched.length === 2);
    await client.send({ type: "stop", turn_ids: ["1"] });
    expect(await client.take(1)).toEqual([turnEnd("1")]);
    await queued?.onQueuedFollowupReplyBatch({
      kind: "queued-followup",
      runId: "run-2",
      originatingChannel: "yui",
      payloads: [{ text: "Second." }],
      completion: { kind: "completed" },
    });
    expect(await client.take(3)).toEqual([render("2", ["Second."]), turnEnd("2")]);
    expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
  });

  it.each([
    { accepts: "error", hello: HELLO, failure: [{ type: "error", turn_id: "1", message: "Provider returned 429" }] },
    { accepts: "nothing", hello: { type: "hello", chat_id: CHAT }, failure: [render("1", ["Provider returned 429"])] },
  ])("ends a failed turn after its failure for a client that accepts $accepts", async ({ hello, failure }) => {
    yui = await startYui({
      dispatch: async () => {
        throw new Error("Provider returned 429");
      },
    });
    const client = await yui.ready(hello);
    await client.send(turn("1"));
    expect(await client.take(3)).toEqual([...failure, turnEnd("1")]);
  });

  it("renders a failure held for an away client as a line when its next hello does not accept error", async () => {
    const release = gate();
    yui = await startYui({
      dispatch: async () => {
        await release.promise;
        throw new Error("Provider returned 429");
      },
    });
    const first = await yui.ready();
    await first.send(turn("1"));
    await until(() => yui?.dispatched.length === 1);
    first.close();
    await first.closed;
    release.open();
    await until(() => false, 100);
    const second = yui.connect({ type: "hello", chat_id: CHAT });
    expect(await second.take(4)).toEqual([
      { type: "ready", chat_id: CHAT },
      render("1", ["Provider returned 429"]),
      turnEnd("1"),
    ]);
  });

  it("dispatches the reset trigger as an authorized command and renders nothing from it", async () => {
    yui = await startYui({
      dispatch: async ({ delivery }: DispatchParams) => {
        await delivery.deliver({ text: "New session started." }, { kind: "final" });
      },
    });
    const client = await yui.ready();
    await client.send({ type: "reset" });
    await until(() => yui?.dispatched.length === 1);
    const context = yui.dispatched[0]?.ctxPayload;
    expect({ text: context?.message?.commandBody, access: context?.access, extra: context?.extra }).toEqual({
      text: "/new",
      access: { commands: { authorized: true } },
      extra: undefined,
    });
    expect(await client.take(1, 300)).toEqual([]);
  });
});
