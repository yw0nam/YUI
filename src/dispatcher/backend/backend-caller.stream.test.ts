/**
 * backend-caller.stream.test.ts — streaming path (speech gate, cue/tool_status forwarding, deltas, per-beat cues, usage, TTFT lifecycle).
 *
 * Split from backend-caller.test.ts. Shared stateless fixtures live in ./test-helpers.ts; the
 * chat stream is injected per caller from the shared scripted fixture (BackendCallerDeps.stream).
 * Observed at the module's seams: call()'s TurnOutcome and onErrorDetail, the request the scripted
 * stream receives, a recording turnOutput fake (one ordered list of tagged entries), a renderer
 * fake recording applied directives, the real reasoning store, and plain recorded values for the
 * spoke-text/usage/tool-status sinks.
 */

import { beforeEach, describe, expect, it } from "vitest";
import type {
  ControlEnvelope,
  ExpressArgs,
  ToolStatus,
  Usage,
  UtteranceIdentity,
} from "../../contract";
import {
  createReasoningStore,
  type ReasoningStore,
} from "../../io/bridge/reasoning/reasoning-store";
import type { ChatStreamEvent } from "../../io/chat/stream/chat-client";
import type { Logger } from "../../logger";
import {
  CONFIG,
  completedEvent,
  createTestBackendCaller as createBackendCaller,
  createScriptedStream,
  deltaEvent,
  dragHeldEnv,
  droppedEnv,
  expressEvent,
  headPatEnv,
  makeLogger,
  peekEnv,
  reasoningEvent,
  toolStatusEvent,
  touchEnv,
  turnOf,
  uiQuitCancelledEnv,
  usageEvent,
  userEnv,
  windowSitEnv,
} from "../test-helpers";
import { createTurnFeed } from "../turn/turn-feed";
import type { TurnOutput } from "../turn/turn-output";
import type { BackendCaller } from "./backend-caller";
import type { TurnErrorDetail } from "./turn-outcome";

const script = createScriptedStream();

/** One tagged entry per TurnOutput member call, in call order — plus the usage row's
    diagnostic usage entry, recorded into the same list to pin where usage lands. */
type OutEvent =
  | { kind: "interrupt" }
  | { kind: "thinkingStart"; turnId: number }
  | { kind: "thinkingEnd"; turnId: number }
  | { kind: "delta"; text: string; identity: UtteranceIdentity }
  | { kind: "speak"; text: string; identity: UtteranceIdentity }
  | { kind: "end" }
  | { kind: "abort" }
  | { kind: "cue"; args: ExpressArgs }
  | { kind: "cueWithSpeech"; args: ExpressArgs }
  | { kind: "silentCue"; args: ExpressArgs }
  | { kind: "toolStatus"; turnId: number; state: ToolStatus["state"]; toolId?: string }
  | { kind: "activity"; turnId: number }
  | { kind: "releaseMute" }
  | { kind: "usage" };

/** TurnOutput fake recording ordered output. `hooks.delta` runs after a delta is recorded —
    the trigger a supersede scenario needs to abort the external signal as a delta lands. */
function makeRecordingTurnOutput(hooks: { delta?: () => void } = {}) {
  const output: OutEvent[] = [];
  const waiting: Array<{ kind: "waitingStart" | "waitingEnd"; turnId: number }> = [];
  let fillerActive = false;
  const fake: TurnOutput = {
    interrupt: () => output.push({ kind: "interrupt" }),
    hasFiller: () => fillerActive,
    waitingStart: (turnId) => waiting.push({ kind: "waitingStart", turnId }),
    waitingEnd: (turnId) => waiting.push({ kind: "waitingEnd", turnId }),
    thinkingStart: (turnId) => output.push({ kind: "thinkingStart", turnId }),
    thinkingEnd: (turnId) => output.push({ kind: "thinkingEnd", turnId }),
    delta: (text, identity) => {
      output.push({ kind: "delta", text, identity });
      hooks.delta?.();
    },
    speak: (text, identity) => output.push({ kind: "speak", text, identity }),
    end: () => output.push({ kind: "end" }),
    abort: () => output.push({ kind: "abort" }),
    cue: (args) => output.push({ kind: "cue", args }),
    cueWithSpeech: (args) => output.push({ kind: "cueWithSpeech", args }),
    silentCue: (args) => output.push({ kind: "silentCue", args }),
    toolStatus: (turnId, state, toolId) =>
      output.push({ kind: "toolStatus", turnId, state, toolId }),
    activity: (turnId) => output.push({ kind: "activity", turnId }),
    releaseMute: () => output.push({ kind: "releaseMute" }),
    hasOutstandingSpeech: () => false,
    onQueueDrained: () => {},
  };
  return { fake, output, waiting, setFiller: (active: boolean) => (fillerActive = active) };
}

