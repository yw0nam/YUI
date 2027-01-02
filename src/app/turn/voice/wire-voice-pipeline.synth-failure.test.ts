/**
 * The pipeline-owned synth-failure listeners across the real speech path.
 *
 * Only the audio sink and fetch are faked, so the TTS_SKIP-versus-real-rejection decision in
 * tts-pipeline runs unmocked: a real rejection reaches the subscriber once, a silent skip never.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const state = { serverErrors: false };
  const sink = { play: vi.fn(async () => {}), stop: vi.fn() };
  const fetchImpl = vi.fn<typeof globalThis.fetch>(async (url) => {
    if (String(url).endsWith("/v1/audio/speech") && state.serverErrors) {
      return { ok: false, status: 500, json: async () => ({}) } as unknown as Response;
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

import { createTurnLog } from "../../../dispatcher/turn/turn";
import { type VoicePipeline, wireVoicePipeline } from "./wire-voice-pipeline";

const surfaces = {
  beginSpeech: vi.fn(),
  pushSpeech: vi.fn(),
  endSpeech: vi.fn(),
  finishSpeech: vi.fn(),
  restoreSpeech: vi.fn(),
  speechPlayback: vi.fn(),
};

const IDENTITY = { turn_id: "7", event_name: "user.text_submitted" };

// Yields the macrotask queue so a settled-but-not-yet-observed failure could still land.
async function drainTimers(cycles: number): Promise<void> {
  for (let i = 0; i < cycles; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

const wired: VoicePipeline[] = [];

function setup(over: { ttsEnabled?: () => boolean } = {}): VoicePipeline {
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
    getFillerConfig: () => ({
      gap_ms: 1_000,
      gap_jitter_ms: 0,
      max_repeats: 3,
      gap_growth: 1,
      long_wait_ms: 40000,
      pools: {},
    }),
    getTtsApiKey: vi.fn().mockResolvedValue(undefined),
    getSttApiKey: vi.fn().mockResolvedValue(undefined),
    ttsSettings: { get: () => ({ enabled: over.ttsEnabled?.() ?? true }) },
    oneVoiceSettings: { get: () => ({ enabled: false }) },
    lipsyncSettings: { get: () => ({ gain: 1 }) },
    fillerSettings: {
      get: () => ({
        enabled: true,
        language: "ja" as const,
        customPools: {},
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

describe("wireVoicePipeline synth-failure listeners", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mocks.fetchImpl);
  });

  afterEach(() => {
    for (const voice of wired.splice(0)) voice.dispose();
    mocks.state.serverErrors = false;
    vi.unstubAllGlobals();
  });

  it("a real synth rejection calls the subscribed listener once per failed sentence", async () => {
    const voice = setup();
    const cb = vi.fn();
    voice.onSynthFailure(cb);

    mocks.state.serverErrors = true;
    voice.turnOutput.speak("ちょっと待ってね。", IDENTITY);

    await vi.waitFor(() => expect(cb).toHaveBeenCalledTimes(1));
    await drainTimers(10);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("a filler phrase's real synth rejection never calls the subscribed listener", async () => {
    const voice = setup();
    const cb = vi.fn();
    voice.onSynthFailure(cb);

    mocks.state.serverErrors = true;
    voice.speechPlayback.speakAside("ちょっと待ってね。", "first");

    await vi.waitFor(() => expect(surfaces.finishSpeech).toHaveBeenCalledOnce());
    expect(mocks.fetchImpl).toHaveBeenCalledWith(
      "http://tts.test/v1/audio/speech",
      expect.anything(),
    );
    expect(cb).not.toHaveBeenCalled();
  });

  it("a TTS_SKIP rejection never calls the subscribed listener", async () => {
    const voice = setup({ ttsEnabled: () => false });
    const cb = vi.fn();
    voice.onSynthFailure(cb);

    voice.turnOutput.speak("ちょっと待ってね。", IDENTITY);

    // The skipped utterance still closes: onPlaybackEnd runs without ever failing a synth.
    await vi.waitFor(() => expect(surfaces.finishSpeech).toHaveBeenCalledOnce());
    expect(cb).not.toHaveBeenCalled();
  });

  it("unsubscribing stops later failures from reaching the listener", async () => {
    const voice = setup();
    const cb = vi.fn();
    const off = voice.onSynthFailure(cb);
    off();

    mocks.state.serverErrors = true;
    voice.turnOutput.speak("ちょっと待ってね。", IDENTITY);

    await vi.waitFor(() => expect(surfaces.finishSpeech).toHaveBeenCalledOnce());
    expect(cb).not.toHaveBeenCalled();
  });
});
