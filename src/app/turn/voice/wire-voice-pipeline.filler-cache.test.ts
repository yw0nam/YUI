/**
 * Filler-cache membership across the real speech path.
 *
 * Only the audio sink and fetch are faked here: the emoji stripper and the sentence segmenter that
 * sit between a pool phrase and its TTS submission are the production ones. A transform added to
 * the speech path therefore breaks this test instead of silently disabling the cache.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const sink = { play: vi.fn(async () => {}), stop: vi.fn() };
  const fetchImpl = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
    async () =>
      ({
        ok: true,
        status: 200,
        headers: new Headers(),
        arrayBuffer: async () => new ArrayBuffer(4),
        json: async () => ({}),
      }) as unknown as Response,
  );
  return {
    sink,
    fetchImpl,
    createWebAudioSink: vi.fn(() => sink),
  };
});

vi.mock("../../../io/voice/tts/audio-player", () => ({
  createWebAudioSink: mocks.createWebAudioSink,
}));

import type { FillerConfig, FillerPool, FillerTier } from "../../../config/validators/filler";
import type { ExpressArgs } from "../../../contract";
import { createTurnLog } from "../../../dispatcher/turn/turn";
import { fillerPool } from "../../../io/voice/filler/filler-test-helpers";
import type { SpeakerOption } from "../../../io/voice/voices/speaker-selection";
import { type VoicePipeline, wireVoicePipeline } from "./wire-voice-pipeline";

// The pipeline takes the global fetch in browser/vitest, so one stub covers the synth and the
// voice list alike.
beforeEach(() => {
  vi.stubGlobal("fetch", mocks.fetchImpl);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// Custom pool phrases as a user writes them: emoji around the text and a sentence break inside it.
const HESITATE = "🥺少し…⏸️考えさせて。";
const TWO_SENTENCES = "うーん🤔。ちょっと待ってね😒。";
const PHRASE_A = "えーっと。";
const PHRASE_A_EDITED = "えーっとね。";
const PHRASE_B = "ちょっと待ってね。";

const SPEAKER: SpeakerOption = { id: "speaker-a", ref_url: "/speaker-a.wav" };

function synthCalls(): number {
  return mocks.fetchImpl.mock.calls.filter(([url]) => String(url).endsWith("/v1/audio/speech"))
    .length;
}

function synthBodies(): Array<Record<string, unknown>> {
  return mocks.fetchImpl.mock.calls
    .filter(([url]) => String(url).endsWith("/v1/audio/speech"))
    .map(([, init]) => JSON.parse(init.body as string));
}

const surfaces = {
  beginSpeech: vi.fn(),
  pushSpeech: vi.fn(),
  endSpeech: vi.fn(),
  finishSpeech: vi.fn(),
  restoreSpeech: vi.fn(),
  speechPlayback: vi.fn(),
};

const readingListeners = new Set<(s: { text: string }) => void>();

// Disposed after every case, so a failed assertion can't leave the filler loop running into the next.
const wired: VoicePipeline[] = [];

function setup(
  customPool: FillerPool | (() => FillerPool),
  gapMs = 1_000,
  getSpeaker: () => SpeakerOption = () => SPEAKER,
  getReadings: () => string = () => "",
  getEmotions: () => FillerConfig["emotions"] = () => undefined,
): VoicePipeline {
  const pool = typeof customPool === "function" ? customPool : () => customPool;
  const voice = wireVoicePipeline({
    renderer: {
      setMouthOpen: vi.fn(),
      stopMouth: vi.fn(),
      showFace: vi.fn(() => ({ release: vi.fn(), releaseAfterHold: vi.fn() })),
      showFaceBeneath: vi.fn(() => ({ release: vi.fn(), releaseAfterHold: vi.fn() })),
      playMotion: vi.fn(() => null),
      endStateMotion: vi.fn(),
      setAttentionPhase: vi.fn(),
      showReactionMark: vi.fn(),
    },
    surfaces,
    turnLog: createTurnLog(),
    getEndpoints: () => ({
      chat_base_url: "http://chat.test/v1",
      stt_base_url: "http://stt.test/v1",
      tts_base_url: "http://tts.test",
    }),
    getFillerConfig: () => ({
      gap_ms: gapMs,
      gap_jitter_ms: 0,
      max_repeats: 1000,
      gap_growth: 1,
      long_wait_ms: 40000,
      ...(getEmotions() === undefined ? {} : { emotions: getEmotions() }),
      pools: {},
    }),
    getTtsApiKey: vi.fn().mockResolvedValue(undefined),
    getSttApiKey: vi.fn().mockResolvedValue(undefined),
    ttsSettings: { get: () => ({ enabled: true }) },
    oneVoiceSettings: { get: () => ({ enabled: false }) },
    lipsyncSettings: { get: () => ({ gain: 1 }) },
    fillerSettings: {
      get: () => ({ enabled: true, language: "ja" as const, customPools: { ja: pool() } }),
    },
    readingsSettings: {
      get: () => ({ text: getReadings() }),
      subscribe: (cb) => {
        readingListeners.add(cb);
        return () => readingListeners.delete(cb);
      },
    },
    ttsParamsSettings: { get: () => ({}) },
    vadSettings: { get: () => ({ silenceMs: 1_500, bargeIn: false }) },
    speakerSelection: { getActive: getSpeaker },
    getServerVoiceSchema: () => undefined,
    refreshVoiceList: async () => ({ kind: "skipped" }),
    checkTtsServer: async () => null,
    voiceInputStatus: {
      set: vi.fn(),
      get: () => ({ state: "idle" as const, detail: "", visible: false }),
      subscribe: vi.fn(() => () => {}),
    },
    onVoiceSegment: vi.fn(),
    onUtteranceStart: vi.fn(),
    onUtteranceEnd: vi.fn(),
    isDozing: () => false,
    isStrolling: () => false,
    isWritten: () => false,
  });
  wired.push(voice);
  return voice;
}

// Speaks one whole utterance and waits until every sentence it splits into has reached the sink.
async function speak(voice: VoicePipeline, text: string, segments: number): Promise<void> {
  const before = mocks.sink.play.mock.calls.length;
  voice.speechPlayback.onSpeech(text, { turn_id: "7", event_name: "user.text_submitted" });
  await vi.waitFor(() => expect(mocks.sink.play.mock.calls.length).toBe(before + segments));
}

// Speaks one whole filler line of a kind and waits until its playback ends.
async function speakFiller(voice: VoicePipeline, text: string, tier: FillerTier): Promise<void> {
  await voice.speechPlayback.speakAsideAndWait(text, tier);
}

describe("filler audio cache membership", () => {
  afterEach(() => {
    for (const voice of wired.splice(0)) voice.dispose();
  });

  it("caches a filler phrase whose emoji the speech path strips before submission", async () => {
    const voice = setup(fillerPool({ first: [HESITATE], repeat: [] }));

    await speakFiller(voice, HESITATE, "first");
    expect(synthCalls()).toBe(1);

    await speakFiller(voice, HESITATE, "first");
    expect(synthCalls()).toBe(1);
  });

  it("caches every sentence a filler phrase splits into", async () => {
    const voice = setup(fillerPool({ first: [], repeat: [TWO_SENTENCES] }));

    await speakFiller(voice, TWO_SENTENCES, "repeat");
    expect(synthCalls()).toBe(2);

    await speakFiller(voice, TWO_SENTENCES, "repeat");
    expect(synthCalls()).toBe(2);
  });

  it("keeps filler submissions cue-free when an express cue arrives during thinking", async () => {
    // gap 0 so the loop's repeat lands without waiting; the same phrase in both pools makes the
    // repeat the phrase already cached by the first utterance.
    const voice = setup(fillerPool({ first: [HESITATE], repeat: [HESITATE] }), 0);

    // The turn order the backend caller drives: interrupt, then thinking, then the express cue —
    // which can land before the first speech delta and must stay held until thinking ends.
    voice.turnOutput.interrupt();
    voice.turnOutput.thinkingStart(1);
    voice.turnOutput.cue({ emotion_id: "joy", voice: { style_caption: "cheerful" } });

    await vi.waitFor(() => expect(mocks.sink.play.mock.calls.length).toBeGreaterThanOrEqual(1));
    expect(synthCalls()).toBe(1);

    // A cue reaching the pipeline would prefix the tag onto the next filler submission, and the
    // cache would miss on text it never stored.
    await vi.waitFor(() => expect(mocks.sink.play.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(synthCalls()).toBe(1);

    voice.turnOutput.thinkingEnd(1);
  });

  it("still re-synthesizes a response sentence that is not in the pool", async () => {
    const voice = setup(fillerPool({ first: [HESITATE], repeat: [] }));

    await speak(voice, "今日はいい天気だね。", 1);
    await speak(voice, "今日はいい天気だね。", 1);
    expect(synthCalls()).toBe(2);
  });

  it("speaks a thinking line with the emotion of its kind and reuses its audio", async () => {
    const voice = setup(
      fillerPool({ first: ["うーん。"], repeat: [] }),
      1_000,
      () => SPEAKER,
      () => "",
      () => ({ first: "sleepy" }),
    );

    voice.turnOutput.thinkingStart(1);
    await vi.waitFor(() => expect(mocks.sink.play).toHaveBeenCalledTimes(1));
    expect(synthBodies()[0]?.input).toBe("<soft>[sleepy, groggy]うーん。</soft>");
    voice.turnOutput.thinkingEnd(1);

    voice.turnOutput.thinkingStart(2);
    await vi.waitFor(() => expect(mocks.sink.play).toHaveBeenCalledTimes(2));
    expect(synthCalls()).toBe(1);
    voice.turnOutput.thinkingEnd(2);
  });

  const FILLER_LINE = "うーん。";
  const BACKEND_CUES: Array<[string, ExpressArgs | undefined]> = [
    ["none", undefined],
    ["emotion_id", { emotion_id: "happy" }],
    ["voice", { voice: { tags: "cheerful, playful" } }],
    ["both", { emotion_id: "happy", voice: { tags: "cheerful, playful" } }],
  ];
  it.each(
    (
      [
        ["sleepy", { first: "sleepy" }],
        ["none", undefined],
      ] as const
    ).flatMap(([fillerEmotion, emotions]) =>
      BACKEND_CUES.map(([cueName, cue]) => [fillerEmotion, cueName, emotions, cue] as const),
    ),
  )("%s filler emotion, backend cue %s", async (_fillerEmotion, _cueName, emotions, cue) => {
    const voice = setup(
      fillerPool({ first: [FILLER_LINE], repeat: [] }),
      1_000,
      () => SPEAKER,
      () => "",
      () => emotions,
    );

    await speakFiller(voice, FILLER_LINE, "first");
    expect(synthBodies().map((body) => body.input)).toEqual([
      emotions === undefined ? FILLER_LINE : `<soft>[sleepy, groggy]${FILLER_LINE}</soft>`,
    ]);

    const before = synthCalls();
    if (cue !== undefined) voice.turnOutput.cue(cue);
    await speak(voice, FILLER_LINE, 1);
    expect(synthCalls()).toBe(before + 1);
    expect(synthBodies().at(-1)?.input).toBe(
      cue?.voice === undefined ? FILLER_LINE : `[cheerful, playful]${FILLER_LINE}`,
    );
  });
});

describe("filler audio cache invalidation", () => {
  afterEach(() => {
    for (const voice of wired.splice(0)) voice.dispose();
  });

  it("re-synthesizes only the phrase whose text was edited", async () => {
    let pool: FillerPool = fillerPool({ first: [PHRASE_A], repeat: [PHRASE_B] });
    const voice = setup(() => pool);

    await speakFiller(voice, PHRASE_A, "first");
    await speakFiller(voice, PHRASE_B, "repeat");
    expect(synthCalls()).toBe(2);

    pool = fillerPool({ first: [PHRASE_A_EDITED], repeat: [PHRASE_B] });

    // The untouched phrase keeps the audio it already has.
    await speakFiller(voice, PHRASE_B, "repeat");
    expect(synthCalls()).toBe(2);

    // Only the edited phrase is new to the cache.
    await speakFiller(voice, PHRASE_A_EDITED, "first");
    expect(synthCalls()).toBe(3);
  });

  it("re-synthesizes every phrase when the speaker revision changes", async () => {
    let revision = 1;
    const voice = setup(fillerPool({ first: [PHRASE_A], repeat: [PHRASE_B] }), 1_000, () => ({
      ...SPEAKER,
      revision,
    }));

    await speakFiller(voice, PHRASE_A, "first");
    await speakFiller(voice, PHRASE_B, "repeat");
    expect(synthCalls()).toBe(2);

    revision = 2;

    await speakFiller(voice, PHRASE_A, "first");
    await speakFiller(voice, PHRASE_B, "repeat");
    expect(synthCalls()).toBe(4);
  });

  it("evicts a phrase that leaves the pool", async () => {
    let pool: FillerPool = fillerPool({ first: [PHRASE_A], repeat: [PHRASE_B] });
    const voice = setup(() => pool);

    await speakFiller(voice, PHRASE_B, "repeat");
    expect(synthCalls()).toBe(1);

    // Out of the pool it is no longer cacheable text and goes straight to the provider.
    pool = fillerPool({ first: [PHRASE_A], repeat: [] });
    await speakFiller(voice, PHRASE_B, "repeat");
    expect(synthCalls()).toBe(2);

    // Re-added, it has no audio left to hit.
    pool = fillerPool({ first: [PHRASE_A], repeat: [PHRASE_B] });
    await speakFiller(voice, PHRASE_B, "repeat");
    expect(synthCalls()).toBe(3);

    await speakFiller(voice, PHRASE_B, "repeat");
    expect(synthCalls()).toBe(3);
  });

  it("re-synthesizes the lines of a kind whose emotion changed, and not another kind's", async () => {
    const pool = fillerPool({ first: [PHRASE_A], repeat: [PHRASE_B] });
    let emotions: FillerConfig["emotions"] = { first: "sleepy", repeat: "happy" };
    const voice = setup(
      () => pool,
      1_000,
      () => SPEAKER,
      () => "",
      () => emotions,
    );

    await speakFiller(voice, PHRASE_A, "first");
    await speakFiller(voice, PHRASE_B, "repeat");
    expect(synthCalls()).toBe(2);

    emotions = { first: "surprised", repeat: "happy" };

    await speakFiller(voice, PHRASE_A, "first");
    expect(synthCalls()).toBe(3);

    await speakFiller(voice, PHRASE_B, "repeat");
    expect(synthCalls()).toBe(3);
  });
});

describe("pronunciation list", () => {
  const READINGS = "秧秧=ヤンヤン";

  function synthInputs(): string[] {
    return mocks.fetchImpl.mock.calls
      .filter(([url]) => String(url).endsWith("/v1/audio/speech"))
      .map(([, init]) => JSON.parse(init.body as string).input);
  }

  afterEach(() => {
    for (const voice of wired.splice(0)) voice.dispose();
  });

  it("sends the reading to the TTS service and the original text to the bubble", async () => {
    const voice = setup(
      fillerPool(),
      1_000,
      () => SPEAKER,
      () => READINGS,
    );

    await speak(voice, "秧秧、おはよう。", 1);

    expect(synthInputs()).toEqual(["ヤンヤン、おはよう。"]);
    expect(surfaces.pushSpeech).toHaveBeenCalledWith(
      "秧秧、おはよう。",
      {
        turn_id: "7",
        event_name: "user.text_submitted",
      },
      0,
    );
  });

  it("reads a prewarmed failure line through the dictionary", async () => {
    setup(
      fillerPool({ timeout: ["秧秧、ごめんね。"] }),
      1_000,
      () => SPEAKER,
      () => READINGS,
    );

    await vi.waitFor(() => expect(synthInputs()).toEqual(["ヤンヤン、ごめんね。"]));
  });

  it("applies an edit to the next request and stales the cached filler audio", async () => {
    let readings = READINGS;
    const voice = setup(
      fillerPool({ first: ["秧秧、待ってね。"] }),
      1_000,
      () => SPEAKER,
      () => readings,
    );

    await speakFiller(voice, "秧秧、待ってね。", "first");
    readings = "秧秧=ヨウヨウ";
    await speakFiller(voice, "秧秧、待ってね。", "first");

    expect(synthInputs()).toEqual(["ヤンヤン、待ってね。", "ヨウヨウ、待ってね。"]);
  });

  it("prewarms a failure line again with the new reading after an edit", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      let readings = READINGS;
      setup(
        fillerPool({ timeout: ["秧秧、ごめんね。"] }),
        1_000,
        () => SPEAKER,
        () => readings,
      );
      await vi.waitFor(() => expect(synthInputs()).toEqual(["ヤンヤン、ごめんね。"]));

      readings = "秧秧=ヨウヨウ";
      for (const notify of readingListeners) notify({ text: readings });
      await vi.advanceTimersByTimeAsync(2_000);

      await vi.waitFor(() =>
        expect(synthInputs()).toEqual(["ヤンヤン、ごめんね。", "ヨウヨウ、ごめんね。"]),
      );
    } finally {
      vi.useRealTimers();
      readingListeners.clear();
    }
  });
});