const kindsOf = (output: OutEvent[]) => output.map((e) => e.kind);

let turnOutput: ReturnType<typeof makeRecordingTurnOutput>;
let directives: ControlEnvelope[];
let spokeText: Array<[number, boolean]>;
let usage: Usage[];
let toolStatuses: ToolStatus[];
let store: ReasoningStore;
let caller: BackendCaller;
let logger: Logger;

type CallerDeps = Parameters<typeof createBackendCaller>[0];

/** Caller wired with the recording fakes; overrides replace single deps. */
function createCaller(overrides: Partial<CallerDeps> = {}): BackendCaller {
  return createBackendCaller({
    config: CONFIG,
    renderer: { applyDirective: (env: ControlEnvelope) => directives.push(env) } as never,
    getApiKey: async () => "k",
    getFetch: async () => undefined,
    stream: script.stream,
    turnOutput: turnOutput.fake,
    turnFeed: createTurnFeed({ onToolStatus: (s) => toolStatuses.push(s), reasoning: store }),
    onUsage: (u) => usage.push(u),
    reportSpokeText: (id, spoke) => spokeText.push([id, spoke]),
    logger,
    ...overrides,
  });
}

beforeEach(() => {
  script.reset();
  turnOutput = makeRecordingTurnOutput();
  directives = [];
  spokeText = [];
  usage = [];
  toolStatuses = [];
  store = createReasoningStore();
  logger = makeLogger();
  caller = createCaller();
});

describe("backend_caller — B4 speech gate (speech_text only)", () => {
  it.each([
    {
      name: "non-empty speech_text speaks and renders its channels (B5)",
      envelope: { speech_text: "응 듣고 있어", emotion: { id: "happy" } } as ControlEnvelope,
      spoken: true,
    },
    {
      name: "empty speech_text renders its channels without speaking (silence = empty text)",
      envelope: { speech_text: "", emotion: { id: "thinking" } } as ControlEnvelope,
      spoken: false,
    },
  ])("$name", async ({ envelope, spoken }) => {
    script.events = [completedEvent(envelope)];
    const res = await caller.call(turnOf(userEnv()));
    expect(res).toBe("ok");
    expect(directives).toEqual([envelope]);
    expect(turnOutput.output).toEqual(
      spoken
        ? [
            { kind: "interrupt" },
            {
              kind: "speak",
              text: "응 듣고 있어",
              identity: { turn_id: "1", event_name: "user.text_submitted" },
            },
          ]
        : [{ kind: "interrupt" }],
    );
  });

  it.each([
    {
      name: "a completed-only reply",
      events: [completedEvent({ speech_text: "응 듣고 있어" })],
      spoke: true,
    },
    {
      name: "a streamed reply",
      events: [deltaEvent("안녕"), completedEvent({ speech_text: "안녕" })],
      spoke: true,
    },
    {
      name: "an empty reply",
      events: [completedEvent({ speech_text: "" })],
      spoke: false,
    },
  ])("reports spoke text $spoke for $name", async ({ events, spoke }) => {
    script.events = events;
    await caller.call(turnOf(userEnv()));
    expect(spokeText.at(-1)).toEqual([1, spoke]);
  });
});

