import { afterEach, describe, expect, it } from "vitest";
import {
  aborted,
  type DispatchParams,
  fixtures,
  render,
  SESSION,
  startYui,
  toolNamed,
  turn,
  turnEnd,
  until,
  type Yui,
} from "./test-support/yui.js";

let yui: Yui | undefined;
afterEach(async () => {
  await yui?.close();
  yui = undefined;
});

/** A connected chat whose fixture hello declared the vocabulary `happy`, `sad`, and the tags 😆 and 👂. */
async function chat(dispatch?: (params: DispatchParams) => unknown) {
  yui = await startYui({ key: fixtures.client.hello.key, dispatch });
  return yui.ready(fixtures.client.hello);
}

const express = (cues: unknown[]) => toolNamed("generate_express")?.execute("call-1", { cues });

describe("generate_express cues on the YUI socket", () => {
  it.each([
    {
      reply: "the sentence a finished reply's cue names",
      cues: [{ emotion_id: "sad", sentence: "Two failed" }],
      answer: ({ delivery }: DispatchParams) => delivery.deliver({ text: "All green. Two failed, though." }, { kind: "final" }),
      frames: [
        {
          ...render("1", []),
          segments: [
            { cues: [], speech: "All green." },
            { cues: [{ emotion_id: "sad" }], speech: "Two failed, though." },
          ],
        },
      ],
    },
    {
      reply: "the first sentence of a message sent mid-turn, for a cue that names none",
      cues: [{ emotion_id: "happy" }],
      answer: () => yui?.sendText("All green. Two failed.", SESSION),
      frames: [
        {
          ...render("1", []),
          segments: [
            { cues: [{ emotion_id: "happy" }], speech: "All green." },
            { cues: [], speech: "Two failed." },
          ],
        },
      ],
    },
    {
      reply: "the streamed sentence its cue names",
      cues: [{ emotion_id: "happy", sentence: "All green" }],
      answer: async ({ replyOptions, delivery }: DispatchParams) => {
        replyOptions.onPartialReply({ text: "All green. Two" });
        await delivery.deliver({ text: "All green. Two failed." }, { kind: "final" });
      },
      frames: [
        { type: "speech", turn_id: "1", segments: [{ cues: [{ emotion_id: "happy" }], speech: "All green." }] },
        render("1", ["Two failed."]),
      ],
    },
  ])("places a cue on $reply", async ({ cues, answer, frames }) => {
    const client = await chat(async (params) => {
      await express(cues);
      await answer(params);
      params.replyOptions.onAgentRunTerminalOutcome("completed");
    });
    await client.send(turn("1"));
    expect(await client.take(frames.length + 1)).toEqual([...frames, turnEnd("1")]);
  });

  it("drops the cues of a stopped turn's run, so a turn queued behind it does not take them", async () => {
    let queued: DispatchParams["replyOptions"];
    let expressed = false;
    const client = await chat(async ({ replyOptions }: DispatchParams) => {
      if (yui?.dispatched.length === 2) {
        queued = replyOptions;
        return { admission: { kind: "dispatch" }, dispatched: true, dispatchResult: { deferredToActiveRun: "followup" } };
      }
      await express([{ emotion_id: "sad" }]);
      expressed = true;
      await aborted(replyOptions.abortSignal);
    });
    await client.send(turn("1", "Start."));
    await until(() => expressed);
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
    expect(await client.take(2)).toEqual([render("2", ["Second."]), turnEnd("2")]);
  });

  it.each([
    {
      value: "an emotion_id outside the vocabulary",
      cue: { emotion_id: "angry", motion_id: "happy" },
      result: { ok: true, applied: { motion_id: "happy" }, warnings: ["emotion_id 'angry' not in live vocabulary (dropped)"] },
    },
    {
      value: "an emotion_text tag outside the table",
      cue: { emotion_text: "😆🙃" },
      result: {
        ok: true,
        applied: { emotion_text: "😆" },
        warnings: ['emotion_text contains tokens not in live table (dropped): "🙃"'],
        emotion_text_table: { "😆": "joyfully", "👂": "whisper" },
      },
    },
  ])("drops $value from a cue and tells the model why", async ({ cue, result }) => {
    await chat();
    const answer = (await express([cue])) as { content: { text: string }[] };
    expect(JSON.parse(answer.content[0].text)).toEqual({ ok: true, cues: [result] });
  });
});
