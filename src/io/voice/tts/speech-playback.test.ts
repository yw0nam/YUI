/**
 * speech-playback.test.ts — TTS playback ↔ renderer mouth ↔ speech bubble glue.
 *
 * Runs the real tts-pipeline over a fake synth (the network boundary) and a fake
 * AudioSink (the speakers). The renderer and the bubble are fakes that record their
 * state; the utterance, audio-owed and playback-end callbacks record what they report.
 */

import { describe, expect, it, vi } from "vitest";
import type { ExpressArgs, SentencePlayback, UtteranceIdentity } from "../../../contract";
import type { Logger } from "../../../logger";
import type { FaceLease, MotionClaim } from "../../../renderer";
import type { TtsSynthCallOptions } from "../tts-providers/tts-provider-adapter";
import type { AudioSink } from "./audio-player";
import {
  createSpeechPlayback,
  type SpeechPlayback,
  type SpeechPlaybackOptions,
} from "./speech-playback";
import { TTS_SKIP } from "./tts-pipeline";
import type { TtsSynth, TtsSynthOptions } from "./tts-synth";

const ID: UtteranceIdentity = { turn_id: "7", event_name: "user.text_submitted" };
const CALM: ExpressArgs = { emotion_id: "relaxed", motion_id: "calm" };
const QUIET: Logger = { debug() {}, info() {}, warn() {}, error() {} };

/** One macrotask turn: every queued synth and playback microtask has run. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Synth at the network boundary: records each request and answers when the test says. */
function fakeSynth() {
  const requests: Array<{
    text: string;
    opts?: TtsSynthOptions;
    settled: boolean;
    answer: (skip: boolean) => void;
    fail: () => void;
  }> = [];
  const synth: TtsSynth = (text, _signal, opts) =>
    new Promise<ArrayBuffer>((resolve, reject) => {
      const request = {
        text,
        opts,
        settled: false,
        answer: (skip: boolean) => {
          request.settled = true;
          if (skip) reject(TTS_SKIP);
          else resolve(new ArrayBuffer(1));
        },
        fail: () => {
          request.settled = true;
          reject(new Error("synth failed"));
        },
      };
      requests.push(request);
    });
  return { synth, requests, texts: () => requests.map((request) => request.text) };
}

/** Speakers: a clip plays until the test finishes it; stop() cuts it. */
function fakeSink(
  options: {
    durationMs?: number;
    starts?: boolean;
    rejectsAfterStart?: boolean;
    stopDelays?: boolean;
  } = {},
) {
  const {
    durationMs = 1000,
    starts = true,
    rejectsAfterStart = false,
    stopDelays = false,
  } = options;
  let clip: { onAmplitude?: (mouthOpen: number) => void; done: () => void } | null = null;
  const state = { stops: 0, plays: 0 };
  function finish(): void {
    const current = clip;
    clip = null;
    current?.done();
  }
  const sink: AudioSink = {
    play: (_wav, onAmplitude, onStart) => {
      state.plays++;
      // A sink without an AudioContext returns at once and never starts the clip.
      if (!starts) return Promise.resolve();
      onStart?.(durationMs);
      if (rejectsAfterStart) return Promise.reject(new Error("playback failed"));
      return new Promise<void>((done) => {
        clip = { onAmplitude, done };
      });
    },
    stop: () => {
      state.stops++;
      if (!stopDelays) finish();
    },
  };
  return {
    sink,
    state,
    playing: () => clip !== null,
    amplitude: (mouthOpen: number) => clip?.onAmplitude?.(mouthOpen),
    finish,
  };
}

function fakeRenderer() {
  const state = {
    mouthOpen: 0,
    motion: null as string | null,
    events: [] as string[],
    released: [] as string[],
    held: [] as string[],
    faces: [] as Array<{ id: string; strength?: string }>,
    marks: [] as string[],
  };
  const heldFaces = new Set<symbol>();
  const faceOf = (id: string): FaceLease => {
    const token = Symbol(id);
    heldFaces.add(token);
    return {
      release: () => {
        heldFaces.delete(token);
        state.released.push(id);
        state.events.push(`release:${id}`);
      },
      releaseAfterHold: () => {
        state.held.push(id);
        state.events.push(`hold:${id}`);
      },
    };
  };
  const show = (signal: { id: string; strength?: string }): FaceLease => {
    state.faces.push(signal);
    state.events.push(`show:${signal.id}`);
    return faceOf(signal.id);
  };
  const showIfResting = (signal: { id: string; strength?: string }): FaceLease | null => {
    if (heldFaces.size > 0) {
      state.events.push(`refuse:${signal.id}`);
      return null;
    }
    return show(signal);
  };
  const move = (id: string | null): void => {
    state.motion = id ?? "idle";
    state.events.push(`motion:${id ?? "idle"}`);
  };
  // The claim of the clip the latest playMotion started; its release returns her to idle.
  let current: MotionClaim | null = null;
  const refused = new Set<string>();
  return {
    state,
    showFace: show,
    /** Something other than speech takes the body: its clip plays and speech's claim goes stale. */
    takeBody: (id: string): void => {
      current = null;
      move(id);
    },
    /** The renderer refuses this motion id: nothing starts and the current clip stays. */
    refuseMotion: (id: string): void => {
      refused.add(id);
    },
    renderer: {
      setMouthOpen: (mouthOpen: number) => {
        state.mouthOpen = mouthOpen;
      },
      stopMouth: () => {
        state.mouthOpen = 0;
      },
      showFace: (signal: { id: string; strength?: string }) => show(signal),
      showFaceIfResting: (signal: { id: string; strength?: string }) => showIfResting(signal),
      showReactionMark: (mark: string) => {
        state.marks.push(mark);
      },
      playMotion: (motion: { id: string } | null): MotionClaim | null => {
        if (motion && refused.has(motion.id)) return null;
        move(motion?.id ?? null);
        if (!motion) {
          current = null;
          return null;
        }
        const own: MotionClaim = {
          id: motion.id,
          isActive: () => current === own,
          release: () => {
            if (current !== own) return false;
            current = null;
            move(null);
            return true;
          },
        };
        current = own;
        return own;
      },
    },
  };
}

/**
 * Speech bubble: `began` is the identity beginSpeech received, `identity` the latest one a
 * push or end carried. `pushes` is every push with the sentence number it carried. `playbacks` is
 * every playback event, in order. `ended` is the stream's end; a deferred end stays open until
 * `finished`. `records.calls` is every surface call in order, so a test can read what she showed and when.
 */
function fakeBubble() {
  const outcomes: Array<{ played: boolean; failed: boolean } | undefined> = [];
  const records = { calls: [] as string[], restores: 0 };
  const pushes: Array<[string, UtteranceIdentity | undefined, number | undefined]> = [];
  const playbacks: SentencePlayback[] = [];
  const state = {
    open: false,
    text: "",
    ended: false,
    finished: false,
    aside: false,
    began: undefined as UtteranceIdentity | undefined,
    identity: undefined as UtteranceIdentity | undefined,
  };
  return {
    state,
    outcomes,
    records,
    pushes,
    playbacks,
    surfaces: {
      beginSpeech: (
        identity?: UtteranceIdentity,
        opts?: { aside?: boolean; parks?: "new" | "keep"; written?: boolean },
      ) => {
        records.calls.push(
          `begin${opts?.aside ? ":aside" : ""}${opts?.parks ? `:${opts.parks}` : ""}${opts?.written ? ":written" : ""}`,
        );
        Object.assign(state, {
          open: true,
          text: "",
          ended: false,
          finished: false,
          aside: opts?.aside ?? false,
          began: identity,
          identity,
        });
      },
      pushSpeech: (text: string, identity?: UtteranceIdentity, sentence?: number) => {
        records.calls.push(`push:${text}`);
        pushes.push([text, identity, sentence]);
        state.text += text;
        state.identity = identity;
      },
      speechPlayback: (event: SentencePlayback) => {
        records.calls.push(`playback:${event.type}`);
        playbacks.push(event);
      },
      endSpeech: (opts?: { defer?: boolean }, identity?: UtteranceIdentity) => {
        records.calls.push("end");
        state.ended = true;
        if (!opts?.defer) state.open = false;
        state.identity = identity;
      },
      finishSpeech: (outcome?: { played: boolean; failed: boolean }) => {
        records.calls.push(`finish:${outcome?.played ? "played" : "silent"}`);
        state.finished = true;
        outcomes.push(outcome);
        state.open = false;
      },
      restoreSpeech: () => {
        records.calls.push("restore");
        records.restores++;
      },
    },
  };
}

function setup(
  opts: {
    maxInflight?: number;
    durationMs?: number;
    starts?: boolean;
    rejectsAfterStart?: boolean;
    stopDelays?: boolean;
    isWritten?: SpeechPlaybackOptions["isWritten"];
    onSpeaking?: (speaking: boolean) => void;
    canGesture?: () => boolean;
    asideEmotion?: SpeechPlaybackOptions["asideEmotion"];
  } = {},
) {
  const synth = fakeSynth();
  const sink = fakeSink({
    durationMs: opts.durationMs,
    starts: opts.starts,
    rejectsAfterStart: opts.rejectsAfterStart,
    stopDelays: opts.stopDelays,
  });
  const renderer = fakeRenderer();
  const bubble = fakeBubble();
  const utterances: unknown[][] = [];
  const owed: boolean[] = [];
  const playbackEnds: Array<{ mouthOpen: number; finished: boolean; released: string[] }> = [];
  const sentenceStart = vi.fn();
  const sp = createSpeechPlayback({
    renderer: renderer.renderer,
    surfaces: bubble.surfaces,
    pipeline: {
      synth: synth.synth,
      sink: sink.sink,
      logger: QUIET,
      ...(opts.maxInflight ? { maxInflight: opts.maxInflight } : {}),
    },
    isWritten: opts.isWritten,
    onSpeaking: opts.onSpeaking,
    canGesture: opts.canGesture,
    asideEmotion: opts.asideEmotion,
    onSentenceStart: sentenceStart,
    onPlaybackEnd: () =>
      playbackEnds.push({
        mouthOpen: renderer.state.mouthOpen,
        finished: bubble.state.finished,
        released: [...renderer.state.released],
      }),
    onUtteranceStart: (identity) => utterances.push(["start", identity]),
    onUtteranceEnd: (ended, split, identity) => utterances.push([ended, split, identity]),
    reportAudioOwed: (value) => owed.push(value),
  });

  /** Answers the oldest open synth request and lets its clip start. */
  async function startClip(skip = false, fail = false): Promise<void> {
    await settle();
    const open = synth.requests.find((request) => !request.settled);
    if (fail) open?.fail();
    else open?.answer(skip);
    await settle();
  }
  /** Answers the open synth request for `text` and lets its clip start. */
  async function startLine(text: string, skip = false): Promise<void> {
    await settle();
    synth.requests.find((request) => !request.settled && request.text === text)?.answer(skip);
    await settle();
  }
  async function finishClip(): Promise<void> {
    sink.finish();
    await settle();
  }
  async function playClip(): Promise<void> {
    await startClip();
    await finishClip();
  }
  /** Answers every synth request and plays every clip until nothing is left. */
  async function playOut(): Promise<void> {
    await settle();
    for (;;) {
      if (sink.playing()) sink.finish();
      else {
        const open = synth.requests.find((request) => !request.settled);
        if (!open) return;
        open.answer(false);
      }
      await settle();
    }
  }

  return {
    sp,
    synth,
    sink,
    takeBody: renderer.takeBody,
    refuseMotion: renderer.refuseMotion,
    showFace: renderer.showFace,
    renderer: renderer.state,
    bubble: bubble.state,
    bubbleCalls: bubble.records.calls,
    pushes: bubble.pushes,
    playbacks: bubble.playbacks,
    restores: () => bubble.records.restores,
    outcomes: bubble.outcomes,
    utterances,
    owed,
    playbackEnds,
    sentenceStart,
    startClip,
    startLine,
    finishClip,
    playClip,
    playOut,
  };
}

type Harness = ReturnType<typeof setup>;

describe("createSpeechPlayback — a line that is only written", () => {
  it("decides once as a line opens, so the switch reaches the next line and not the rest of this one", async () => {
    let written = false;
    const h = setup({ isWritten: () => written });

    h.sp.onSpeechDelta("Spoken one. ", ID);
    written = true;
    h.sp.onSpeechDelta("Spoken two. ", ID);
    h.sp.onSpeechEnd();
    h.sp.onSpeechDelta("Written one. ", ID);
    written = false;
    h.sp.onSpeechDelta("Written two. ", ID);
    h.sp.onSpeechEnd();
    await h.playOut();

    expect(h.synth.texts()).toEqual(["Spoken one.", "Spoken two."]);
    expect(h.bubbleCalls.filter((call) => call.startsWith("begin"))).toEqual([
      "begin",
      "begin:written",
    ]);
    expect(h.outcomes).toEqual([
      expect.objectContaining({ played: true, failed: false }),
      expect.objectContaining({ played: false, failed: false }),
    ]);
  });

  it("writes the lines of a break-off that opens in a spoken reply", async () => {
    let written = false;
    const h = setup({ isWritten: () => written });
    h.sp.onSpeech("Spoken one. Spoken two.", ID);
    await h.startClip();
    const turn = h.sp.breakOff();
    await h.finishClip();
    await turn.held;

    written = true;
    const said = turn.say("One moment.", "ask_allow_interject");
    await settle();
    expect(h.synth.texts()).toEqual(["Spoken one.", "Spoken two."]);
    expect(await said).toBe("spoken");
  });
});