describe("backend_caller — [SILENT] token and whitespace silence", () => {
  it.each([
    {
      name: "a streamed bare [SILENT] reply renders its completed channels",
      envelope: { speech_text: "\n\n[SILENT]", emotion: { id: "thinking" } } as ControlEnvelope,
      build: (env: ControlEnvelope): ChatStreamEvent[] => [
        deltaEvent("\n\n"),
        deltaEvent("[SILENT]"),
        completedEvent(env),
      ],
      expectedDirectives: (env: ControlEnvelope) => [env],
    },
    {
      name: "a completed-only bare [SILENT] reply renders nothing",
      envelope: { speech_text: "[SILENT]" } as ControlEnvelope,
      build: (env: ControlEnvelope): ChatStreamEvent[] => [completedEvent(env)],
      expectedDirectives: () => [],
    },
    {
      name: "a whitespace-only streamed reply renders nothing",
      envelope: { speech_text: "  " } as ControlEnvelope,
      build: (env: ControlEnvelope): ChatStreamEvent[] => [deltaEvent("   "), completedEvent(env)],
      expectedDirectives: () => [],
    },
    {
      name: "an empty completed-only reply renders nothing",
      envelope: { speech_text: "" } as ControlEnvelope,
      build: (env: ControlEnvelope): ChatStreamEvent[] => [completedEvent(env)],
      expectedDirectives: () => [],
    },
  ])("$name — no speech output, spoke false", async ({ envelope, build, expectedDirectives }) => {
    script.events = build(envelope);
    const res = await caller.call(turnOf(userEnv()));
    expect(res).toBe("ok");
    expect(turnOutput.output.filter((e) => "text" in e || e.kind === "end")).toEqual([]);
    expect(spokeText).toEqual([[1, false]]);
    expect(directives).toEqual(expectedDirectives(envelope));
  });

  it("a [SILENT] token that turns into a reply streams the held text as one delta, spoke true", async () => {
    script.events = [
      deltaEvent("[SIL"),
      deltaEvent("ENT] is what I would say"),
      completedEvent({ speech_text: "[SILENT] is what I would say" }),
    ];
    const res = await caller.call(turnOf(userEnv()));
    expect(res).toBe("ok");
    expect(turnOutput.output).toEqual([
      { kind: "interrupt" },
      {
        kind: "delta",
        text: "[SILENT] is what I would say",
        identity: { turn_id: "1", event_name: "user.text_submitted" },
      },
      { kind: "end" },
    ]);
    expect(spokeText.at(-1)).toEqual([1, true]);
  });

  it("a stream truncated mid-token at [SIL flushes it once, ends, spoke true", async () => {
    script.events = [deltaEvent("[SIL"), completedEvent({ speech_text: "[SIL" })];
    const res = await caller.call(turnOf(userEnv()));
    expect(res).toBe("ok");
    expect(turnOutput.output).toEqual([
      { kind: "interrupt" },
      {
        kind: "delta",
        text: "[SIL",
        identity: { turn_id: "1", event_name: "user.text_submitted" },
      },
      { kind: "end" },
    ]);
    expect(spokeText.at(-1)).toEqual([1, true]);
  });

  it("a streamed [SILENT] with an express cue renders at completed — no delta, no end", async () => {
    const env: ControlEnvelope = { speech_text: "[SILENT]", emotion: { id: "thinking" } };
    script.events = [
      expressEvent({ emotion_id: "thinking" }),
      deltaEvent("[SILENT]"),
      completedEvent(env),
    ];
    const res = await caller.call(turnOf(userEnv()));
    expect(res).toBe("ok");
    expect(directives).toEqual([env]);
    expect(turnOutput.output).toEqual([
      { kind: "interrupt" },
      { kind: "cue", args: { emotion_id: "thinking" } },
      { kind: "activity", turnId: 1 },
    ]);
    expect(spokeText).toEqual([[1, false]]);
  });
});

describe("backend_caller — B5 cue forwarding + tool_status callbacks", () => {
  it.each([
    {
      name: "each streamed express cue passes with its full args",
      events: [
        deltaEvent("hi "),
        expressEvent({ emotion_id: "happy", motion_id: "wave", voice: { tags: ["😆"] } }),
        completedEvent({ speech_text: "hi", voice: { tags: ["😆"] } }),
      ],
      cues: [{ emotion_id: "happy", motion_id: "wave", voice: { tags: ["😆"] } }],
      activity: [7],
    },
    {
      name: "a streamed voice passes untouched",
      events: [
        deltaEvent("hi "),
        expressEvent({ voice: { tags: ["👂"] } }),
        completedEvent({ speech_text: "hi", voice: { tags: ["👂"] } }),
      ],
      cues: [{ voice: { tags: ["👂"] } }],
      activity: [7],
    },
    {
      name: "a stream with no express event cues and reports no activity",
      events: [
        deltaEvent("안녕"),
        completedEvent({ speech_text: "안녕", emotion: { id: "happy" } }),
      ],
      cues: [],
      activity: [],
    },
  ])("$name", async ({ events, cues, activity }) => {
    script.events = events;
    await caller.call(turnOf(userEnv(), 7));
    expect(turnOutput.output.filter((e) => e.kind === "cue").map((e) => e.args)).toEqual(cues);
    expect(turnOutput.output.filter((e) => e.kind === "activity").map((e) => e.turnId)).toEqual(
      activity,
    );
  });

  const running = { state: "running" as const, tool_id: "web_search" };
  const done = { state: "done" as const, tool_id: "web_search" };

  it.each([
    {
      name: "each streamed tool_status reaches both sinks in order and a done tool stays done",
      events: [
        toolStatusEvent(running),
        toolStatusEvent(done),
        completedEvent({ speech_text: "" }),
      ],
      turnId: 7,
      thrown: null as Error | null,
      outcome: "ok",
      sink: [running, done],
      port: [
        { kind: "toolStatus", turnId: 7, state: "running", toolId: "web_search" },
        { kind: "toolStatus", turnId: 7, state: "done", toolId: "web_search" },
      ],
    },
    {
      name: "a running tool left open by a dropped turn goes idle",
      events: [toolStatusEvent(running)],
      turnId: 1,
      thrown: new Error("drop"),
      outcome: "network_drop",
      sink: [running, { state: "idle" }],
      port: [{ kind: "toolStatus", turnId: 1, state: "running", toolId: "web_search" }],
    },
  ])("$name", async ({ events, turnId, thrown, outcome, sink, port }) => {
    script.events = events;
    script.error = thrown;
    const res = await caller.call(turnOf(userEnv(), turnId));
    expect(res).toBe(outcome);
    expect(toolStatuses).toEqual(sink);
    expect(turnOutput.output.filter((e) => e.kind === "toolStatus")).toEqual(port);
  });
});

