/**
 * Filler scheduling after a synth failure with audio already in the cache, across the real speech path.
 *
 * Only the audio sink and fetch are faked: the fetch starts healthy, warms the cache through the
 * production stripper/segmenter, then goes unreachable mid-session. The assertions count the synth
 * requests the wiring puts on the network and the buffers that still reach the sink afterwards.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const state = { serverDown: false };
  const sink = { play: vi.fn(async () => {}), stop: vi.fn() };
  const fetchImpl = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async (url) => {
    if (String(url).endsWith("/v1/audio/speech") && state.serverDown) {
      throw new TypeError("error sending request for url (http://tts.test/v1/audio/speech)");
    }
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      arrayBuffer: async () => new ArrayBuffer(4),
      json: async () => ({}),
    } as unknown as Response;
  });
  return {
    state,
    sink,
    fetchImpl,
    createWebAudioSink: vi.fn<
      typeof import("../../../io/voice/tts/audio-player").createWebAudioSink
    >(() => sink),
  };
});

vi.mock(
  "../../../io/voice/tts/audio-player",
  () =>
    ({ createWebAudioSink: mocks.createWebAudioSink }) satisfies Partial<
      typeof import("../../../io/voice/tts/audio-player")
    >,
);

import type { FillerConfig, FillerPool } from "../../../config/validators/filler";
import { createTurnLog } from "../../../dispatcher/turn/turn";
import { fillerPool } from "../../../io/voice/filler/filler-test-helpers";
import { type VoicePipeline, wireVoicePipeline } from "./wire-voice-pipeline";

const UNCACHED = "えーっと。";
const CACHED = "ちょっと待ってね。";
const TWO_SENTENCES = "うーん。ちょっと待ってね。";
// Strips to nothing, so it submits no sentence and can never be spoken from the cache.
const EMOJI_ONLY = "🤔🥺";

// Shared so a case can count the utterances the loop starts, audible or not.
const surfaces = {
  beginSpeech: vi.fn(),
  pushSpeech: vi.fn(),
  endSpeech: vi.fn(),
  finishSpeech: vi.fn(),
  restoreSpeech: vi.fn(),
  speechPlayback: vi.fn(),
};

function synthCalls(): number {
  return mocks.fetchImpl.mock.calls.filter(([url]) => String(url).endsWith("/v1/audio/speech"))
    .length;
}

function plays(): number {
  return mocks.sink.play.mock.calls.length;
}

// Yields the macrotask queue, which is where a gap-0 filler timer and its synth attempt land.
async function drainTimers(cycles: number): Promise<void> {
  for (let i = 0; i < cycles; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

const wired: VoicePipeline[] = [];

function setup(customPool: FillerPool, emotions?: FillerConfig["emotions"]): VoicePipeline {
  const voice = wireVoicePipeline({
    renderer: {
      setMouthOpen: vi.fn(),
      stopMouth: vi.fn(),
      showFace: vi.fn(() => ({ release: vi.fn(), releaseAfterHold: vi.fn() })),
      showFaceIfResting: vi.fn(() => ({ release: vi.fn(), releaseAfterHold: vi.fn() })),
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
    // gap 0 so every filler cycle lands on the next macrotask instead of a wall-clock wait.
    getFillerConfig: () => ({
      gap_ms: 0,
      gap_jitter_ms: 0,
      max_repeats: 1000,
      gap_growth: 1,
      long_wait_ms: 40000,
      emotions,
      pools: {},
    }),
    getTtsApiKey: vi.fn().mockResolvedValue(undefined),
    getSttApiKey: vi.fn().mockResolvedValue(undefined),
    ttsSettings: { get: () => ({ enabled: true }) },
    oneVoiceSettings: { get: () => ({ enabled: false }) },
    lipsyncSettings: { get: () => ({ gain: 1 }) },
    fillerSettings: {
      get: () => ({
        enabled: true,
        language: "ja" as const,
        customPools: { ja: customPool },
        customEmotions: {},
      }),
    },
    readingsSettings: { get: () => ({ text: "" }) },
    ttsParamsSettings: { get: () => ({}) },
    vadSettings: { get: () => ({ silenceMs: 1_500, bargeIn: false }) },
    speakerSelection: { getActive: () => ({ id: "speaker-a", ref_url: "/speaker-a.wav" }) },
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

// Speaks one whole filler line while the server is up, leaving its audio in the cache.
async function warm(voice: VoicePipeline, text: string, segments: number): Promise<void> {
  const before = plays();
  void voice.speechPlayback.speakAsideAndWait(text, "repeat");
  await vi.waitFor(() => expect(plays()).toBe(before + segments));
}

describe("filler scheduling after a synth failure with a warm cache", () => {
  beforeEach(() => {
    mocks.state.serverDown = false;
    vi.stubGlobal("fetch", mocks.fetchImpl);
  });

  afterEach(() => {
    for (const voice of wired.splice(0)) voice.dispose();
    mocks.state.serverDown = false;
    vi.unstubAllGlobals();
  });

  it("keeps playing cached filler for the rest of the window with no further synth attempts", async () => {
    const voice = setup(fillerPool({ first: [UNCACHED], repeat: [CACHED] }), { repeat: "sleepy" });

    await warm(voice, CACHED, 1);
    expect(synthCalls()).toBe(1);

    mocks.state.serverDown = true;
    voice.turnOutput.thinkingStart(1);

    // The first-pool phrase has no cached audio: one attempt, and it fails.
    await vi.waitFor(() => expect(synthCalls()).toBe(2));

    // The repeat pool is cached, so filler keeps speaking without touching the network.
    await vi.waitFor(() => expect(plays()).toBeGreaterThanOrEqual(4));
    await drainTimers(20);
    expect(synthCalls()).toBe(2);

    voice.turnOutput.thinkingEnd(1);
  });

  it("does not pick a phrase whose sentences are only partly cached", async () => {
    const voice = setup(fillerPool({ first: [UNCACHED], repeat: [TWO_SENTENCES] }));

    // Only the first of the two sentences gets audio.
    await warm(voice, "うーん。", 1);
    expect(synthCalls()).toBe(1);

    mocks.state.serverDown = true;
    voice.turnOutput.thinkingStart(1);

    await vi.waitFor(() => expect(synthCalls()).toBe(2));
    await drainTimers(30);

    // Picking the half-cached phrase would put its second sentence on the network.
    expect(synthCalls()).toBe(2);
    expect(plays()).toBe(1);

    voice.turnOutput.thinkingEnd(1);
  });

  it("does not pick a phrase that strips to no sentence", async () => {
    const voice = setup(fillerPool({ first: [UNCACHED], repeat: [EMOJI_ONLY] }));

    mocks.state.serverDown = true;
    voice.turnOutput.thinkingStart(1);

    await vi.waitFor(() => expect(synthCalls()).toBe(1));
    // The failed first phrase, and nothing after it: an emoji-only phrase has no cached audio to
    // fall back on, and speaking it would start a silent utterance every gap.
    const utterances = surfaces.beginSpeech.mock.calls.length;
    await drainTimers(30);

    expect(surfaces.beginSpeech.mock.calls.length).toBe(utterances);
    expect(plays()).toBe(0);

    voice.turnOutput.thinkingEnd(1);
  });
});
