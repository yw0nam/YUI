import { afterEach, describe, expect, it } from "vitest";
import {
  aborted,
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
});