describe("backend_caller — streaming speech deltas (incremental TTS)", () => {
  it("each speech_delta streams in order and the utterance ends once — the whole-text speak dep stays unused", async () => {
    script.events = [
      deltaEvent("Hel"),
      deltaEvent("lo "),
      deltaEvent("world"),
      completedEvent({ speech_text: "Hello world" }),
    ];
    const res = await caller.call(turnOf(userEnv()));
    expect(res).toBe("ok");
    const identity = { turn_id: "1", event_name: "user.text_submitted" };
    expect(turnOutput.output).toEqual([
      { kind: "interrupt" },
      { kind: "delta", text: "Hel", identity },
      { kind: "delta", text: "lo ", identity },
      { kind: "delta", text: "world", identity },
      { kind: "end" },
    ]);
  });

  it("interrupt fires once at the START of call(), before the first delta", async () => {
    script.events = [deltaEvent("a"), deltaEvent("b"), completedEvent({ speech_text: "ab" })];
    await caller.call(turnOf(userEnv()));
    expect(kindsOf(turnOutput.output)).toEqual(["interrupt", "delta", "delta", "end"]);
  });

  it("an express cue lands mid-stream, strictly before the end signal", async () => {
    script.events = [
      deltaEvent("hi "),
      expressEvent({ voice: { tags: ["👂"] } }),
      deltaEvent("there"),
      completedEvent({ speech_text: "hi there", voice: { tags: ["👂"] } }),
    ];
    await caller.call(turnOf(userEnv()));
    expect(kindsOf(turnOutput.output)).toEqual([
      "interrupt",
      "delta",
      "cue",
      "activity",
      "delta",
      "end",
    ]);
    expect(turnOutput.output.filter((e) => e.kind === "cue").map((e) => e.args)).toEqual([
      { voice: { tags: ["👂"] } },
    ]);
  });

  it.each([
    {
      name: "an error event mid-stream",
      events: [deltaEvent("partial"), { type: "error", message: "boom" } as ChatStreamEvent],
      thrown: null as Error | null,
    },
    {
      name: "a thrown stream mid-flight",
      events: [deltaEvent("partial")],
      thrown: new Error("network reset"),
    },
  ])("$name after ≥1 delta aborts the utterance instead of ending it", async ({
    events,
    thrown,
  }) => {
    script.events = events;
    script.error = thrown;
    const res = await caller.call(turnOf(userEnv()));
    expect(res).toBe("network_drop");
    expect(kindsOf(turnOutput.output)).toEqual(["interrupt", "delta", "abort"]);
  });

  it("a user supersede mid-stream does NOT tear the utterance down (next turn cleans up)", async () => {
    const ac = new AbortController();
    turnOutput = makeRecordingTurnOutput({ delta: () => ac.abort() });
    caller = createCaller();
    script.events = [deltaEvent("partial"), { type: "error", message: "boom" }];
    const res = await caller.call(turnOf(userEnv()), ac.signal);
    expect(res).toBe("superseded_by_user");
    expect(kindsOf(turnOutput.output)).toEqual(["interrupt", "delta"]);
  });

  it("a buffered speech delta yielded after the signal aborts is dropped", async () => {
    const ac = new AbortController();
    let first = true;
    turnOutput = makeRecordingTurnOutput({
      delta: () => {
        if (first) {
          first = false;
          ac.abort();
        }
      },
    });
    caller = createCaller();
    script.events = [deltaEvent("first"), deltaEvent("buffered")];
    const res = await caller.call(turnOf(userEnv()), ac.signal);
    expect(res).toBe("superseded_by_user");
    expect(turnOutput.output).toEqual([
      { kind: "interrupt" },
      {
        kind: "delta",
        text: "first",
        identity: { turn_id: "1", event_name: "user.text_submitted" },
      },
    ]);
  });

  it.each([
    {
      name: "an error event with no prior delta",
      events: [{ type: "error", message: "boom" } as ChatStreamEvent],
      thrown: null as Error | null,
    },
    {
      name: "a thrown stream with no prior delta",
      events: [],
      thrown: new Error("network reset"),
    },
  ])("$name stays silent — no abort, no end", async ({ events, thrown }) => {
    script.events = events;
    script.error = thrown;
    const res = await caller.call(turnOf(userEnv()));
    expect(res).toBe("network_drop");
    expect(turnOutput.output).toEqual([{ kind: "interrupt" }]);
  });
});