describe("createSpeechPlayback — mouth and playback end", () => {
  it("the mouth follows the clip's amplitude and closes when playback ends", async () => {
    const h = setup();
    h.sp.onSpeech("Hello.", ID);
    await h.startClip();

    h.sink.amplitude(0.42);
    expect(h.renderer.mouthOpen).toBe(0.42);
    h.sink.amplitude(0.8);
    expect(h.renderer.mouthOpen).toBe(0.8);

    await h.finishClip();
    expect(h.renderer.mouthOpen).toBe(0);
  });

  it.each<[string, (h: Harness) => Promise<void>]>([
    [
      "after its clip played",
      async (h) => {
        await h.startClip();
        h.sink.amplitude(0.6);
        await h.finishClip();
      },
    ],
    ["when the synth skipped it and no audio played", (h) => h.startClip(true)],
  ])("playback end %s closes the mouth, releases the bubble and gives speech's face back before it is reported", async (_label, play) => {
    const h = setup();
    h.sp.setCue({ emotion_id: "happy" });
    h.sp.onSpeech("Hello.", ID);
    expect(h.renderer.released).toEqual([]);
    expect(h.bubble.finished).toBe(false);

    await play(h);

    expect(h.playbackEnds).toEqual([{ mouthOpen: 0, finished: true, released: ["happy"] }]);
  });

  it("passes { played, failed } to finishSpeech when a clip plays and when synth skips", async () => {
    const h = setup();
    h.sp.onSpeech("Hello.", ID);
    await h.playClip();

    h.sp.onSpeech("Silent.", ID);
    await h.startClip(true);

    expect(h.outcomes).toEqual([
      { played: true, failed: false, boundary: 1 },
      { played: false, failed: false, boundary: 2 },
    ]);
  });
});

describe("createSpeechPlayback — abnormal end gives back speech's face", () => {
  it.each([
    ["abort", (sp: SpeechPlayback) => sp.abort()],
    ["interrupt", (sp: SpeechPlayback) => sp.interrupt()],
    ["dispose", (sp: SpeechPlayback) => sp.dispose()],
  ] as const)("%s gives speech's lease back", async (_label, stop) => {
    const h = setup();
    h.sp.setCue({ emotion_id: "happy" });
    h.sp.onSpeech("Hello.", ID);
    await h.startClip();

    stop(h.sp);

    expect(h.renderer.released).toEqual(["happy"]);
  });
});

describe("createSpeechPlayback — speech's own face", () => {
  it("leaves a backend cue for the reply's first sentence when an aside is submitted first", async () => {
    const h = setup();
    h.sp.setCue({ emotion_id: "happy" });
    h.sp.speakAside("One moment.", "first");
    h.sp.onSpeech("Hello.", ID);

    await h.startClip();
    expect(h.renderer.events).toEqual([]);

    await h.finishClip();
    await h.startClip();
    expect(h.renderer.events).toEqual(["show:happy"]);
  });

  it("gives nothing back on an aside sentence", async () => {
    const h = setup({ maxInflight: 2 });
    h.sp.setCue({ emotion_id: "happy" });
    h.sp.onSpeechDelta("Hello. ", ID);
    h.sp.onSpeechDelta("\n", ID);
    await h.startClip();
    await h.finishClip();

    h.sp.speakAside("Aside.", "first");
    await h.startClip();

    expect(h.renderer.events).toEqual(["show:happy"]);
    expect(h.renderer.released).toEqual([]);
  });

  it.each<[string, ExpressArgs | null]>([
    ["cue-less", null],
    ["motion-only", { motion_id: "calm" }],
    ["voice-only", { voice: { tags: ["😊"] } }],
  ])("gives back the previous cue's face on a tracked %s sentence", async (_label, second) => {
    const h = setup({ maxInflight: 2 });
    h.sp.setCue({ emotion_id: "happy" });
    h.sp.onSpeechDelta("First. ", ID);
    h.sp.onSpeechDelta("\n", ID);
    await h.startClip();
    await h.finishClip();

    h.sp.setCue(second);
    h.sp.onSpeech("Second.", ID);
    await h.startClip();

    expect(h.renderer.released).toEqual(["happy"]);
  });

  it("gives back the previous lease after showing the new cue's face", async () => {
    const h = setup({ maxInflight: 2 });
    h.sp.setCue({ emotion_id: "happy" });
    h.sp.onSpeechDelta("First. ", ID);
    h.sp.onSpeechDelta("\n", ID);
    await h.startClip();
    await h.finishClip();

    h.sp.setCue({ emotion_id: "sad" });
    h.sp.onSpeech("Second.", ID);
    await h.startClip();

    expect(h.renderer.events).toEqual(["show:happy", "show:sad", "release:happy"]);
  });

  it("leaves the reply's face when an aside's completion fires after that reply started", async () => {
    const h = setup({ maxInflight: 2 });
    h.sp.speakAside("Aside.", "first");
    h.sp.setCue({ emotion_id: "happy" });
    h.sp.onSpeechDelta("Reply. ", ID);
    h.sp.onSpeechDelta("\n", ID);
    await settle();
    h.synth.requests[0]?.answer(false);
    h.synth.requests[1]?.answer(false);
    await settle();

    await h.finishClip();
    expect(h.renderer.events).toContain("show:happy");

    await h.finishClip();
    expect(h.renderer.released).toEqual([]);
    expect(h.renderer.events).toEqual(["show:happy"]);
  });

  it("leaves the second utterance's face when the first utterance's completion fires late", async () => {
    const h = setup({ maxInflight: 2 });
    h.sp.setCue({ emotion_id: "happy" });
    h.sp.onSpeech("A.", ID);
    h.sp.setCue({ emotion_id: "sad" });
    h.sp.onSpeechDelta("B. ", ID);
    await settle();
    h.synth.requests[0]?.answer(false);
    h.synth.requests[1]?.answer(false);
    await settle();

    await h.finishClip();
    expect(h.renderer.released).toEqual(["happy"]);

    await h.finishClip();
    expect(h.renderer.released).toEqual(["happy"]);
  });
});

describe("createSpeechPlayback — a filler line's face", () => {
  it("shows a line's face at its first sound, holds it through the gap, and gives it back at its last clip's end", async () => {
    const h = setup({ asideEmotion: (tier) => (tier === "first" ? "relaxed" : undefined) });
    const seen: string[][] = [];

    h.sp.speakAside("First. Second.", "first");
    await settle();
    seen.push([...h.renderer.events]);

    await h.startLine("First.");
    seen.push([...h.renderer.events]);

    await h.finishClip();
    seen.push([...h.renderer.events]);

    await h.startLine("Second.");
    seen.push([...h.renderer.events]);

    await h.finishClip();
    seen.push([...h.renderer.events]);

    expect(seen).toEqual([
      [],
      ["show:relaxed"],
      ["show:relaxed"],
      ["show:relaxed"],
      ["show:relaxed", "release:relaxed"],
    ]);
  });

  it("gives the line's face back at its last clip's end when a break-off holds the boundary", async () => {
    const h = setup({ asideEmotion: (tier) => (tier === "first" ? "relaxed" : undefined) });
    const seen: string[][] = [];

    h.sp.speakAside("One.", "first");
    await h.startLine("One.");
    const turn = h.sp.breakOff();
    await h.finishClip();
    expect(await turn.held).toBe("held");
    seen.push([...h.renderer.events]);

    const said = turn.say("Hold on.", "ask_allow_interject");
    await h.startLine("Hold on.");
    await h.finishClip();
    expect(await said).toBe("spoken");
    seen.push([...h.renderer.events]);

    turn.release(() => undefined);
    await settle();

    expect(seen).toEqual([
      ["show:relaxed", "release:relaxed"],
      ["show:relaxed", "release:relaxed"],
    ]);
  });

  it.each<{
    name: string;
    setupOptions?: Parameters<typeof setup>[0];
    play: (h: Harness) => Promise<void>;
  }>([
    {
      name: "the line is written only",
      setupOptions: {
        isWritten: () => true,
        asideEmotion: (tier) => (tier === "first" ? "relaxed" : undefined),
      },
      play: async (h) => {
        h.sp.speakAside("Hello.", "first");
        await settle();
      },
    },
    {
      name: "synthesis fails",
      setupOptions: { asideEmotion: (tier) => (tier === "first" ? "relaxed" : undefined) },
      play: async (h) => {
        h.sp.speakAside("Hello.", "first");
        await h.startClip(false, true);
      },
    },
    {
      name: "the clip never starts",
      setupOptions: {
        starts: false,
        asideEmotion: (tier) => (tier === "first" ? "relaxed" : undefined),
      },
      play: async (h) => {
        h.sp.speakAside("Hello.", "first");
        await h.startClip();
      },
    },
    {
      name: "the kind has no emotion",
      setupOptions: { asideEmotion: () => undefined },
      play: async (h) => {
        h.sp.speakAside("Hello.", "first");
        await h.playClip();
      },
    },
  ])("asks for no face when $name", async ({ setupOptions, play }) => {
    const h = setup(setupOptions);
    await play(h);
    expect(h.renderer.events).toEqual([]);
  });

  it.each<{
    name: string;
    setupOptions?: Parameters<typeof setup>[0];
    play: (h: Harness) => Promise<void>;
  }>([
    {
      name: "interrupt",
      play: async (h) => {
        h.sp.speakAside("Hello.", "first");
        await h.startLine("Hello.");
        h.sp.interrupt();
      },
    },
    {
      name: "abort",
      play: async (h) => {
        h.sp.speakAside("Hello.", "first");
        await h.startLine("Hello.");
        h.sp.abort();
      },
    },
    {
      name: "dispose",
      play: async (h) => {
        h.sp.speakAside("Hello.", "first");
        await h.startLine("Hello.");
        h.sp.dispose();
      },
    },
    {
      name: "the last sentence's synthesis fails",
      play: async (h) => {
        h.sp.speakAside("First. Second.", "first");
        await h.startLine("First.");
        h.synth.requests.find((request) => !request.settled && request.text === "Second.")?.fail();
        await h.finishClip();
        await settle();
      },
    },
    {
      name: "its clip rejects after its start",
      setupOptions: { rejectsAfterStart: true },
      play: async (h) => {
        h.sp.speakAside("Hello.", "first");
        await h.startLine("Hello.");
      },
    },
  ])("gives the line's face back on $name", async ({ setupOptions, play }) => {
    const h = setup({
      asideEmotion: (tier) => (tier === "first" ? "relaxed" : undefined),
      ...setupOptions,
    });
    await play(h);
    expect(h.renderer.events).toEqual(["show:relaxed", "release:relaxed"]);
  });

  it("does not ask again when the line's face was refused and the other face leaves before its second sentence", async () => {
    const h = setup({ asideEmotion: (tier) => (tier === "first" ? "relaxed" : undefined) });
    const other = h.showFace({ id: "press" });
    const seen: string[][] = [];

    h.sp.speakAside("First. Second.", "first");
    await h.startLine("First.");
    seen.push([...h.renderer.events]);

    await h.finishClip();
    other.release();
    await h.startLine("Second.");
    seen.push([...h.renderer.events]);

    await h.finishClip();
    seen.push([...h.renderer.events]);

    expect(seen).toEqual([
      ["show:press", "refuse:relaxed"],
      ["show:press", "refuse:relaxed", "release:press"],
      ["show:press", "refuse:relaxed", "release:press"],
    ]);
  });

  it("gives each queued line's face back at its own end and leaves the reply's face untouched", async () => {
    const h = setup({
      maxInflight: 4,
      asideEmotion: (tier) =>
        tier === "first" ? "relaxed" : tier === "repeat" ? "happy" : undefined,
    });

    h.sp.speakAside("A.", "first");
    h.sp.speakAside("B.", "repeat");
    h.sp.setCue({ emotion_id: "curious" });
    h.sp.onSpeech("C1. C2.", ID);
    await settle();
    for (const request of [...h.synth.requests]) request.answer(false);
    await settle();

    await h.finishClip();
    await settle();
    await h.finishClip();
    await settle();
    await h.finishClip();
    await settle();
    await h.finishClip();
    await settle();

    expect(h.renderer.events).toEqual([
      "show:relaxed",
      "release:relaxed",
      "show:happy",
      "release:happy",
      "show:curious",
      "release:curious",
    ]);
  });

  it("shows and gives back each queued break-off line's face and the resume line's face around its own sound", async () => {
    const h = setup({
      asideEmotion: (tier) =>
        tier === "ask_allow_interject"
          ? "happy"
          : tier === "ask_choose_interject"
            ? "curious"
            : tier === "resume"
              ? "relaxed"
              : undefined,
    });
    h.sp.onSpeech("One. Two.", ID);
    await h.startLine("One.");
    const turn = h.sp.breakOff();
    await h.finishClip();
    expect(await turn.held).toBe("held");

    const first = turn.say("First.", "ask_allow_interject");
    const second = turn.say("Second.", "ask_choose_interject");
    await h.startLine("First.");
    await h.finishClip();
    await h.startLine("Second.");
    await h.finishClip();
    expect(await first).toBe("spoken");
    expect(await second).toBe("spoken");

    turn.release(() => "Resume.");
    await h.startLine("Resume.");
    await h.finishClip();
    await settle();

    expect(h.renderer.events).toEqual([
      "show:happy",
      "release:happy",
      "show:curious",
      "release:curious",
      "show:relaxed",
      "release:relaxed",
    ]);
  });

  it("gives a break-off line's face back on a cut and says a later line with its own face", async () => {
    const h = setup({
      asideEmotion: (tier) =>
        tier === "ask_allow_interject" ? "happy" : tier === "first" ? "relaxed" : undefined,
    });
    h.sp.onSpeech("One.", ID);
    await h.playClip();
    const turn = h.sp.breakOff();
    expect(await turn.held).toBe("held");

    const said = turn.say("Hold on.", "ask_allow_interject");
    await h.startLine("Hold on.");
    h.sp.interrupt();
    expect(await said).toBe("cut");

    h.sp.speakAside("Next.", "first");
    await h.startLine("Next.");
    await h.finishClip();
    await settle();

    expect(h.renderer.events).toEqual([
      "show:happy",
      "release:happy",
      "show:relaxed",
      "release:relaxed",
    ]);
  });

  it("gives the line's face back at a break-off between its sentences so the interjection shows its own", async () => {
    const h = setup({
      asideEmotion: (tier) =>
        tier === "first" ? "relaxed" : tier === "ask_allow_interject" ? "happy" : undefined,
    });
    const seen: string[][] = [];

    h.sp.speakAside("One. Two.", "first");
    await h.startLine("One.");
    const turn = h.sp.breakOff();
    await h.finishClip();
    expect(await turn.held).toBe("held");
    seen.push([...h.renderer.events]);

    const said = turn.say("Hold on.", "ask_allow_interject");
    await h.startLine("Hold on.");
    await h.finishClip();
    expect(await said).toBe("spoken");
    seen.push([...h.renderer.events]);

    turn.release(() => undefined);
    await h.startLine("Two.");
    await h.finishClip();
    await settle();
    seen.push([...h.renderer.events]);

    expect(seen).toEqual([
      ["show:relaxed", "release:relaxed"],
      ["show:relaxed", "release:relaxed", "show:happy", "release:happy"],
      ["show:relaxed", "release:relaxed", "show:happy", "release:happy"],
    ]);
  });

  it("asks for the face at the second sentence when the first sentence's synthesis fails", async () => {
    const h = setup({ asideEmotion: (tier) => (tier === "first" ? "relaxed" : undefined) });

    h.sp.speakAside("First. Second.", "first");
    await settle();
    h.synth.requests.find((request) => !request.settled && request.text === "First.")?.fail();
    await settle();
    expect(h.renderer.events).toEqual([]);

    await h.startLine("Second.");
    expect(h.renderer.events).toEqual(["show:relaxed"]);

    await h.finishClip();
    expect(h.renderer.events).toEqual(["show:relaxed", "release:relaxed"]);
  });
});

