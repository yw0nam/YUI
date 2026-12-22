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

/** The fixture hello's voice schema, pinned. */
const VOICE_SCHEMA = {
  type: "object",
  properties: {
    tags: { type: "array", description: expect.any(String), items: { type: "string", enum: ["😆", "👂"] }, maxItems: 4 },
    caption: { type: "string", description: expect.any(String), maxLength: 200 },
  },
  required: [],
  additionalProperties: false,
};

/** A connected chat whose hello declared `vocabulary`. */
async function chatWith(vocabulary: unknown, dispatch?: (params: DispatchParams) => unknown) {
  yui = await startYui({ key: fixtures.client.hello.key, dispatch });
  return yui.ready({ ...fixtures.client.hello, vocabulary });
}

/** A connected chat whose fixture hello declared the vocabulary `happy`, `sad`, and the tags 😆 and 👂. */
async function chat(dispatch?: (params: DispatchParams) => unknown) {
  return chatWith(fixtures.client.hello.vocabulary, dispatch);
}

const express = (cues: unknown[]) => toolNamed("generate_express")?.execute("call-1", { cues });

/** The generate_express cue object's declared properties. */
function cueProperties(tool = toolNamed("generate_express")) {
  const parameters = tool?.parameters as { properties: { cues: { items: { properties: Record<string, unknown> } } } };
  return parameters.properties.cues.items.properties;
}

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
    {
      reply: "the strength its cue carries beside its emotion_id",
      cues: [{ emotion_id: "happy", strength: "low", sentence: "All green" }],
      answer: ({ delivery }: DispatchParams) => delivery.deliver({ text: "All green." }, { kind: "final" }),
      frames: [
        {
          ...render("1", []),
          segments: [{ cues: [{ emotion_id: "happy", strength: "low" }], speech: "All green." }],
        },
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
      result: { ok: true, accepted: { motion_id: "happy" }, warnings: ["emotion_id 'angry' not in live vocabulary (dropped)"] },
    },
    {
      value: "a voice outside the chat's schema",
      cue: { emotion_id: "happy", voice: { tags: ["🙂"] } },
      result: {
        ok: true,
        accepted: { emotion_id: "happy" },
        warnings: ["voice.tags[0] is not an allowed value (dropped)"],
        voice_schema: VOICE_SCHEMA,
      },
    },
    {
      value: "a non-string voice tag",
      cue: { emotion_id: "happy", voice: { tags: ["😆", 1] } },
      result: {
        ok: true,
        accepted: { emotion_id: "happy" },
        warnings: ["voice.tags[1] is not a string (dropped)"],
        voice_schema: VOICE_SCHEMA,
      },
    },
  ])("drops $value from a cue and tells the model why", async ({ cue, result }) => {
    await chat();
    const answer = (await express([cue])) as { content: { text: string }[] };
    expect(JSON.parse(answer.content[0].text)).toEqual({ ok: true, cues: [result] });
  });

  it("names the accepted cue accepted and not applied", async () => {
    await chat();
    const answer = (await express([{ emotion_id: "happy" }])) as { content: { text: string }[] };
    expect(JSON.parse(answer.content[0].text)).toEqual({
      ok: true,
      cues: [{ ok: true, accepted: { emotion_id: "happy" }, warnings: [] }],
    });
  });

  it.each(["sitting", "peeking"])(
    "drops a motion_id under a $hold hold and warns under accepted",
    async (hold) => {
      await chatWith({ ...fixtures.client.hello.vocabulary, motion_hold: hold });
      const answer = (await express([
        { emotion_id: "sad", motion_id: "happy", sentence: "Two failed" },
      ])) as { content: { text: string }[] };
      expect(JSON.parse(answer.content[0].text)).toEqual({
        ok: true,
        cues: [
          {
            ok: true,
            accepted: { emotion_id: "sad" },
            warnings: [`motion_id 'happy' dropped: the body holds its ${hold} pose`],
          },
        ],
      });
    },
  );

  it("reads a malformed motion_hold as no hold", async () => {
    await chatWith({
      emotion_ids: ["happy"],
      motion_ids: ["happy"],
      motion_hold: "standing",
      voice_schema: null,
      voice_spec_id: null,
    });
    const answer = (await express([{ motion_id: "happy" }])) as { content: { text: string }[] };
    expect(JSON.parse(answer.content[0].text)).toEqual({
      ok: true,
      cues: [{ ok: true, accepted: { motion_id: "happy" }, warnings: [] }],
    });
  });

  it("gates a call against the vocabulary declared after the tool was registered", async () => {
    const client = await chat(async ({ replyOptions, delivery }: DispatchParams) => {
      const answer = (await registered.execute("call-1", {
        cues: [{ motion_id: "happy", sentence: "All green" }],
      })) as { content: { text: string }[] };
      expect(JSON.parse(answer.content[0].text)).toEqual({
        ok: true,
        cues: [
          {
            ok: true,
            accepted: {},
            warnings: ["motion_id 'happy' dropped: the body holds its sitting pose"],
          },
        ],
      });
      await delivery.deliver({ text: "All green." }, { kind: "final" });
      replyOptions.onAgentRunTerminalOutcome("completed");
    });
    const registered = toolNamed("generate_express")!;
    await client.send({
      type: "vocabulary",
      vocabulary: { ...fixtures.client.hello.vocabulary, motion_hold: "sitting" },
    });
    await client.send(turn("1"));
    expect(await client.take(2)).toEqual([render("1", ["All green."]), turnEnd("1")]);
  });

  it("drops an invalid or orphaned strength from the cue and keeps both off the frames", async () => {
    const client = await chat(async ({ replyOptions, delivery }: DispatchParams) => {
      const answer = (await express([
        { emotion_id: "happy", strength: "loud", sentence: "All green" },
        { strength: "low", sentence: "Two failed" },
      ])) as { content: { text: string }[] };
      expect(JSON.parse(answer.content[0].text)).toEqual({
        ok: true,
        cues: [
          {
            ok: true,
            accepted: { emotion_id: "happy" },
            warnings: ["strength 'loud' is not low, medium or high (dropped)"],
          },
          { ok: true, accepted: {}, warnings: ["strength needs an emotion_id in the same cue (dropped)"] },
        ],
      });
      await delivery.deliver({ text: "All green. Two failed." }, { kind: "final" });
      replyOptions.onAgentRunTerminalOutcome("completed");
    });
    await client.send(turn("1"));
    expect(await client.take(2)).toEqual([
      {
        ...render("1", []),
        segments: [
          { cues: [{ emotion_id: "happy" }], speech: "All green." },
          { cues: [], speech: "Two failed." },
        ],
      },
      turnEnd("1"),
    ]);
  });

  it.each([
    {
      label: "a property type outside the subset",
      schema: { type: "object", properties: { tone: { type: "number", description: "not of the subset" } }, required: [], additionalProperties: false },
    },
    {
      label: "a non-number maxLength",
      schema: {
        type: "object",
        properties: { instructions: { type: "string", description: "how to speak", maxLength: "200" } },
        required: [],
        additionalProperties: false,
      },
    },
    {
      label: "a fractional maxLength",
      schema: {
        type: "object",
        properties: { instructions: { type: "string", description: "how to speak", maxLength: 5.5 } },
        required: [],
        additionalProperties: false,
      },
    },
    {
      label: "a non-number maxItems",
      schema: {
        type: "object",
        properties: {
          tags: { type: "array", description: "tags", items: { type: "string", enum: ["😆"] }, maxItems: "4" },
        },
        required: [],
        additionalProperties: false,
      },
    },
    {
      label: "a non-string enum",
      schema: {
        type: "object",
        properties: { style: { type: "string", description: "the style", enum: [1] } },
        required: [],
        additionalProperties: false,
      },
    },
    {
      label: "a non-string items.enum",
      schema: {
        type: "object",
        properties: { tags: { type: "array", description: "tags", items: { type: "string", enum: [1] } } },
        required: [],
        additionalProperties: false,
      },
    },
  ])("offers no voice when the published schema has $label", async ({ schema }) => {
    await chatWith({ emotion_ids: ["happy"], motion_ids: [], voice_schema: schema, voice_spec_id: "spec-1" });
    const tool = toolNamed("generate_express");
    expect(cueProperties()).toEqual({
      emotion_id: { type: "string", description: "facial expression", enum: ["happy"] },
      strength: {
        type: "string",
        description: "how strongly emotion_id shows; send it with emotion_id in the same cue; omit for the full expression",
        enum: ["low", "medium", "high"],
      },
      sentence: { type: "string", description: "the opening words of the sentence this cue is placed before, copied from your reply" },
    });
    expect(tool?.description).not.toContain("voice");
    const answer = (await express([{ emotion_id: "happy", voice: { tags: ["😆"] } }])) as { content: { text: string }[] };
    expect(JSON.parse(answer.content[0].text)).toEqual({
      ok: true,
      cues: [{ ok: true, accepted: { emotion_id: "happy" }, warnings: ["voice is not offered by the live vocabulary (dropped)"] }],
    });
  });

  it("describes the tool with no channel list when the vocabulary is empty", async () => {
    await chatWith({ emotion_ids: [], motion_ids: [], voice_schema: null, voice_spec_id: null });
    expect(cueProperties()).toEqual({
      sentence: { type: "string", description: "the opening words of the sentence this cue is placed before, copied from your reply" },
    });
    expect(toolNamed("generate_express")?.description).toBe(
      "Place expression cues on the words you are about to speak. Call this once per reply, listing every cue in speaking order, " +
        "and name for each one the sentence it belongs before. Spoken words never go in the arguments, and cues never go in the speech.",
    );
  });

  it("keeps a valid voice and its voice_spec_id on the speech and render frames", async () => {
    const client = await chat(async ({ replyOptions, delivery }: DispatchParams) => {
      await express([
        { emotion_id: "happy", sentence: "All green", voice: { tags: ["👂"] } },
        { emotion_id: "sad", sentence: "Two failed", voice: { caption: "softly" } },
      ]);
      replyOptions.onPartialReply({ text: "All green. Two" });
      await delivery.deliver({ text: "All green. Two failed." }, { kind: "final" });
      replyOptions.onAgentRunTerminalOutcome("completed");
    });
    await client.send(turn("1"));
    expect(await client.take(3)).toEqual([
      {
        type: "speech",
        turn_id: "1",
        segments: [
          { cues: [{ emotion_id: "happy", voice: { tags: ["👂"] }, voice_spec_id: "3fa9c1" }], speech: "All green." },
        ],
      },
      {
        ...render("1", []),
        segments: [
          { cues: [{ emotion_id: "sad", voice: { caption: "softly" }, voice_spec_id: "3fa9c1" }], speech: "Two failed." },
        ],
      },
      turnEnd("1"),
    ]);
  });

  it.each(fixtures.voice_examples.map((example, index) => ({ index, ...example })))(
    "keeps every accepted voice and drops every rejected one for schema %#",
    async ({ index, schema, accept, reject }) => {
      const voiceSpecId = `spec-${index}`;
      await chatWith({ emotion_ids: ["happy"], motion_ids: [], voice_schema: schema, voice_spec_id: voiceSpecId });
      const answer = (await express([...accept, ...reject].map((voice) => ({ voice })))) as { content: { text: string }[] };
      const { cues } = JSON.parse(answer.content[0].text) as { cues: unknown[] };
      const kept = accept.map((voice) => ({ ok: true, accepted: { voice, voice_spec_id: voiceSpecId }, warnings: [] }));
      const dropped = reject.map(() => ({ ok: true, accepted: {}, warnings: [expect.any(String)], voice_schema: schema }));
      expect(cues).toEqual([...kept, ...dropped]);
    },
  );
});