// ── server error detail (onErrorDetail) ──────────────────────────────────────

describe("backend_caller — server error detail (onErrorDetail)", () => {
  it.each([
    {
      name: "a stream error with status 400",
      events: [{ type: "error", message: "model does not support tools", status: 400 }],
      detail: [{ status: 400, message: "model does not support tools" }],
    },
    {
      name: "a stream error with no status",
      events: [{ type: "error", message: "boom" }],
      detail: [],
    },
  ])("$name resolves network_drop and reports to onErrorDetail", async ({ events, detail }) => {
    const errorDetails: TurnErrorDetail[] = [];
    script.events = events as ChatStreamEvent[];
    const res = await caller.call(turnOf(userEnv()), undefined, (d) => errorDetails.push(d));
    expect(res).toBe("network_drop");
    expect(errorDetails).toEqual(detail);
  });
});

// ── per-beat cue ownership: streaming pipeline applies cues audio-timed ─────────

describe("backend_caller — per-beat cue application (pipeline ownership)", () => {
  it("a streaming turn (≥1 express + ≥1 delta) cues per beat — the completed envelope is not applied", async () => {
    script.events = [
      expressEvent({ emotion_id: "happy", motion_id: "wave" }),
      deltaEvent("Hi "),
      expressEvent({ emotion_id: "curious" }),
      deltaEvent("there"),
      completedEvent({ speech_text: "Hi there", emotion: { id: "curious" } }),
    ];
    const res = await caller.call(turnOf(userEnv()));
    expect(res).toBe("ok");
    expect(directives).toEqual([]);
    expect(turnOutput.output.filter((e) => e.kind === "cue").map((e) => e.args)).toEqual([
      { emotion_id: "happy", motion_id: "wave" },
      { emotion_id: "curious" },
    ]);
  });

  it("a silent turn with an express cue but no delta applies the completed envelope once", async () => {
    const env: ControlEnvelope = { speech_text: "", emotion: { id: "thinking" } };
    script.events = [expressEvent({ emotion_id: "thinking" }), completedEvent(env)];
    const res = await caller.call(turnOf(userEnv()));
    expect(res).toBe("ok");
    expect(turnOutput.output.filter((e) => e.kind === "cue").map((e) => e.args)).toEqual([
      { emotion_id: "thinking" },
    ]);
    expect(directives).toEqual([env]);
  });

  it.each([
    {
      name: "an envelope with neither channel renders nothing (the body keeps its motion)",
      envelope: { speech_text: "[SILENT]" } as ControlEnvelope,
      build: (env: ControlEnvelope): ChatStreamEvent[] => [
        deltaEvent("[SILENT]"),
        completedEvent(env),
      ],
      applied: false,
      output: [{ kind: "interrupt" }],
    },
    {
      name: "an envelope with an explicit motion: null still renders at completed",
      envelope: { speech_text: "", motion: null } as ControlEnvelope,
      build: (env: ControlEnvelope): ChatStreamEvent[] => [completedEvent(env)],
      applied: true,
      output: [{ kind: "interrupt" }],
    },
    {
      name: "a completed-only envelope with emotion and motion renders once at completed",
      envelope: {
        speech_text: "안녕",
        emotion: { id: "happy" },
        motion: { id: "wave" },
      } as ControlEnvelope,
      build: (env: ControlEnvelope): ChatStreamEvent[] => [completedEvent(env)],
      applied: true,
      output: [
        { kind: "interrupt" },
        {
          kind: "speak",
          text: "안녕",
          identity: { turn_id: "1", event_name: "user.text_submitted" },
        },
      ],
    },
  ])("$name", async ({ envelope, build, applied, output }) => {
    script.events = build(envelope);
    const res = await caller.call(turnOf(userEnv()));
    expect(res).toBe("ok");
    expect(directives).toEqual(applied ? [envelope] : []);
    expect(turnOutput.output).toEqual(output);
  });

  it.each([
    {
      name: "a voice envelope cues before it speaks, without emotion_id/motion_id",
      envelope: {
        speech_text: "안녕",
        emotion: { id: "happy" },
        voice: { tags: ["👂"] },
      } as ControlEnvelope,
      output: [
        { kind: "interrupt" },
        { kind: "cue", args: { voice: { tags: ["👂"] } } },
        {
          kind: "speak",
          text: "안녕",
          identity: { turn_id: "1", event_name: "user.text_submitted" },
        },
      ],
    },
    {
      name: "a voice-only envelope still cues",
      envelope: {
        speech_text: "안녕",
        voice: { caption: "落ち着いた低めの声で。" },
      } as ControlEnvelope,
      output: [
        { kind: "interrupt" },
        { kind: "cue", args: { voice: { caption: "落ち着いた低めの声で。" } } },
        {
          kind: "speak",
          text: "안녕",
          identity: { turn_id: "1", event_name: "user.text_submitted" },
        },
      ],
    },
    {
      name: "a true silent turn still cues but never speaks",
      envelope: { speech_text: "", voice: { tags: ["👂"] } } as ControlEnvelope,
      output: [{ kind: "interrupt" }, { kind: "cue", args: { voice: { tags: ["👂"] } } }],
    },
  ])("$name", async ({ envelope, output }) => {
    script.events = [completedEvent(envelope)];
    const res = await caller.call(turnOf(userEnv()));
    expect(res).toBe("ok");
    expect(turnOutput.output).toEqual(output);
  });
});