describe("createSpeechPlayback — audio owed", () => {
  it.each<[string, (h: Harness) => Promise<void>]>([
    ["its clip plays out", (h) => h.playOut()],
    ["interrupt", async (h) => h.sp.interrupt()],
    ["abort", async (h) => h.sp.abort()],
  ])("reports audio owed once a sentence is submitted, and none after %s", async (_label, stop) => {
    const h = setup();
    expect(h.sp.hasOutstandingSpeech()).toBe(false);

    h.sp.onSpeech("Hello.", ID);
    expect(h.owed.at(-1)).toBe(true);
    expect(h.sp.hasOutstandingSpeech()).toBe(true);

    await stop(h);
    expect(h.owed.at(-1)).toBe(false);
    expect(h.sp.hasOutstandingSpeech()).toBe(false);
  });

  it("reports no audio owed once the last sentence played out while the utterance stays open", async () => {
    const h = setup();

    h.sp.onSpeechDelta("Hello. ", ID);
    h.sp.onSpeechDelta("Next", ID);
    expect(h.owed.at(-1)).toBe(true);

    await h.playClip();

    expect(h.sp.hasOutstandingSpeech()).toBe(false);
    expect(h.owed.at(-1)).toBe(false);
  });

  it("reports owed while a break-off holds her with nothing queued, and none once it releases", async () => {
    const h = setup();
    h.sp.onSpeech("Hello.", ID);
    await h.playClip();
    expect(h.sp.hasOutstandingSpeech()).toBe(false);

    const turn = h.sp.breakOff();
    expect(await turn.held).toBe("held");
    expect(h.sp.hasOutstandingSpeech()).toBe(true);
    expect(h.owed.at(-1)).toBe(true);

    turn.release(() => undefined);
    await settle();

    expect(h.sp.hasOutstandingSpeech()).toBe(false);
    expect(h.owed.at(-1)).toBe(false);
  });
});

describe("createSpeechPlayback — dispose", () => {
  it("cuts the clip that is playing", async () => {
    const h = setup();
    h.sp.onSpeech("Hello.", ID);
    await h.startClip();

    h.sp.dispose();

    expect(h.sink.state.stops).toBe(1);
    expect(h.sp.hasOutstandingSpeech()).toBe(false);
  });
});

describe("createSpeechPlayback — speech text into the bubble and the voice", () => {
  it("deltas stream into one bubble and are spoken once the run ends", () => {
    const h = setup();
    h.sp.onSpeechDelta("a", ID);
    h.sp.onSpeechDelta("b", ID);
    h.sp.onSpeechDelta("c", ID);

    // A sentence the segmenter still holds is not typed, so the line is open with no text yet.
    expect(h.bubble).toEqual({
      open: true,
      text: "",
      ended: false,
      finished: false,
      aside: false,
      began: ID,
      identity: ID,
    });
    expect(h.synth.texts()).toEqual([]);

    h.sp.onSpeechEnd();

    expect(h.bubble).toEqual({
      open: true,
      text: "abc",
      ended: true,
      finished: false,
      aside: false,
      began: ID,
      identity: ID,
    });
    expect(h.synth.texts()).toEqual(["abc"]);
  });

  it("cuts the reply at its sentences, the bubble taking each one's raw markdown slice", () => {
    const h = setup({ maxInflight: 3 });
    h.sp.onSpeechDelta("Hi the", ID);
    h.sp.onSpeechDelta('re. See [Docs](https://a.b/c "Intro. More"). ', ID);
    h.sp.onSpeechDelta("Bye", ID);
    h.sp.onSpeechEnd();

    expect(h.synth.texts()).toEqual(["Hi there.", "See Docs.", "Bye"]);
    expect(h.pushes).toEqual([
      ["Hi there.", ID, 0],
      [' See [Docs](https://a.b/c "Intro. More").', ID, 1],
      [" Bye", ID, 2],
    ]);
  });

  it("reports each sentence's start with its clip's duration, then its end, in order", async () => {
    const h = setup({ durationMs: 1500 });
    h.sp.onSpeech("One. Two.", ID);
    await h.startClip();
    await h.finishClip();
    await h.startClip();
    await h.finishClip();

    expect(h.playbacks).toEqual([
      { sentence: 0, type: "start", durationMs: 1500 },
      { sentence: 0, type: "end" },
      { sentence: 1, type: "start", durationMs: 1500 },
      { sentence: 1, type: "end" },
    ]);
  });

  it("reports skip, and no start, for a sentence whose synthesis failed", async () => {
    const h = setup();
    h.sp.onSpeech("Skip me.", ID);
    await h.startClip(true);

    expect(h.playbacks).toEqual([{ sentence: 0, type: "skip" }]);
  });

  it("reports a sentence start for each voiced sentence of a reply", async () => {
    const h = setup();
    h.sp.onSpeech("One. Two. Three.", ID);
    await h.playOut();

    expect(h.sentenceStart).toHaveBeenCalledTimes(3);
  });

  it("reports once for a TTS-off utterance as its sentences stream, and once for the next", async () => {
    const h = setup();
    h.sp.onSpeechDelta("One. ", ID);
    await h.startClip(true);
    h.sp.onSpeechDelta("Two. ", ID);
    await h.startClip(true);
    h.sp.onSpeechDelta("Three.", ID);
    h.sp.onSpeechEnd();
    await h.startClip(true);
    expect(h.sentenceStart).toHaveBeenCalledTimes(1);

    h.sp.onSpeechDelta("Four. ", ID);
    await h.startClip(true);
    h.sp.onSpeechDelta("Five.", ID);
    h.sp.onSpeechEnd();
    await h.startClip(true);
    expect(h.sentenceStart).toHaveBeenCalledTimes(2);
  });

  it("reports the voiced sentences of an utterance around a synth-failed skip", async () => {
    const h = setup({ maxInflight: 3 });
    h.sp.onSpeech("One. Two. Three.", ID);
    await h.startLine("One.");
    await h.finishClip();
    await h.startLine("Two.", true);
    await h.startLine("Three.");

    expect(h.sentenceStart).toHaveBeenCalledTimes(2);
  });

  it("reports no end for a clip the interrupt cut, and none on the next line", async () => {
    const h = setup();
    h.sp.onSpeech("One here. Two here.", ID);
    await h.startClip();
    h.sp.interrupt();
    h.sp.onSpeechDelta("Later.", ID);
    h.sp.onSpeechEnd();
    await settle();

    expect(h.playbacks).toEqual([{ sentence: 0, type: "start", durationMs: 1000 }]);
  });

  it("reports skip for a sentence whose sink returns without starting the clip", async () => {
    const h = setup({ starts: false });
    h.sp.onSpeech("Silent.", ID);
    await h.startClip();

    expect(h.playbacks).toEqual([{ sentence: 0, type: "skip" }]);
  });

  it("shows a muted line's slices with no sentence number and speaks none of it", () => {
    const h = setup();
    h.sp.interrupt({ muteCurrentTurn: true });
    h.sp.onSpeech("First. Late.", ID);

    expect(h.synth.texts()).toEqual([]);
    expect(h.pushes).toEqual([
      ["First.", ID, undefined],
      [" Late.", ID, undefined],
    ]);
  });

  it("onSpeech opens, fills and ends the bubble in one call, keeping it open while it is spoken", () => {
    const h = setup();
    h.sp.onSpeech("Hello there", ID);

    expect(h.bubble).toEqual({
      open: true,
      text: "Hello there",
      ended: true,
      finished: false,
      aside: false,
      began: ID,
      identity: ID,
    });
    expect(h.synth.texts()).toEqual(["Hello there"]);
  });

  it("onSpeechEnd with no delta since the last run does nothing", () => {
    const h = setup();
    h.sp.onSpeechEnd();

    expect(h.bubble).toEqual({
      open: false,
      text: "",
      ended: false,
      finished: false,
      aside: false,
      began: undefined,
      identity: undefined,
    });
    expect(h.synth.texts()).toEqual([]);
    expect(h.playbackEnds).toEqual([]);
  });

  it.each<[string, string, string, string[]]>([
    ["decorative emoji", "잘 왔어 ✨", "잘 왔어 ", ["잘 왔어"]],
    ["no emoji", "hello world", "hello world", ["hello world"]],
  ])("a delta with %s reaches the bubble and the voice without emoji", (_label, delta, shown, spoken) => {
    const h = setup();
    h.sp.onSpeechDelta(delta, ID);
    h.sp.onSpeechEnd();

    expect(h.bubble.text).toBe(shown);
    expect(h.synth.texts()).toEqual(spoken);
  });

  it.each<[string, string[], string, string[]]>([
    [
      "a whole link",
      ["Docs: [Example](https://example.com) 확인해봐"],
      "Docs: [Example](https://example.com) 확인해봐",
      ["Docs: Example 확인해봐"],
    ],
    [
      "a link split across two deltas",
      ["봐 [Exa", "mple](https://example.com/a) 끝"],
      "봐 [Example](https://example.com/a) 끝",
      ["봐 Example 끝"],
    ],
    ["a bracket run that never became a link", ["[abc"], "[abc", ["[abc"]],
  ])("%s: the bubble shows the markdown, the voice speaks it without the URL", (_label, deltas, shown, spoken) => {
    const h = setup();
    for (const delta of deltas) h.sp.onSpeechDelta(delta, ID);
    h.sp.onSpeechEnd();

    expect(h.bubble.text).toBe(shown);
    expect(h.synth.texts()).toEqual(spoken);
  });

  it.each<
    [string, string, string[], Array<[string, UtteranceIdentity | undefined, number | undefined]>]
  >([
    [
      "a closed fence",
      "Before.\n```\ncode\n```\nAfter.",
      ["Before.", "After."],
      [
        ["Before.", ID, 0],
        ["\n```\n", ID, undefined],
        ["code\n", ID, undefined],
        ["```\n", ID, undefined],
        ["After.", ID, 1],
      ],
    ],
    [
      "an unclosed fence",
      "Before.\n```\ncode never ends",
      ["Before."],
      [
        ["Before.", ID, 0],
        ["\n```\n", ID, undefined],
        ["code never ends", ID, undefined],
      ],
    ],
    [
      "a table",
      "Before.\n| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n\nAfter.",
      ["Before.", "After."],
      [
        ["Before.", ID, 0],
        ["\n| a | b |\n", ID, undefined],
        ["| - | - |\n", ID, undefined],
        ["| 1 | 2 |\n", ID, undefined],
        ["| 3 | 4 |\n", ID, undefined],
        ["\nAfter.", ID, 1],
      ],
    ],
  ])("%s in a reply reaches the bubble and not the voice", (_label, input, texts, pushes) => {
    const h = setup({ maxInflight: 3 });
    h.sp.onSpeech(input, ID);

    expect(h.synth.texts()).toEqual(texts);
    expect(h.pushes).toEqual(pushes);
  });

  it("a reply that is only a block makes no synth request and ends unvoiced", () => {
    const h = setup();
    h.sp.onSpeech("```\ncode\n```", ID);

    expect(h.synth.texts()).toEqual([]);
    expect(h.outcomes).toEqual([{ played: false, failed: false, boundary: 0 }]);
  });

  it("a cue set before a block reaches the sentence after it", async () => {
    const h = setup();
    h.sp.setCue({ emotion_id: "happy" });
    h.sp.onSpeech("```\ncode\n```\nHello.", ID);
    await h.startClip();

    expect(h.synth.texts()).toEqual(["Hello."]);
    expect(h.renderer.events).toEqual(["show:happy"]);
  });

  it("interrupt drops a held bracket run, so it does not leak into the next reply", () => {
    const h = setup();
    h.sp.onSpeechDelta("[abc", ID);
    h.sp.interrupt();
    h.sp.onSpeech("z.", ID);

    expect(h.synth.texts()).toEqual(["z."]);
  });
});