// ── structured logging ──────────────────────────────────────────────────────

describe("backend_caller — usage sink (token accounting channel)", () => {
  it.each([
    {
      name: "a usage stream event",
      events: [usageEvent(120, 30, 150), completedEvent({ speech_text: "" })],
      recorded: [{ input_tokens: 120, output_tokens: 30, total_tokens: 150 }],
    },
    {
      name: "a stream with no usage event",
      events: [completedEvent({ speech_text: "" })],
      recorded: [],
    },
  ])("$name reports its usage blocks", async ({ events, recorded }) => {
    script.events = events;
    const res = await caller.call(turnOf(userEnv()));
    expect(res).toBe("ok");
    expect(usage).toEqual(recorded);
  });

  it("a usage event with no onUsage dep does not throw", async () => {
    caller = createCaller({ onUsage: undefined });
    script.events = [usageEvent(1, 2, 3), completedEvent({ speech_text: "hi" })];
    const res = await caller.call(turnOf(userEnv()));
    expect(res).toBe("ok");
  });
});

// ── reasoning feed (streaming path) ─────────────────────────────────────────────

describe("backend_caller — reasoning store feed", () => {
  it("leaves the real store holding the joined text, finished", async () => {
    script.events = [
      reasoningEvent("weighing"),
      reasoningEvent(" the odds"),
      completedEvent({ speech_text: "so" }),
    ];
    const res = await caller.call(turnOf(userEnv()));
    expect(res).toBe("ok");
    expect(store.get()).toEqual({ text: "weighing the odds", live: false });
  });

  it.each([
    {
      name: "a stream error event",
      events: [reasoningEvent("weighing"), { type: "error", message: "boom" } as ChatStreamEvent],
      abortOnLive: false,
      outcome: "network_drop",
    },
    {
      name: "an external abort mid-stream",
      events: [reasoningEvent("weighing"), reasoningEvent(" more")],
      abortOnLive: true,
      outcome: "superseded_by_user",
    },
  ])("$name interrupts the live cycle instead of finishing it", async ({
    events,
    abortOnLive,
    outcome,
  }) => {
    const ac = new AbortController();
    // The live cycle itself aborts the external signal, as a superseded turn's store would.
    const unsubscribe = abortOnLive
      ? store.subscribe((s) => (s.live ? ac.abort() : undefined))
      : undefined;
    script.events = events;
    const res = await caller.call(turnOf(userEnv()), abortOnLive ? ac.signal : undefined);
    unsubscribe?.();
    expect(res).toBe(outcome);
    expect(store.get()).toEqual({ text: "", live: false });
  });

  it("a reply that streamed no reasoning clears the store's finished text", async () => {
    script.events = [
      reasoningEvent("weighing"),
      reasoningEvent(" the odds"),
      completedEvent({ speech_text: "so" }),
    ];
    await caller.call(turnOf(userEnv(), 1));
    expect(store.get()).toEqual({ text: "weighing the odds", live: false });

    script.events = [completedEvent({ speech_text: "hi" })];
    await caller.call(turnOf(userEnv(), 2));
    expect(store.get()).toEqual({ text: "", live: false });
  });
});

// ── TTFT thinking lifecycle (filler) ──────────────────────────────────────────
// First line is immediate (no threshold): startThinking() runs synchronously at
// call entry when filler is active. Thinking ends when the first response output
// lands — speech_delta, express cue or WebSocket render — and persists through
// usage and tool_status before it. Silent/error/abort turns still end via finally.