describe("createSpeechPlayback — cues", () => {
  it.each<[string, Array<ExpressArgs | null>, TtsSynthCallOptions | undefined, string[], string[]]>(
    [
      [
        "a cue",
        [{ emotion_id: "happy", voice: { tags: ["😊"] } }],
        { voice: { tags: ["😊"] } },
        ["show:happy"],
        ["happy"],
      ],
      [
        "a null cue after one",
        [{ emotion_id: "happy", voice: { tags: ["😊"] } }, null],
        undefined,
        [],
        [],
      ],
    ],
  )("%s set before a sentence reaches its synth request and its clip start, and its face is given back at playback end", async (_label, cues, synthOpts, events, released) => {
    const h = setup();
    for (const cue of cues) h.sp.setCue(cue);
    h.sp.onSpeech("Hello.", ID);
    await h.startClip();

    expect(h.synth.requests[0]?.opts).toEqual(synthOpts);
    expect(h.renderer.events).toEqual(events);

    await h.finishClip();
    expect(h.renderer.released).toEqual(released);
  });

  it("shows a voiced cue's strength beside its emotion id", async () => {
    const h = setup();
    h.sp.setCue({ emotion_id: "happy", strength: "low" });
    h.sp.onSpeech("Hello.", ID);
    await h.startClip();

    expect(h.renderer.faces).toEqual([{ id: "happy", strength: "low" }]);
  });

  it.each<[string, (sp: SpeechPlayback) => void]>([
    [
      "unheld",
      (sp) => {
        sp.setCue({ emotion_id: "happy" });
        sp.setCue({ strength: "low" });
      },
    ],
    [
      "while a motion is held",
      (sp) => {
        sp.holdMotion(true);
        sp.setCue({ emotion_id: "happy" });
        sp.setCue({ strength: "low" });
        sp.holdMotion(false);
      },
    ],
  ])("a strength-only cue leaves the pending emotion as it is (%s)", async (_label, steps) => {
    const h = setup();
    steps(h.sp);
    h.sp.onSpeech("Hello.", ID);
    await h.startClip();

    expect(h.renderer.faces).toEqual([{ id: "happy" }]);
  });

  it("merges a cue placed before a block with the next cue on the sentence after it", async () => {
    const h = setup();
    h.sp.setCue({ motion_id: "wave" });
    h.sp.onSpeechDelta("```\ncode\n```\n", ID);
    h.sp.setCue({ emotion_id: "happy" });
    h.sp.onSpeech("Hello.", ID);
    await h.startClip();

    expect(h.synth.texts()).toEqual(["Hello."]);
    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: ["show:happy", "motion:wave"],
      motion: "wave",
    });
  });

  it("applies a cue left after a block as a silent cue when the utterance's playback ends", async () => {
    const h = setup();
    h.sp.onSpeechDelta("Hello. ", ID);
    h.sp.onSpeechDelta("\n", ID);
    h.sp.setCue({ emotion_id: "happy" });
    h.sp.onSpeechDelta("```\ncode\n```\n", ID);
    h.sp.onSpeechEnd();

    await h.startClip();
    expect(h.renderer.events).toEqual([]);

    await h.finishClip();
    expect(h.renderer.events).toEqual(["show:happy", "hold:happy"]);

    h.sp.onSpeech("Next.", ID);
    await h.startClip();
    expect(h.renderer.events).toEqual(["show:happy", "hold:happy"]);
  });

  it.each<
    [string, ExpressArgs | null, { held?: boolean }, { events: string[]; motion: string | null }]
  >([
    [
      "emotion and motion",
      { emotion_id: "happy", motion_id: "dance" },
      {},
      { events: ["show:happy", "motion:dance"], motion: "dance" },
    ],
    ["an emotion alone", { emotion_id: "curious" }, {}, { events: ["show:curious"], motion: null }],
    ["only a voice tag", { voice: { tags: ["😆"] } }, {}, { events: [], motion: null }],
    ["absent", null, {}, { events: [], motion: null }],
    ["absent while the motion is held", null, { held: true }, { events: [], motion: null }],
    [
      "a full cue while the motion is held",
      { emotion_id: "happy", motion_id: "wave" },
      { held: true },
      { events: ["show:happy", "motion:wave"], motion: "wave" },
    ],
  ])("a sentence whose cue is %s renders it as its clip starts", async (_label, cue, when, expected) => {
    const h = setup();
    h.sp.setCue(cue);
    if (when.held) h.sp.holdMotion(true);
    h.sp.onSpeech("Hello.", ID);
    await h.startClip();

    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual(expected);
  });

  it.each<[string, ExpressArgs | null, { motion: string | null; events: string[] }]>([
    [
      "no cue",
      null,
      {
        motion: "wave",
        events: ["motion:wave"],
      },
    ],
    [
      "an emotion-only cue",
      { emotion_id: "happy" },
      {
        motion: "wave",
        events: ["motion:wave", "show:happy", "release:happy"],
      },
    ],
  ])("a voiceless sentence without its own motion keeps the motion an earlier sentence started (%s)", async (_label, secondCue, expected) => {
    const h = setup();
    h.sp.setCue({ motion_id: "wave" });
    h.sp.onSpeech("First.", ID);
    h.sp.setCue(secondCue);
    h.sp.onSpeech("Second.", ID);

    await h.startClip(true);
    await h.startClip(true);

    expect({ motion: h.renderer.motion, events: h.renderer.events }).toEqual(expected);
  });
});

describe("createSpeechPlayback — holdMotion parks cues", () => {
  it.each<[string, (sp: SpeechPlayback) => void, { events: string[]; motion: string | null }]>([
    [
      "a cue set while held waits for the release",
      (sp) => {
        sp.holdMotion(true);
        sp.setCue(CALM);
      },
      { events: [], motion: null },
    ],
    [
      "a cue with its own speech goes through the hold",
      (sp) => {
        sp.holdMotion(true);
        sp.setCue(CALM, { withSpeech: true });
      },
      { events: ["show:relaxed", "motion:calm"], motion: "calm" },
    ],
    [
      "the release hands the parked cue to the next sentence",
      (sp) => {
        sp.holdMotion(true);
        sp.setCue(CALM);
        sp.holdMotion(false);
      },
      { events: ["show:relaxed", "motion:calm"], motion: "calm" },
    ],
    [
      "the release hands over only the latest parked cue",
      (sp) => {
        sp.holdMotion(true);
        sp.setCue(CALM);
        sp.setCue({ emotion_id: "happy", motion_id: "dance" });
        sp.holdMotion(false);
      },
      { events: ["show:happy", "motion:dance"], motion: "dance" },
    ],
    [
      "a release with nothing parked leaves an earlier cue in place",
      (sp) => {
        sp.setCue({ emotion_id: "happy", motion_id: "wave" });
        sp.holdMotion(true);
        sp.holdMotion(false);
      },
      { events: ["show:happy", "motion:wave"], motion: "wave" },
    ],
    [
      "a new hold drops the cue parked under the old one",
      (sp) => {
        sp.holdMotion(true);
        sp.setCue(CALM);
        sp.holdMotion(true);
        sp.holdMotion(false);
      },
      { events: [], motion: null },
    ],
  ])("%s", async (_label, steps, expected) => {
    const h = setup();
    steps(h.sp);
    h.sp.onSpeech("Hello.", ID);
    await h.startClip();

    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual(expected);
  });

  it("a cue that went through the hold is not replayed by the release", async () => {
    const h = setup();
    h.sp.holdMotion(true);
    h.sp.setCue(CALM, { withSpeech: true });
    h.sp.onSpeech("First.", ID);
    await h.playOut();

    h.sp.holdMotion(false);
    h.sp.onSpeech("Second.", ID);
    await h.startClip();

    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: ["show:relaxed", "motion:calm", "release:relaxed"],
      motion: "calm",
    });
  });
});

describe("createSpeechPlayback — a cue with no speech behind it", () => {
  it("shows a silent cue's strength beside its emotion id", () => {
    const h = setup();
    h.sp.silentCue({ emotion_id: "happy", strength: "low" });

    expect(h.renderer.faces).toEqual([{ id: "happy", strength: "low" }]);
  });

  it("renders at once when no motion is held, and its motion keeps playing through the next sentence", async () => {
    const h = setup();
    h.sp.silentCue({ emotion_id: "sad", motion_id: "sit" });
    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: ["show:sad", "hold:sad", "motion:sit"],
      motion: "sit",
    });

    h.sp.onSpeech("Hello.", ID);
    await h.startClip();

    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: ["show:sad", "hold:sad", "motion:sit"],
      motion: "sit",
    });
  });

  it.each<[string, ExpressArgs[], string[]]>([
    ["a motion", [{ motion_id: "wave" }], ["motion:wave"]],
    [
      "two cues, merged",
      [{ motion_id: "wave" }, { emotion_id: "happy" }],
      ["show:happy", "hold:happy", "motion:wave"],
    ],
    [
      "a later value over the field it carries",
      [{ emotion_id: "sad", motion_id: "sit" }, { emotion_id: "happy" }],
      ["show:happy", "hold:happy", "motion:sit"],
    ],
    ["an emotion alone", [{ emotion_id: "happy" }], ["show:happy", "hold:happy"]],
    ["an empty motion", [{ motion_id: "" }], []],
    ["nothing", [], []],
  ])("a held motion parks %s, and the release applies it once", (_label, cues, events) => {
    const h = setup();
    h.sp.holdMotion(true);
    for (const cue of cues) h.sp.silentCue(cue);
    expect(h.renderer.events).toEqual([]);

    h.sp.holdMotion(false);
    expect(h.renderer.events).toEqual(events);
  });

  it.each<[string, (sp: SpeechPlayback) => void]>([
    ["interrupt", (sp) => sp.interrupt()],
    ["abort", (sp) => sp.abort()],
    ["a new hold", (sp) => sp.holdMotion(true)],
  ])("drops a parked cue that %s swept away", (_label, sweep) => {
    const h = setup();
    h.sp.holdMotion(true);
    h.sp.silentCue({ motion_id: "wave" });
    sweep(h.sp);

    h.sp.holdMotion(false);
    expect(h.renderer.events).toEqual([]);
  });
});

describe("createSpeechPlayback — interrupt and abort", () => {
  it.each([
    "interrupt",
    "abort",
  ] as const)("%s releases a bubble held open while its ended reply still plays", async (method) => {
    const h = setup();
    h.sp.onSpeech("Old.", ID);
    await h.startClip();
    expect(h.bubble.open).toBe(true);

    h.sp[method]();

    expect(h.bubble.open).toBe(false);
  });

  it("interrupt cuts the clip, closes the bubble at once, and the next reply speaks on", async () => {
    const h = setup();
    h.sp.onSpeechDelta("Old. ", ID);
    h.sp.onSpeechDelta("\n", ID);
    await h.startClip();

    h.sp.interrupt();

    expect(h.sink.state.stops).toBe(1);
    expect(h.bubble).toEqual({
      open: false,
      text: "Old.",
      ended: true,
      finished: false,
      aside: false,
      began: ID,
      identity: ID,
    });

    h.sp.onSpeechDelta("New.", ID);
    h.sp.onSpeechDelta("\n", ID);

    expect(h.bubble).toEqual({
      open: true,
      text: "New.",
      ended: false,
      finished: false,
      aside: false,
      began: ID,
      identity: ID,
    });
    h.sp.onSpeechEnd();
    expect(h.synth.texts()).toEqual(["Old.", "New."]);
  });

  it("onSpeechEnd right after an interrupt ends nothing", () => {
    const h = setup();
    h.sp.onSpeechDelta("Old. ", ID);
    h.sp.interrupt();

    h.sp.onSpeechEnd();

    expect(h.playbackEnds).toEqual([]);
    expect(h.bubble.finished).toBe(false);
  });

  it("abort cuts the clip, closes the bubble at once, and speaks nothing after", async () => {
    const h = setup();
    h.sp.onSpeechDelta("Partial. ", ID);
    h.sp.onSpeechDelta("\n", ID);
    await h.startClip();

    h.sp.abort();

    expect(h.sink.state.stops).toBe(1);
    expect(h.bubble).toEqual({
      open: false,
      text: "Partial.",
      ended: true,
      finished: false,
      aside: false,
      began: ID,
      identity: ID,
    });

    h.sp.onSpeech("Later.", ID);

    expect(h.synth.texts()).toEqual(["Partial."]);
  });
});

describe("createSpeechPlayback — muted interrupted turn", () => {
  it("shows the late text in the bubble and releases it without speaking it", () => {
    const h = setup();
    h.sp.interrupt({ muteCurrentTurn: true });
    h.sp.onSpeechDelta("Late.", ID);
    h.sp.onSpeechEnd();

    expect(h.synth.texts()).toEqual([]);
    expect(h.bubble).toEqual({
      open: false,
      text: "Late.",
      ended: true,
      finished: true,
      aside: false,
      began: ID,
      identity: ID,
    });
  });

  it.each<[string, (sp: SpeechPlayback) => void]>([
    ["a plain interrupt, which mutes nothing", (sp) => sp.interrupt()],
    [
      "a plain interrupt after a muting one",
      (sp) => {
        sp.interrupt({ muteCurrentTurn: true });
        sp.interrupt();
      },
    ],
    [
      "the muted turn ending after late text",
      (sp) => {
        sp.interrupt({ muteCurrentTurn: true });
        sp.onSpeechDelta("Late.", ID);
        sp.onSpeechEnd();
      },
    ],
    [
      "the muted turn ending with no delta",
      (sp) => {
        sp.interrupt({ muteCurrentTurn: true });
        sp.onSpeechEnd();
      },
    ],
    [
      "releaseMute",
      (sp) => {
        sp.interrupt({ muteCurrentTurn: true });
        sp.releaseMute();
      },
    ],
  ])("the next reply is spoken after %s", (_label, before) => {
    const h = setup();
    before(h.sp);

    h.sp.onSpeech("Next.", ID);

    expect(h.synth.texts()).toEqual(["Next."]);
  });

  it("drops cues set while muted, so none leaks into a later reply", async () => {
    const h = setup();
    h.sp.interrupt({ muteCurrentTurn: true });
    h.sp.holdMotion(true);
    h.sp.setCue({ emotion_id: "happy", motion_id: "dance" });
    h.sp.onSpeechDelta("Late.", ID);
    h.sp.onSpeechEnd();
    h.sp.holdMotion(false);

    h.sp.onSpeech("Filler.", ID);
    await h.startClip();

    expect(h.synth.texts()).toEqual(["Filler."]);
    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: [],
      motion: null,
    });
  });
});

describe("createSpeechPlayback — onQueueDrained", () => {
  it("runs every callback registered before the next playback end, once", async () => {
    const h = setup();
    const drained: string[] = [];
    h.sp.onQueueDrained(() => drained.push("first"));
    h.sp.onQueueDrained(() => drained.push("second"));
    h.sp.onSpeech("Hello.", ID);
    expect(drained).toEqual([]);

    await h.playOut();
    expect(drained).toEqual(["first", "second"]);

    h.sp.onSpeech("Again.", ID);
    await h.playOut();
    expect(drained).toEqual(["first", "second"]);
  });

  it("drops a callback registered before an interrupt — the next reply's playback end never runs it", async () => {
    const h = setup();
    const drained: string[] = [];
    h.sp.onQueueDrained(() => drained.push("stale"));
    h.sp.interrupt();

    h.sp.onSpeech("Next.", ID);
    await h.playOut();

    expect(h.playbackEnds.length).toBe(1);
    expect(drained).toEqual([]);
  });
});

describe("createSpeechPlayback — tierless aside", () => {
  it("speaks an aside with no tier as an aside and asks for no face", async () => {
    const asked: string[] = [];
    const h = setup({
      asideEmotion: (tier) => {
        asked.push(tier);
        return "relaxed";
      },
    });

    h.sp.speakAside("One moment.");
    await settle();

    expect(h.bubbleCalls).toEqual(["begin:aside", "push:One moment.", "end"]);
    expect(h.synth.requests.map((request) => [request.text, request.opts])).toEqual([
      ["One moment.", undefined],
    ]);
    expect(asked).toEqual([]);
  });

  it("ignores a tierless aside while a reply is open and reports the open utterance", async () => {
    const h = setup();
    h.sp.onSpeechDelta("Hello. ", ID);
    h.sp.onSpeechDelta("Next", ID);
    expect(h.sp.hasOpenUtterance()).toBe(true);

    h.sp.speakAside("One moment.");
    await settle();

    expect(h.bubbleCalls).toEqual(["begin", "push:Hello."]);
    expect(h.bubble.ended).toBe(false);
    h.sp.onSpeechEnd();
    expect(h.sp.hasOpenUtterance()).toBe(false);
    await h.playOut();
    expect(h.synth.texts()).toEqual(["Hello.", "Next"]);
  });
});

describe("createSpeechPlayback — speakAsideAndWait", () => {
  it("speaks the line as an aside and resolves spoken at its playback end", async () => {
    const h = setup();
    let result: string | undefined;
    const done = h.sp.speakAsideAndWait("Let me open Threads.", "first").then((r) => {
      result = r;
    });

    expect(h.synth.texts()).toEqual(["Let me open Threads."]);
    expect(h.bubble).toEqual({
      open: true,
      text: "Let me open Threads.",
      ended: true,
      finished: false,
      aside: true,
      began: undefined,
      identity: undefined,
    });
    await h.startClip();
    expect(result).toBeUndefined();

    await h.finishClip();
    await done;
    expect(result).toBe("spoken");
  });

  it("stays pending through the playback end of speech queued before the line", async () => {
    const h = setup();
    h.sp.onSpeech("Earlier.", ID);
    let result: string | undefined;
    const done = h.sp.speakAsideAndWait("Let me open Threads.", "first").then((r) => {
      result = r;
    });

    await h.playClip();
    expect(h.playbackEnds.length).toBe(1);
    expect(result).toBeUndefined();

    await h.playClip();
    await done;
    expect(result).toBe("spoken");
  });

  it.each(["interrupt", "abort", "dispose"] as const)("resolves cut on %s", async (method) => {
    const h = setup();
    const done = h.sp.speakAsideAndWait("Let me open Threads.", "first");
    await h.startClip();

    h.sp[method]();

    expect(await done).toBe("cut");
  });

  it("resolves spoken when the line has nothing to speak", async () => {
    const h = setup();
    const pending = settle().then(() => "pending");

    expect(await Promise.race([h.sp.speakAsideAndWait("", "first"), pending])).toBe("spoken");
  });
});