describe("backend_caller — TTFT thinking lifecycle", () => {
  function makeCaller(fillerActive = true): BackendCaller {
    turnOutput.setFiller(fillerActive);
    return createCaller();
  }

  it.each([
    { name: "an inactive filler", filler: false, env: userEnv },
    { name: "an instant reply (proactive.touch_chest)", filler: true, env: touchEnv },
    { name: "an instant reply (proactive.drag_held)", filler: true, env: dragHeldEnv },
    { name: "an instant reply (proactive.window_sit)", filler: true, env: windowSitEnv },
    { name: "an instant reply (proactive.peek)", filler: true, env: peekEnv },
    { name: "an instant reply (proactive.head_pat)", filler: true, env: headPatEnv },
    { name: "an instant reply (proactive.dropped)", filler: true, env: droppedEnv },
    {
      name: "an instant reply (proactive.ui_quit_cancelled)",
      filler: true,
      env: uiQuitCancelledEnv,
    },
  ])("$name never starts thinking", async ({ filler, env }) => {
    caller = makeCaller(filler);
    script.events = [deltaEvent("꺅"), completedEvent({ speech_text: "꺅" })];
    const res = await caller.call(turnOf(env()));
    expect(res).toBe("ok");
    expect(kindsOf(turnOutput.output)).toEqual(["interrupt", "delta", "end"]);
  });

  it.each([
    {
      name: "signals_urgent",
      env: {
        seq_id: 9,
        source: "urgent_signal_source" as const,
        event_name: "signals.urgent",
        ts: 1_717_000_000_000,
      },
    },
    {
      name: "signals_timer_batch",
      env: {
        seq_id: 9,
        source: "timer_scheduler" as const,
        event_name: "signals.batch",
        ts: 1_717_000_000_000,
      },
    },
    {
      name: "signals_thread_reaction",
      env: {
        seq_id: 9,
        source: "os_event_watcher" as const,
        event_name: "signals.batch",
        ts: 1_717_000_000_000,
      },
    },
  ])("a $name turn holds the reply wait and never starts thinking", async ({ env }) => {
    caller = makeCaller(true);
    script.events = [deltaEvent("hi"), completedEvent({ speech_text: "hi" })];
    const res = await caller.call(turnOf(env, 9));
    expect(res).toBe("ok");
    expect(turnOutput.waiting).toEqual([
      { kind: "waitingStart", turnId: 9 },
      { kind: "waitingEnd", turnId: 9 },
    ]);
    expect(kindsOf(turnOutput.output)).toEqual(["interrupt", "delta", "end"]);
  });

  it.each([
    { name: "an inactive filler", filler: false, env: userEnv },
    {
      name: "an instant reply (proactive.ui_quit_cancelled)",
      filler: true,
      env: uiQuitCancelledEnv,
    },
  ])("$name still holds the reply wait while no thinking bridge runs", async ({ filler, env }) => {
    caller = makeCaller(filler);
    script.events = [deltaEvent("꺅"), completedEvent({ speech_text: "꺅" })];
    const res = await caller.call(turnOf(env(), 9));
    expect(res).toBe("ok");
    expect(turnOutput.waiting).toEqual([
      { kind: "waitingStart", turnId: 9 },
      { kind: "waitingEnd", turnId: 9 },
    ]);
    expect(kindsOf(turnOutput.output)).toEqual(["interrupt", "delta", "end"]);
  });

  it("thinkingStart and thinkingEnd both carry the id of the turn passed to call()", async () => {
    caller = makeCaller(true);
    script.events = [deltaEvent("hi"), completedEvent({ speech_text: "hi" })];
    await caller.call(turnOf(userEnv(), 42));
    expect(
      turnOutput.output.filter((e) => e.kind === "thinkingStart" || e.kind === "thinkingEnd"),
    ).toEqual([
      { kind: "thinkingStart", turnId: 42 },
      { kind: "thinkingEnd", turnId: 42 },
    ]);
    expect(turnOutput.waiting).toEqual([
      { kind: "waitingStart", turnId: 42 },
      { kind: "waitingEnd", turnId: 42 },
    ]);
  });

  it("with an active filler, thinkingStart fires synchronously at call entry, before any stream event", async () => {
    caller = makeCaller(true);
    script.events = [deltaEvent("hi"), completedEvent({ speech_text: "hi" })];
    const pending = caller.call(turnOf(userEnv()));
    expect(kindsOf(turnOutput.output)).toEqual(["interrupt", "thinkingStart"]);
    await pending;
    expect(kindsOf(turnOutput.output)).toEqual([
      "interrupt",
      "thinkingStart",
      "thinkingEnd",
      "delta",
      "end",
    ]);
  });

  it("a caller with no turnOutput port completes without thinking", async () => {
    caller = createCaller({ turnOutput: undefined });
    script.events = [completedEvent({ speech_text: "hi" })];
    const res = await caller.call(turnOf(userEnv()));
    expect(res).toBe("ok");
  });

  it("thinking ends on the first speech_delta — exactly once, before the delta lands", async () => {
    caller = makeCaller(true);
    script.events = [deltaEvent("a"), deltaEvent("b"), completedEvent({ speech_text: "ab" })];
    await caller.call(turnOf(userEnv()));
    expect(kindsOf(turnOutput.output)).toEqual([
      "interrupt",
      "thinkingStart",
      "thinkingEnd",
      "delta",
      "delta",
      "end",
    ]);
  });

  it.each([
    {
      name: "a usage event",
      events: [usageEvent(1, 2, 3), deltaEvent("hi"), completedEvent({ speech_text: "hi" })],
      recordUsage: true,
      kinds: ["thinkingStart", "usage", "thinkingEnd", "delta", "end"],
    },
    {
      name: "an express cue",
      events: [
        expressEvent({ emotion_id: "happy" }),
        deltaEvent("hi"),
        completedEvent({ speech_text: "hi" }),
      ],
      recordUsage: false,
      kinds: ["thinkingStart", "thinkingEnd", "cue", "activity", "delta", "end"],
    },
  ])("$name before any speech_delta is forwarded in order", async ({
    events,
    recordUsage,
    kinds,
  }) => {
    turnOutput.setFiller(true);
    caller = createCaller(
      recordUsage ? { onUsage: () => turnOutput.output.push({ kind: "usage" }) } : {},
    );
    script.events = events;
    await caller.call(turnOf(userEnv()));
    expect(kindsOf(turnOutput.output)).toEqual(["interrupt", ...kinds]);
  });

  it("an express cue ends thinking and the reply wait before the cue lands, even with no speech", async () => {
    const steps: string[] = [];
    const base = turnOutput.fake;
    const timed: TurnOutput = {
      ...base,
      waitingStart: (turnId) => {
        steps.push("waitingStart");
        base.waitingStart(turnId);
      },
      waitingEnd: (turnId) => {
        steps.push("waitingEnd");
        base.waitingEnd(turnId);
      },
      thinkingStart: (turnId) => {
        steps.push("thinkingStart");
        base.thinkingStart(turnId);
      },
      thinkingEnd: (turnId) => {
        steps.push("thinkingEnd");
        base.thinkingEnd(turnId);
      },
      cue: (args) => {
        steps.push("cue");
        base.cue(args);
      },
      activity: (turnId) => {
        steps.push("activity");
        base.activity(turnId);
      },
    };
    turnOutput.setFiller(true);
    caller = createCaller({ turnOutput: timed });
    script.events = [expressEvent({ emotion_id: "happy" }), completedEvent({ speech_text: "" })];

    expect(await caller.call(turnOf(userEnv(), 7))).toBe("ok");
    expect(steps).toEqual([
      "waitingStart",
      "thinkingStart",
      "thinkingEnd",
      "waitingEnd",
      "cue",
      "activity",
    ]);
  });

  it.each([
    {
      name: "a silent completed turn",
      events: [completedEvent({ speech_text: "" })],
      thrown: null as Error | null,
      failingApiKey: false,
      abortAtDelta: false,
      outcome: "ok",
    },
    {
      name: "a setup-stage reject",
      events: [],
      thrown: null as Error | null,
      failingApiKey: true,
      abortAtDelta: false,
      outcome: "network_drop",
    },
    {
      name: "a parse_error (no completed event)",
      events: [],
      thrown: null as Error | null,
      failingApiKey: false,
      abortAtDelta: false,
      outcome: "parse_error",
    },
    {
      name: "a stream throw before any speech",
      events: [],
      thrown: new Error("connection reset"),
      failingApiKey: false,
      abortAtDelta: false,
      outcome: "network_drop",
    },
    {
      name: "an external-signal abort mid-stream",
      events: [deltaEvent("partial"), { type: "error", message: "boom" } as ChatStreamEvent],
      thrown: null as Error | null,
      failingApiKey: false,
      abortAtDelta: true,
      outcome: "superseded_by_user",
    },
  ])("$name ends thinking exactly once via finally", async ({
    events,
    thrown,
    failingApiKey,
    abortAtDelta,
    outcome,
  }) => {
    let signal: AbortSignal | undefined;
    if (failingApiKey) {
      turnOutput.setFiller(true);
      caller = createCaller({
        getApiKey: async () => {
          throw new Error("secret resolve failed");
        },
      });
    } else if (abortAtDelta) {
      const controller = new AbortController();
      signal = controller.signal;
      turnOutput = makeRecordingTurnOutput({ delta: () => controller.abort() });
      caller = makeCaller(true);
    } else {
      caller = makeCaller(true);
    }
    script.events = events;
    script.error = thrown;
    const res = await caller.call(turnOf(userEnv()), signal);
    expect(res).toBe(outcome);
    expect(
      turnOutput.output.filter((e) => e.kind === "thinkingStart" || e.kind === "thinkingEnd"),
    ).toEqual([
      { kind: "thinkingStart", turnId: 1 },
      { kind: "thinkingEnd", turnId: 1 },
    ]);
  });
});