describe("createSpeechPlayback — break-off", () => {
  it("holds at the sentence boundary, says a line, and the resume line restores and plays on", async () => {
    const h = setup();
    h.sp.onSpeech("One. Two.", ID);
    await h.startClip();
    await h.startLine("Two.");

    const turn = h.sp.breakOff();
    await h.finishClip();
    expect(await turn.held).toBe("held");
    expect(h.sink.state.plays).toBe(1);

    const said = turn.say("잠깐만, 이거부터.", "ask_allow_interject");
    await h.startLine("잠깐만, 이거부터.");
    await h.finishClip();
    expect(await said).toBe("spoken");

    turn.release(() => "어디까지 말했더라?");
    await h.startLine("어디까지 말했더라?");
    await h.finishClip();
    await settle();
    expect(h.sink.state.plays).toBe(4);

    await h.finishClip();
    expect(h.bubbleCalls).toEqual([
      "begin",
      "push:One.",
      "push: Two.",
      "end",
      "playback:start",
      "playback:end",
      "begin:aside:new",
      "push:잠깐만, 이거부터.",
      "end",
      "begin:aside:keep",
      "push:어디까지 말했더라?",
      "end",
      "restore",
      "playback:start",
      "playback:end",
      "finish:played",
    ]);
  });

  it("sends a break-off line and its resume line with their tiers, and an aside that joins an open line with none", async () => {
    const h = setup();
    h.sp.onSpeech("One. Two.", ID);
    await h.startClip();
    await h.startLine("Two.");

    const turn = h.sp.breakOff();
    await h.finishClip();
    await turn.held;

    const said = turn.say("This one?", "ask_allow_interject");
    await h.startLine("This one?");
    await h.finishClip();
    expect(await said).toBe("spoken");

    turn.release(() => "Back to it.");
    await h.startLine("Back to it.");
    await h.finishClip();
    await settle();

    expect(h.synth.requests.map((request) => [request.text, request.opts])).toEqual([
      ["One.", undefined],
      ["Two.", undefined],
      ["This one?", { tier: "ask_allow_interject" }],
      ["Back to it.", { tier: "resume" }],
    ]);

    const aside = setup({ maxInflight: 2 });
    aside.sp.onSpeechDelta("Hello. ", ID);
    aside.sp.speakAside("Aside.", "first");
    await settle();

    expect(aside.synth.requests.map((request) => [request.text, request.opts])).toEqual([
      ["Hello.", undefined],
      ["Aside.", undefined],
    ]);
  });

  it.each<{
    label: string;
    start: (h: Harness) => Promise<void>;
    requests: Array<[string, TtsSynthOptions | undefined]>;
    bubbleCalls: string[];
  }>([
    {
      label: "an active sentence",
      start: async (h) => {
        h.sp.onSpeech("One. Two.", ID);
        await h.startClip();
        await h.startLine("Two.");
      },
      requests: [
        ["One.", undefined],
        ["Two.", undefined],
        ["Hold on.", undefined],
        ["Back to it.", { tier: "resume" }],
      ],
      bubbleCalls: [
        "begin",
        "push:One.",
        "push: Two.",
        "end",
        "playback:start",
        "playback:end",
        "begin:aside:new",
        "push:Hold on.",
        "end",
        "begin:aside:keep",
        "push:Back to it.",
        "end",
        "restore",
        "playback:start",
        "playback:end",
        "finish:played",
      ],
    },
    {
      label: "a partial open utterance",
      start: async (h) => {
        h.sp.onSpeechDelta("One. ", ID);
        h.sp.onSpeechDelta("Two.", ID);
        await h.startClip();
      },
      requests: [
        ["One.", undefined],
        ["Hold on.", undefined],
        ["Back to it.", { tier: "resume" }],
      ],
      bubbleCalls: [
        "begin",
        "push:One.",
        "playback:start",
        "playback:end",
        "begin:aside:new",
        "push:Hold on.",
        "end",
        "begin:aside:keep",
        "push:Back to it.",
        "end",
        "restore",
      ],
    },
  ])("says a tierless break-off line over $label, asks for no face, and restores the reply on release", async ({
    start,
    requests,
    bubbleCalls,
  }) => {
    const asked: string[] = [];
    const h = setup({
      asideEmotion: (tier) => {
        asked.push(tier);
        return undefined;
      },
    });
    await start(h);

    const turn = h.sp.breakOff();
    await h.finishClip();
    expect(await turn.held).toBe("held");

    const said = turn.say("Hold on.");
    await h.startLine("Hold on.");
    await h.finishClip();
    expect(await said).toBe("spoken");

    turn.release(() => "Back to it.");
    await h.startLine("Back to it.");
    await h.finishClip();
    await settle();
    await h.finishClip();

    expect(asked).toEqual(["resume"]);
    expect(h.synth.requests.map((request) => [request.text, request.opts])).toEqual(requests);
    expect(h.bubbleCalls).toEqual(bubbleCalls);
  });

  it("finishes a break-off's last temporary line once, after it played, not after each line", async () => {
    const h = setup();
    h.sp.onSpeech("One.", ID);
    await h.playClip();
    const turn = h.sp.breakOff();
    expect(await turn.held).toBe("held");

    let said = turn.say("First.", "ask_allow_interject");
    await h.startLine("First.");
    await h.finishClip();
    expect(await said).toBe("spoken");

    said = turn.say("Second.", "ask_allow_interject");
    await h.startLine("Second.");
    await h.finishClip();
    expect(await said).toBe("spoken");
    // The interrupted line's own playback end is hers; the break-off's temporary lines add none.
    const asideStart = h.bubbleCalls.indexOf("begin:aside:new");
    expect(h.bubbleCalls.slice(asideStart).filter((call) => call.startsWith("finish"))).toEqual([]);

    turn.release(() => "Resume?");
    await settle();

    expect(h.bubbleCalls.slice(asideStart).filter((call) => call.startsWith("finish"))).toEqual([
      "finish:played",
    ]);
    expect(h.bubbleCalls.at(-1)).toBe("finish:played");
    expect(h.synth.texts()).toEqual(["One.", "First.", "Second."]);
  });

  it("drops a released break-off's terminal call when a cut lands in its reading time", async () => {
    const h = setup();
    h.sp.onSpeech("One.", ID);
    await h.playClip();
    const turn = h.sp.breakOff();
    expect(await turn.held).toBe("held");

    vi.useFakeTimers();
    try {
      // 35 characters read at 15 a second: 2334 ms, above the 1500 ms floor.
      const said = turn.say("Before that, which one do you want?", "ask_allow_interject");
      // The line's synth request leaves in a microtask.
      await vi.advanceTimersByTimeAsync(0);
      h.synth.requests.find((request) => !request.settled)?.answer(true);
      await vi.advanceTimersByTimeAsync(100);

      turn.release(() => "Resume?");
      h.sp.interrupt();
      const afterCut = h.bubbleCalls.length;

      await vi.advanceTimersByTimeAsync(3000);

      // The released end was cut: the line is ended, with no finish, restore or later line over the new reply.
      expect(h.bubbleCalls.length).toBe(afterCut);
      const asideStart = h.bubbleCalls.indexOf("begin:aside:new");
      expect(h.bubbleCalls.slice(asideStart).filter((call) => call.startsWith("finish"))).toEqual(
        [],
      );
      expect(h.bubbleCalls).not.toContain("restore");
      await said;
    } finally {
      vi.useRealTimers();
    }
  });

  it("revives a released break-off when a new card arrives before its end completes", async () => {
    const h = setup();
    h.sp.onSpeech("One. Two.", ID);
    await h.startClip();
    await h.startLine("Two.");
    const turn = h.sp.breakOff();
    await h.finishClip();
    expect(await turn.held).toBe("held");

    const said = turn.say("First.", "ask_allow_interject");
    await h.startLine("First.");
    turn.release(() => "Resume?");
    await settle();

    const again = h.sp.breakOff();
    expect(again).toBe(turn);
    expect(again.held).toBe(turn.held);

    await h.finishClip();
    expect(await said).toBe("spoken");
    expect(h.bubbleCalls.filter((call) => call === "begin:aside:keep")).toEqual([]);

    const second = turn.say("Second.", "ask_allow_interject");
    await h.startLine("Second.");
    await h.finishClip();
    expect(await second).toBe("spoken");
    expect(h.bubbleCalls.filter((call) => call === "begin:aside:keep")).toHaveLength(1);
    // Still held: the sentence queued behind the break-off has not played.
    expect(h.sink.playing()).toBe(false);

    turn.release(() => "Where was I?");
    await h.startLine("Where was I?");
    await h.finishClip();
    await settle();

    expect(h.restores()).toBe(1);
    expect(h.bubbleCalls.filter((call) => call === "begin:aside:keep")).toHaveLength(2);
  });

  it("says one resume line when a card revives the break-off during it and leaves with no new line", async () => {
    const h = setup();
    h.sp.onSpeech("One. Two.", ID);
    await h.startClip();
    await h.startLine("Two.");
    const turn = h.sp.breakOff();
    await h.finishClip();
    expect(await turn.held).toBe("held");
    const said = turn.say("First.", "ask_allow_interject");
    await h.startLine("First.");
    await h.finishClip();
    expect(await said).toBe("spoken");

    turn.release(() => "Where was I?");
    await h.startLine("Where was I?");
    // A card arrives while the resume line plays, then leaves before she says anything.
    expect(h.sp.breakOff()).toBe(turn);
    let drawn = 0;
    turn.release(() => {
      drawn += 1;
      return "Anyway.";
    });
    await h.finishClip();
    await settle();

    expect([drawn, h.restores()]).toEqual([0, 1]);
  });

  it("drops the interrupted line's parked calls when the break-off has nothing left to say", async () => {
    const h = setup();
    h.sp.onSpeechDelta("One.", ID);
    h.sp.onSpeechDelta("\n", ID);
    await h.playClip();
    const turn = h.sp.breakOff();
    expect(await turn.held).toBe("held");

    const said = turn.say("Hold on.", "ask_allow_interject");
    await h.startLine("Hold on.");
    await h.finishClip();
    await said;

    // The reply ends with the pump idle while held: its end and boundary are surface calls parked behind the line.
    h.sp.onSpeechEnd();
    turn.release(() => "Resume?");
    await settle();

    const asideStart = h.bubbleCalls.indexOf("begin:aside:new");
    expect(h.bubbleCalls.slice(asideStart).filter((call) => call.startsWith("finish"))).toEqual([
      "finish:played",
    ]);
    expect(h.bubbleCalls.at(-1)).toBe("finish:played");
    expect(h.bubble.open).toBe(false);
  });

  it("runs one end when a break-off is released twice before its last line settles", async () => {
    const h = setup();
    h.sp.onSpeech("One. Two.", ID);
    await h.startClip();
    await h.startLine("Two.");
    const turn = h.sp.breakOff();
    await h.finishClip();
    expect(await turn.held).toBe("held");

    const said = turn.say("First.", "ask_allow_interject");
    await h.startLine("First.");
    turn.release(() => undefined);
    await settle();
    expect(h.sp.breakOff()).toBe(turn);
    turn.release(() => undefined);
    await settle();

    await h.finishClip();
    await settle();

    expect(await said).toBe("spoken");
    expect(h.restores()).toBe(1);
    // The queued sentence plays once the single end resumes the pump.
    expect(h.sink.playing()).toBe(true);
  });

  it("keeps a new utterance that arrived after a nothing-remains release", async () => {
    const h = setup();
    h.sp.onSpeech("One.", ID);
    await h.playClip();
    const turn = h.sp.breakOff();
    expect(await turn.held).toBe("held");

    vi.useFakeTimers();
    try {
      // 35 characters read at 15 a second: 2334 ms, above the 1500 ms floor.
      const said = turn.say("Before that, which one do you want?", "ask_allow_interject");
      await vi.advanceTimersByTimeAsync(0);
      h.synth.requests.find((request) => !request.settled)?.answer(true);
      await vi.advanceTimersByTimeAsync(100);

      turn.release(() => undefined);
      h.sp.onSpeechDelta("Next.", ID);
      h.sp.onSpeechDelta(" More.", ID);

      await vi.advanceTimersByTimeAsync(3000);
      expect(await said).toBe("spoken");
      // The end's terminal call and replay run after the line's run settles.
      await vi.advanceTimersByTimeAsync(0);

      const finishAt = h.bubbleCalls.findLastIndex((call) => call.startsWith("finish:"));
      expect(finishAt).toBeGreaterThan(-1);
      expect(h.bubbleCalls.slice(finishAt + 1)).toEqual(["begin", "push:Next."]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits to show a reply that arrives while held until the parked line is restored", async () => {
    const h = setup();
    h.sp.onSpeech("One. Two.", ID);
    await h.startClip();
    await h.startLine("Two.");
    const turn = h.sp.breakOff();
    await h.finishClip();
    await turn.held;

    const said = turn.say("잠깐만.", "ask_allow_interject");
    await h.startLine("잠깐만.");
    await h.finishClip();
    await said;

    h.sp.onSpeech("Next.", ID);
    expect(h.bubbleCalls).not.toContain("push:Next.");

    turn.release(() => undefined);
    await settle();
    expect(h.bubbleCalls.slice(-5)).toEqual([
      "restore",
      "begin",
      "push:Next.",
      "end",
      "playback:start",
    ]);
  });

  it("ends with no resume line and no restore when nothing is queued", async () => {
    const h = setup();
    h.sp.onSpeech("One.", ID);
    await h.startClip();
    const turn = h.sp.breakOff();
    await h.finishClip();
    expect(await turn.held).toBe("held");

    const said = turn.say("잠깐만.", "ask_allow_interject");
    await h.startLine("잠깐만.");
    await h.finishClip();
    await said;

    turn.release(() => "어디까지 말했더라?");
    await settle();

    expect(h.synth.texts()).toEqual(["One.", "잠깐만."]);
    expect(h.bubbleCalls).not.toContain("restore");
  });

  it("cuts the line and the hold on interrupt, and the next reply speaks freely", async () => {
    const h = setup();
    h.sp.onSpeech("One. Two.", ID);
    await h.startClip();
    await h.startLine("Two.");
    const turn = h.sp.breakOff();
    await h.finishClip();
    expect(await turn.held).toBe("held");

    const said = turn.say("잠깐만.", "ask_allow_interject");
    await h.startLine("잠깐만.");
    h.sp.interrupt();

    expect(await said).toBe("cut");
    await turn.cut;
    expect(h.sp.hasOutstandingSpeech()).toBe(false);

    h.sp.onSpeech("Next.", ID);
    await h.startLine("Next.");

    expect(h.sink.playing()).toBe(true);
    expect(h.bubbleCalls).not.toContain("restore");
  });

  it("ends a temporary line on a cut instead of leaving it deferred", async () => {
    const h = setup();
    h.sp.onSpeech("One.", ID);
    await h.startClip();
    const turn = h.sp.breakOff();
    await h.finishClip();
    expect(await turn.held).toBe("held");

    const said = turn.say("Hold on.", "ask_allow_interject");
    await h.startLine("Hold on.");
    await h.finishClip();
    expect(await said).toBe("spoken");
    // Only the break-off's terminal call may finish the line, and a cut is not one.
    expect(h.bubble.open).toBe(true);
    expect(h.bubbleCalls).not.toContain("finish:played");

    h.sp.interrupt();

    expect(h.bubble.open).toBe(false);
    expect(h.bubbleCalls).not.toContain("finish:played");
  });

  it("drops her queued reply's surface calls when a cut lands after the release", async () => {
    const h = setup();
    h.sp.onSpeech("One. Two.", ID);
    await h.startClip();
    await h.startLine("Two.");
    const turn = h.sp.breakOff();
    await h.finishClip();
    await turn.held;

    const said = turn.say("잠깐만.", "ask_allow_interject");
    await h.startLine("잠깐만.");
    await h.finishClip();
    await said;

    turn.release(() => "어디까지 말했더라?");
    h.sp.onSpeechDelta("Held reply.", ID);
    h.sp.interrupt();
    await settle();

    expect(h.bubbleCalls).not.toContain("push:Held reply.");
    expect(h.bubbleCalls).not.toContain("restore");
  });

  it("draws the resume line only when she will say it", async () => {
    const h = setup();
    h.sp.onSpeech("One.", ID);
    await h.startClip();
    const turn = h.sp.breakOff();
    await h.finishClip();
    expect(await turn.held).toBe("held");

    const said = turn.say("잠깐만.", "ask_allow_interject");
    await h.startLine("잠깐만.");
    await h.finishClip();
    await said;

    const drawn: string[] = [];
    turn.release(() => {
      drawn.push("resume");
      return "어디까지 말했더라?";
    });
    await settle();

    expect(drawn).toEqual([]);
    expect(h.synth.texts()).toEqual(["One.", "잠깐만."]);
  });

  it("cancels the break-off when released before the boundary", async () => {
    const h = setup();
    h.sp.onSpeech("One.", ID);
    await h.startClip();

    const turn = h.sp.breakOff();
    expect(h.sp.hasOutstandingSpeech()).toBe(true);
    turn.release(() => undefined);
    // The break is over (held settles "cut" below); the sentence playing is what is still owed.
    expect(h.sp.hasOutstandingSpeech()).toBe(true);
    expect(await turn.held).toBe("cut");
    expect(await turn.say("잠깐만.", "ask_allow_interject")).toBe("cut");

    await h.finishClip();
    await settle();

    expect(h.bubbleCalls).not.toContain("begin:aside:new");
    expect(h.synth.texts()).toEqual(["One."]);
    expect(h.sp.hasOutstandingSpeech()).toBe(false);
  });

  it("keeps an unvoiced line shown for its reading time before the next line may replace it", async () => {
    const h = setup();
    h.sp.onSpeech("One.", ID);
    await h.startClip();
    const turn = h.sp.breakOff();
    await h.finishClip();
    expect(await turn.held).toBe("held");

    vi.useFakeTimers();
    try {
      // 35 characters read at the bubble's 15 a second: 2334 ms, above the 1500 ms floor.
      const said = turn.say("Before that, which one do you want?", "ask_allow_interject");
      // The line's synth request leaves in a microtask.
      await vi.advanceTimersByTimeAsync(0);
      h.synth.requests.find((request) => !request.settled)?.answer(true);
      let spoken = false;
      void said.then(() => {
        spoken = true;
      });
      await vi.advanceTimersByTimeAsync(200);
      expect(spoken).toBe(false);

      await vi.advanceTimersByTimeAsync(1500);
      expect(spoken).toBe(false);

      await vi.advanceTimersByTimeAsync(1000);
      expect(spoken).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("createSpeechPlayback — backend utterance tracking", () => {
  it.each<[string, UtteranceIdentity]>([
    ["a user turn's identity", ID],
    [
      "a backend-minted id and the literal backend event name",
      { turn_id: "hermes-1", event_name: "backend" },
    ],
  ])("a reply reports %s once at its first delta and complete at its playback end", async (_label, identity) => {
    const h = setup();
    h.sp.onSpeechDelta("hel", identity);
    h.sp.onSpeechDelta("lo", identity);
    h.sp.onSpeechEnd();
    expect(h.utterances).toEqual([["start", identity]]);

    await h.playOut();

    expect(h.utterances).toEqual([
      ["start", identity],
      ["complete", undefined, identity],
    ]);
  });

  it.each([
    "interrupt",
    "abort",
  ] as const)("%s mid-reply reports it interrupted with what was heard, once", async (method) => {
    const h = setup();
    h.sp.onSpeechDelta("Heard this. Never heard this.", ID);
    await h.startClip();

    h.sp[method]();
    h.sp.interrupt();

    expect(h.utterances).toEqual([
      ["start", ID],
      ["interrupted", { spoken: "Heard this.", unspoken: "Never heard this." }, ID],
    ]);
  });

  it.each([
    "interrupt",
    "abort",
  ] as const)("%s reports the played reply cut, not the one queued behind it", async (method) => {
    const h = setup();
    const a = { turn_id: "7", event_name: "proactive.tap_bored" };
    const b = { turn_id: "8", event_name: "user.text_submitted" };
    h.sp.onSpeech("A.", a);
    h.sp.onSpeech("B.", b);
    await h.startClip();

    h.sp[method]();
    await h.playOut();

    expect(h.utterances).toEqual([
      ["start", a],
      ["start", b],
      ["interrupted", { spoken: "A.", unspoken: "B." }, a],
    ]);
  });

  it("queued replies each complete with their own identity at their own playback end", async () => {
    const h = setup();
    const a = { turn_id: "7", event_name: "proactive.tap_bored" };
    const b = { turn_id: "8", event_name: "user.text_submitted" };
    h.sp.onSpeech("A.", a);
    h.sp.onSpeech("B.", b);

    await h.playClip();
    expect(h.utterances).toEqual([
      ["start", a],
      ["start", b],
      ["complete", undefined, a],
    ]);

    await h.playClip();
    expect(h.utterances).toEqual([
      ["start", a],
      ["start", b],
      ["complete", undefined, a],
      ["complete", undefined, b],
    ]);
  });

  it("joins the held tail to the sentences the cut left unplayed, one space apart", async () => {
    const h = setup();
    h.sp.onSpeechDelta("One. Two. Three. tail", ID);
    await h.startClip();
    h.sp.interrupt();

    expect(h.utterances).toEqual([
      ["start", ID],
      ["interrupted", { spoken: "One.", unspoken: "Two. Three. tail" }, ID],
    ]);
  });

  it("counts the text a link cut holds as unspoken, its spacing untouched", async () => {
    const h = setup();
    h.sp.onSpeechDelta("Hi. Read [定義。見て](https://a.b/c).", ID);
    await h.startClip();
    h.sp.interrupt();

    expect(h.utterances).toEqual([
      ["start", ID],
      ["interrupted", { spoken: "Hi.", unspoken: "Read 定義。見て." }, ID],
    ]);
  });

  it.each([
    ["interrupt", (sp: SpeechPlayback) => sp.interrupt()],
    ["abort", (sp: SpeechPlayback) => sp.abort()],
  ] as const)("%s leaves a client line's held text out of the reply's report", async (_label, stop) => {
    const h = setup();
    h.sp.onSpeech("Backend says this.", ID);
    await h.startClip();
    // A client line carries no identity: the cast states the one runtime state the type forbids.
    h.sp.onSpeechDelta("Client phrase tail", undefined as unknown as UtteranceIdentity);
    stop(h.sp);

    expect(h.utterances).toEqual([
      ["start", ID],
      ["interrupted", { spoken: "Backend says this.", unspoken: "" }, ID],
    ]);
  });

  it("leaves a line that was never backend speech out of every report", async () => {
    const h = setup();
    h.sp.speakAside("잠깐만 기다려.", "first");
    h.sp.interrupt();

    expect(h.utterances).toEqual([]);
  });

  it("a barge-in interrupt ends the reply and leaves the muted remainder untracked", async () => {
    const h = setup();
    h.sp.onSpeechDelta("Hello. ", ID);
    h.sp.interrupt({ muteCurrentTurn: true });

    h.sp.onSpeechDelta("Still arriving.", ID);
    h.sp.onSpeechEnd();
    await h.playOut();

    expect(h.utterances).toEqual([
      ["start", ID],
      ["interrupted", { spoken: "", unspoken: "Hello." }, ID],
    ]);
  });

  it("a reply arriving after a barge-in reports start then interrupted, once", async () => {
    const h = setup();
    h.sp.interrupt({ muteCurrentTurn: true });
    h.sp.onSpeechDelta("The answer. ", ID);
    expect(h.utterances).toEqual([
      ["start", ID],
      ["interrupted", undefined, ID],
    ]);

    h.sp.onSpeechDelta("Keeps arriving.", ID);
    h.sp.onSpeechEnd();
    await h.playOut();

    expect(h.utterances).toEqual([
      ["start", ID],
      ["interrupted", undefined, ID],
    ]);
  });

  it("speakAside is untracked and does not take the reply's playback end", async () => {
    const h = setup();
    h.sp.speakAside("잠깐만", "first");
    await h.playOut();
    expect(h.utterances).toEqual([]);

    h.sp.speakAside("조금만 더", "first");
    h.sp.onSpeechDelta("답이야", ID);
    h.sp.onSpeechEnd();
    await h.playClip();
    expect(h.utterances).toEqual([["start", ID]]);

    await h.playClip();
    expect(h.utterances).toEqual([
      ["start", ID],
      ["complete", undefined, ID],
    ]);
  });

  it("abort behind an untracked aside still ends the reply once", () => {
    const h = setup();
    h.sp.speakAside("잠깐만", "first");
    h.sp.onSpeechDelta("답이야", ID);
    h.sp.onSpeechEnd();

    h.sp.abort();

    expect(h.utterances).toEqual([
      ["start", ID],
      ["interrupted", { spoken: "", unspoken: "답이야" }, ID],
    ]);
  });

  it("a routine pre-turn interrupt with nothing tracked reports nothing", () => {
    const h = setup();
    h.sp.interrupt();

    expect(h.utterances).toEqual([]);
  });

  it.each<[string, (h: Harness) => Promise<void>]>([
    [
      "has nothing to speak",
      async (h) => {
        h.sp.onSpeechDelta("✨", ID);
        h.sp.onSpeechEnd();
      },
    ],
    [
      "has its synth skipped",
      async (h) => {
        h.sp.onSpeech("Hi.", ID);
        await h.startClip(true);
      },
    ],
  ])("a reply that %s still ends complete", async (_label, run) => {
    const h = setup();
    await run(h);

    expect(h.utterances).toEqual([
      ["start", ID],
      ["complete", undefined, ID],
    ]);
  });
});

describe("speech display identity", () => {
  it.each<
    [
      string,
      (sp: SpeechPlayback) => void,
      (sp: SpeechPlayback) => void,
      { open: boolean; finished: boolean },
    ]
  >([
    ["complete", () => {}, (sp) => sp.onSpeechEnd(), { open: true, finished: false }],
    ["interrupt", () => {}, (sp) => sp.interrupt(), { open: false, finished: false }],
    ["abort", () => {}, (sp) => sp.abort(), { open: false, finished: false }],
    [
      "muted",
      (sp) => sp.interrupt({ muteCurrentTurn: true }),
      (sp) => sp.onSpeechEnd(),
      { open: false, finished: true },
    ],
  ])("keeps the reply identity through %s", (_label, before, ending, closed) => {
    const h = setup();
    before(h.sp);
    h.sp.onSpeechDelta("Hello.", ID);
    h.sp.onSpeechDelta("\n", ID);
    expect(h.bubble.identity).toEqual(ID);

    ending(h.sp);

    expect(h.bubble).toEqual({
      ...closed,
      text: "Hello.",
      ended: true,
      aside: false,
      began: ID,
      identity: ID,
    });
  });

  it("keeps client-side phrases unidentified", () => {
    const h = setup();
    h.sp.speakAside("Wait.", "first");

    expect(h.bubble).toEqual({
      open: true,
      text: "Wait.",
      ended: true,
      finished: false,
      aside: true,
      began: undefined,
      identity: undefined,
    });
  });
});

describe("createSpeechPlayback — cue-less speech protects an external clip", () => {
  it("leaves an external clip alone on a cue-less voiced sentence when speech owns no motion", async () => {
    const h = setup();
    h.sp.onSpeech("Hello.", ID);
    await h.playClip();

    expect(h.renderer.events).not.toContain("motion:idle");
  });

  it("leaves an external clip alone on a voiced cue that carries only an emotion", async () => {
    const h = setup();
    h.sp.setCue({ emotion_id: "curious" });
    h.sp.onSpeech("Hello.", ID);
    await h.startClip();

    expect(h.renderer.events).toEqual(["show:curious"]);
  });

  it("leaves an external clip alone on silentCue with only an emotion", () => {
    const h = setup();
    h.sp.silentCue({ emotion_id: "happy" });

    expect(h.renderer.events).not.toContain("motion:idle");
  });

  it("leaves an external clip alone on speakAside when speech owns no motion", async () => {
    const h = setup();
    h.sp.speakAside("Thinking...", "first");
    await h.startClip();

    expect(h.renderer.events).not.toContain("motion:idle");
  });
});

describe("createSpeechPlayback — a cue-less sentence leaves a motion playing", () => {
  it("leaves the clip an earlier cue of speech started playing to its end", async () => {
    const h = setup({ maxInflight: 2 });
    h.sp.setCue({ motion_id: "wave" });
    h.sp.onSpeech("First.", ID);
    h.sp.setCue(null);
    h.sp.onSpeech("Second.", ID);

    await h.startClip();
    await h.finishClip();
    await h.startClip();

    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: ["motion:wave"],
      motion: "wave",
    });
  });

  it("leaves a clip something else took after speech's cue", async () => {
    const h = setup({ maxInflight: 2 });
    h.sp.setCue({ motion_id: "wave" });
    h.sp.onSpeech("First.", ID);
    h.sp.setCue(null);
    h.sp.onSpeech("Second.", ID);

    await h.startClip();
    h.takeBody("happy");
    await h.finishClip();
    await h.startClip();

    expect(h.renderer.events).toEqual(["motion:wave", "motion:happy"]);
  });
});

describe("createSpeechPlayback — interrupt and abort return a cue's motion to idle", () => {
  it.each([
    "interrupt",
    "abort",
  ] as const)("%s releases the motion a cue started", async (method) => {
    const h = setup();
    h.sp.setCue({ motion_id: "wave" });
    h.sp.onSpeech("Hello.", ID);
    await h.startClip();

    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: ["motion:wave"],
      motion: "wave",
    });

    h.sp[method]();

    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: ["motion:wave", "motion:idle"],
      motion: "idle",
    });
  });
});

describe("createSpeechPlayback — a refused motion keeps the earlier claim", () => {
  it("returns the earlier cue's clip to idle on interrupt when a later motion is refused", async () => {
    const h = setup({ maxInflight: 2 });
    h.refuseMotion("missing");
    h.sp.setCue({ motion_id: "wave" });
    h.sp.onSpeech("First.", ID);
    h.sp.setCue({ motion_id: "missing" });
    h.sp.onSpeech("Second.", ID);

    await h.startClip();
    await h.finishClip();
    await h.startClip();

    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: ["motion:wave"],
      motion: "wave",
    });

    h.sp.interrupt();

    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: ["motion:wave", "motion:idle"],
      motion: "idle",
    });
  });
});

describe("createSpeechPlayback — onSpeaking", () => {
  const track = () => {
    const calls: boolean[] = [];
    return { calls, onSpeaking: (speaking: boolean) => calls.push(speaking) };
  };

  it("reports true when the first sentence's audio starts and false when her speech ends", async () => {
    const { calls, onSpeaking } = track();
    const h = setup({ onSpeaking });

    h.sp.onSpeech("Hello.", ID);
    await h.startClip();
    expect(calls).toEqual([true]);

    await h.finishClip();
    expect(calls).toEqual([true, false]);
  });

  it("reports nothing for a written line, then the voiced line's start and end", async () => {
    const { calls, onSpeaking } = track();
    const written: UtteranceIdentity = { turn_id: "9", event_name: "backend" };
    const h = setup({
      onSpeaking,
      isWritten: (identity) => identity?.turn_id === written.turn_id,
    });

    h.sp.onSpeech("Written.", written);
    await h.playOut();
    expect(calls).toEqual([]);

    h.sp.onSpeech("Spoken.", ID);
    await h.playClip();
    expect(calls).toEqual([true, false]);
  });

  it.each([
    ["a skipped synth", async (h: Harness) => h.startClip(true)],
    ["a failed synth", async (h: Harness) => h.startClip(false, true)],
  ])("reports nothing for %s, then the next line's start and end", async (_name, silence) => {
    const { calls, onSpeaking } = track();
    const h = setup({ onSpeaking });

    h.sp.onSpeech("Silent.", ID);
    await silence(h);
    expect(calls).toEqual([]);

    h.sp.onSpeech("Spoken.", ID);
    await h.playClip();
    expect(calls).toEqual([true, false]);
  });

  it("keeps speaking across a pause between streamed sentences and reports false when the line ends", async () => {
    const { calls, onSpeaking } = track();
    const h = setup({ maxInflight: 2, onSpeaking });

    h.sp.onSpeechDelta("First. Sec", ID);
    await h.startClip();
    await h.finishClip();
    expect(calls).toEqual([true]);

    h.sp.onSpeechDelta("ond.", ID);
    h.sp.onSpeechEnd();
    await h.startClip();
    await h.finishClip();
    expect(calls).toEqual([true, false]);
  });

  it("reports false when the reply ends during a break-off hold", async () => {
    const { calls, onSpeaking } = track();
    const h = setup({ onSpeaking });

    h.sp.onSpeechDelta("First.\n", ID);
    await h.startClip();
    await h.finishClip();
    expect(calls).toEqual([true]);

    const turn = h.sp.breakOff();
    await turn.held;
    h.sp.onSpeechEnd();
    turn.release(() => undefined);
    await settle();

    expect(calls).toEqual([true, false]);
  });

  it.each([
    "interrupt",
    "abort",
    "dispose",
  ] as const)("reports false when %s cuts her speech", async (method) => {
    const { calls, onSpeaking } = track();
    const h = setup({ onSpeaking });

    h.sp.onSpeech("Hello.", ID);
    await h.startClip();
    expect(calls).toEqual([true]);

    h.sp[method]();
    expect(calls).toEqual([true, false]);
  });
});

describe("createSpeechPlayback — a co-speech gesture", () => {
  const TALK = "talk";

  function gateSetup(gate: () => boolean) {
    return setup({ maxInflight: 2, canGesture: gate });
  }

  async function say(h: Harness, text: string, identity: UtteranceIdentity = ID) {
    h.sp.onSpeech(text, identity);
    await h.startClip();
    await h.finishClip();
  }

  it("plays the talk clip at a voiced backend sentence with no motion while the gate is open", async () => {
    const h = gateSetup(() => true);

    await say(h, "Hello.");

    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: [`motion:${TALK}`],
      motion: TALK,
    });
  });

  it("does not play a gesture on a sentence whose cue has a motion, and the next cue-less sentence plays it", async () => {
    const h = gateSetup(() => true);
    h.sp.setCue({ motion_id: "wave" });
    await say(h, "First.");
    await say(h, "Second.");

    expect(h.renderer.events).toEqual(["motion:wave", `motion:${TALK}`]);
  });

  it("does not play a gesture on an unvoiced sentence, and the next voiced sentence plays it", async () => {
    const h = gateSetup(() => true);
    h.sp.onSpeech("First.", ID);
    await h.startClip(true);

    await say(h, "Second.");

    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: [`motion:${TALK}`],
      motion: TALK,
    });
  });

  it("does not play a gesture while the motion is held, and plays it after the release", async () => {
    const h = gateSetup(() => true);
    h.sp.holdMotion(true);
    await say(h, "First.");
    h.sp.holdMotion(false);
    await say(h, "Second.");

    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: [`motion:${TALK}`],
      motion: TALK,
    });
  });

  it("does not play a gesture on a client phrase, and the next backend sentence plays it", async () => {
    const h = gateSetup(() => true);
    h.sp.speakAside("Wait.", "first");
    await h.startClip();
    await h.finishClip();

    await say(h, "Hello.");

    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: [`motion:${TALK}`],
      motion: TALK,
    });
  });

  it("does not play a gesture while the gate is shut, and plays it once the gate opens", async () => {
    let open = false;
    const h = gateSetup(() => open);
    await say(h, "First.");
    expect(h.renderer.events).toEqual([]);

    open = true;
    await say(h, "Second.");

    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: [`motion:${TALK}`],
      motion: TALK,
    });
  });

  it("lets a chosen motion replace a gesture and play to its end", async () => {
    const h = gateSetup(() => true);
    h.sp.onSpeech("First.", ID);
    h.sp.setCue({ motion_id: "dance" });
    h.sp.onSpeech("Second.", ID);
    await h.startClip();
    await h.finishClip();
    await h.startClip();

    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: [`motion:${TALK}`, "motion:dance"],
      motion: "dance",
    });
  });

  it("returns a gesture to idle on interrupt", async () => {
    const h = gateSetup(() => true);
    h.sp.onSpeech("Hello.", ID);
    await h.startClip();
    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: [`motion:${TALK}`],
      motion: TALK,
    });

    h.sp.interrupt();

    expect({ events: h.renderer.events, motion: h.renderer.motion }).toEqual({
      events: [`motion:${TALK}`, "motion:idle"],
      motion: "idle",
    });
  });
});

describe("createSpeechPlayback — reaction marks", () => {
  it("shows marks on emotion changes, resets on cue-less sentences, and skips duplicates and unmapped emotions", async () => {
    const h = setup({ maxInflight: 1 });
    h.sp.setCue({ emotion_id: "curious" });
    h.sp.onSpeech("First.", ID);
    await h.playClip();

    h.sp.setCue({ emotion_id: "curious" });
    h.sp.onSpeech("Second.", ID);
    await h.playClip();

    h.sp.setCue({ emotion_id: "happy" });
    h.sp.onSpeech("Third.", ID);
    await h.playClip();

    h.sp.setCue({ emotion_id: "curious" });
    h.sp.onSpeech("Fourth.", ID);
    await h.playClip();

    h.sp.setCue(null);
    h.sp.onSpeech("Fifth.", ID);
    await h.playClip();

    h.sp.setCue({ emotion_id: "curious" });
    h.sp.onSpeech("Sixth.", ID);
    await h.playClip();

    expect(h.renderer.marks).toEqual(["question", "question", "question"]);
  });

  it("shows sweat for sheepish motion only when the sentence has no emotion mark", async () => {
    const h = setup({ maxInflight: 1 });
    h.sp.setCue({ motion_id: "sheepish" });
    h.sp.onSpeech("Oops.", ID);
    await h.playClip();

    h.sp.setCue({ emotion_id: "embarrassed", motion_id: "sheepish" });
    h.sp.onSpeech("Sorry.", ID);
    await h.playClip();

    h.sp.setCue({ emotion_id: "happy", motion_id: "sheepish" });
    h.sp.onSpeech("All good.", ID);
    await h.playClip();

    // Untracked aside speech never emits marks.
    h.sp.setCue({ emotion_id: "angry" });
    h.sp.speakAside("Thinking...", "first");
    await h.playClip();

    expect(h.renderer.marks).toEqual(["sweat", "blush", "sweat"]);
  });

  it("resets reaction mark dedup at each playback boundary for queued replies", async () => {
    const h = setup({ maxInflight: 2 });
    h.sp.setCue({ emotion_id: "curious" });
    h.sp.onSpeech("Reply one.", { turn_id: "1", event_name: "user.text_submitted" });
    h.sp.setCue({ emotion_id: "curious" });
    h.sp.onSpeech("Reply two.", { turn_id: "2", event_name: "user.text_submitted" });

    await h.playClip();
    await h.playClip();

    expect(h.renderer.marks).toEqual(["question", "question"]);
  });
});

describe("createSpeechPlayback — startAside", () => {
  const VOICE = { tone: "soft" };

  it.each<{
    name: "played" | "silent" | "failed" | "cut";
    run: (h: Harness) => Promise<"played" | "silent" | "failed" | "cut">;
  }>([
    {
      name: "played",
      run: async (h) => {
        const line = h.sp.startAside("Hello.", {})!;
        await h.startClip();
        await h.finishClip();
        const result = await line.done;
        const stops = h.sink.state.stops;
        line.cancel();
        expect(h.sink.state.stops).toBe(stops);
        return result;
      },
    },
    {
      name: "silent",
      run: async (h) => {
        const line = h.sp.startAside("Hello.", {})!;
        await h.startClip(true);
        return line.done;
      },
    },
    {
      name: "failed",
      run: async (h) => {
        const line = h.sp.startAside("Hello.", {})!;
        await h.startClip(false, true);
        return line.done;
      },
    },
    {
      name: "cut",
      run: async (h) => {
        const line = h.sp.startAside("Hello.", {})!;
        await h.startClip();
        h.sp.interrupt();
        return line.done;
      },
    },
  ])("done settles $name", async ({ name, run }) => {
    const h = setup();
    expect(await run(h)).toBe(name);
    expect(h.synth.texts()).toEqual(["Hello."]);
  });

  it("returns null and touches nothing while another line is open", async () => {
    const h = setup({ maxInflight: 4 });
    h.sp.onSpeechDelta("Partial", ID);
    const pushes = h.pushes.length;
    const calls = h.bubbleCalls.length;

    const line = h.sp.startAside("Hello.", { face: "happy" });

    expect(line).toBeNull();
    expect(h.synth.texts()).toEqual([]);
    expect(h.pushes.length).toBe(pushes);
    expect(h.bubbleCalls.length).toBe(calls);
    h.sp.onSpeechEnd();
    await settle();
    expect(h.synth.texts()).toEqual(["Partial"]);
  });

  it("cancel returns nothing and done settles cut when the line leaves the pipeline", async () => {
    const h = setup({ stopDelays: true });
    const line = h.sp.startAside("Line.", { face: "happy" })!;
    await h.startLine("Line.");
    let settled = false;
    void line.done.then(() => {
      settled = true;
    });

    expect(line.cancel()).toBeUndefined();
    expect(h.renderer.events).toEqual(["show:happy", "release:happy"]);
    expect(line.cancel()).toBeUndefined();
    expect(h.sink.state.stops).toBe(1);
    await settle();
    expect(settled).toBe(false);

    await h.finishClip();
    await settle();
    expect(settled).toBe(true);
    expect(await line.done).toBe("cut");
  });

  it.each(["abort", "dispose"] as const)("done settles cut on %s", async (method) => {
    const h = setup();
    const line = h.sp.startAside("Hello.", {})!;
    await h.startClip();
    h.sp[method]();
    expect(await line.done).toBe("cut");
    expect(h.synth.texts()).toEqual(["Hello."]);
  });

  it("settles a written line silent without synthesizing or playing it", async () => {
    const h = setup();
    const line = h.sp.startAside("Hello.", { written: true })!;
    expect(h.bubbleCalls[0]).toBe("begin:aside:written");
    await settle();

    expect(h.synth.texts()).toEqual([]);
    expect(h.sink.state.plays).toBe(0);
    expect(await line.done).toBe("silent");
  });

  it("settles at its own playback end while a reply queued behind it still plays", async () => {
    const h = setup({ maxInflight: 4 });
    const line = h.sp.startAside("Line one. Line two.", {})!;
    let settled = false;
    void line.done.then(() => {
      settled = true;
    });
    h.sp.setCue({ emotion_id: "curious" });
    h.sp.onSpeech("Reply.", ID);

    h.synth.requests.find((request) => request.text === "Line one.")?.answer(false);
    await settle();
    h.synth.requests.find((request) => request.text === "Line two.")?.answer(false);
    await settle();
    await h.finishClip();
    await settle();
    expect(settled).toBe(false);

    await h.finishClip();
    await settle();
    expect(settled).toBe(true);
    expect(await line.done).toBe("played");
    expect(h.sink.state.plays).toBe(2);

    await h.startLine("Reply.");
    await h.finishClip();
    await settle();
    expect(h.sink.state.plays).toBe(3);
    expect(h.renderer.events).toEqual(["show:curious", "release:curious"]);
  });

  it("shows the face it was given in place of the kind's, with the voice it was given and never written only", async () => {
    const h = setup({
      isWritten: () => true,
      asideEmotion: () => "happy",
    });
    const line = h.sp.startAside("Hello.", { voice: VOICE, face: "curious" })!;
    expect(h.bubbleCalls[0]).toBe("begin:aside");
    await settle();
    expect(h.synth.requests.map((request) => [request.text, request.opts])).toEqual([
      ["Hello.", { voice: VOICE }],
    ]);
    expect(h.renderer.events).toEqual([]);

    await h.startLine("Hello.");
    expect(h.renderer.events).toEqual(["show:curious"]);
    await h.finishClip();
    expect(h.renderer.events).toEqual(["show:curious", "release:curious"]);
    expect(await line.done).toBe("played");
  });

  it("cancel gives the face back and the reply behind it keeps its own face and words", async () => {
    const h = setup({ maxInflight: 4 });
    const line = h.sp.startAside("Line.", { face: "happy" })!;
    h.sp.setCue({ emotion_id: "curious" });
    h.sp.onSpeech("Reply.", ID);

    h.synth.requests.find((request) => request.text === "Line.")?.answer(false);
    await settle();
    expect(h.renderer.events).toEqual(["show:happy"]);

    line.cancel();
    expect(h.renderer.events).toEqual(["show:happy", "release:happy"]);
    line.cancel();
    expect(await line.done).toBe("cut");
    expect(h.sink.state.stops).toBe(1);

    h.synth.requests.find((request) => request.text === "Reply.")?.answer(false);
    await settle();
    await h.finishClip();
    await settle();

    expect(h.renderer.events).toEqual([
      "show:happy",
      "release:happy",
      "show:curious",
      "release:curious",
    ]);
    expect(h.synth.texts()).toEqual(["Line.", "Reply."]);
    expect(h.pushes.map(([text]) => text).join("")).toContain("Reply.");
    expect(h.sink.state.plays).toBe(2);
  });
});
