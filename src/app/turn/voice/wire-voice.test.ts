import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const captured: { sttVad?: import("../../../io/voice/stt-vad").SttVadOptions } = {};
  const sink = { play: vi.fn(), stop: vi.fn() };
  const sttVad = {
    start: vi.fn(async () => undefined),
    stop: vi.fn(),
    dispose: vi.fn(async () => undefined),
  };
  return {
    captured,
    sink,
    sttVad,
    createWebAudioSink:
      vi.fn<typeof import("../../../io/voice/tts/audio-player").createWebAudioSink>(),
    createSttVad: vi.fn<typeof import("../../../io/voice/stt-vad").createSttVad>(),
  };
});

vi.mock(
  "../../../io/voice/tts/audio-player",
  () =>
    ({ createWebAudioSink: mocks.createWebAudioSink }) satisfies Partial<
      typeof import("../../../io/voice/tts/audio-player")
    >,
);
vi.mock(
  "../../../io/voice/stt-vad",
  () =>
    ({ createSttVad: mocks.createSttVad }) satisfies Partial<
      typeof import("../../../io/voice/stt-vad")
    >,
);

import { createTtsParamsSettings } from "../../../settings/voice/tts-params/tts-params-settings";
import { createVoiceInputStatus } from "../../../ui/chips/voice-input-status";
import { wireTurnVoice, wireVoiceInput } from "./wire-voice";

describe("wireVoiceInput", () => {
  // Real voiceInputStatus store for fidelity; fake engine + settings so we can assert lifecycle calls.
  const makeSttVad = () => ({
    start: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn(),
    dispose: vi.fn(),
  });
  const makePersistence = (on: boolean) => ({ get: () => on, set: vi.fn() });
  // start() runs fire-and-forget out of the subscribe/setStt callbacks — drain a microtask to observe it.
  const flush = (): Promise<void> => Promise.resolve();

  it("never captures or changes persisted intent when bound", async () => {
    const voiceInputStatus = createVoiceInputStatus();
    const stt = makeSttVad();
    const persistence = makePersistence(true);
    const input = wireVoiceInput({ voiceInputStatus, voicePersistence: persistence, bound: true });
    input.setStt(stt as never);
    voiceInputStatus.set("listening");
    await flush();
    expect(stt.start).not.toHaveBeenCalled();
    expect(persistence.set).not.toHaveBeenCalled();
    input.dispose();
  });
  it("auto-resumes on setStt when the persistence port says on", async () => {
    const voiceInputStatus = createVoiceInputStatus();
    const sttVad = makeSttVad();
    wireVoiceInput({ voiceInputStatus, voicePersistence: makePersistence(true) }).setStt(
      sttVad as never,
    );
    await flush();
    expect(sttVad.start).toHaveBeenCalledTimes(1);
  });

  it("starts on listening and stops on idle after the engine is bound", async () => {
    const voiceInputStatus = createVoiceInputStatus();
    const sttVad = makeSttVad();
    wireVoiceInput({ voiceInputStatus, voicePersistence: makePersistence(false) }).setStt(
      sttVad as never,
    );
    await flush();
    expect(sttVad.start).not.toHaveBeenCalled();
    voiceInputStatus.set("listening");
    await flush();
    expect(sttVad.start).toHaveBeenCalledTimes(1);
    voiceInputStatus.set("idle");
    expect(sttVad.stop).toHaveBeenCalledTimes(1);
  });

  it("defers a pre-bind listening request until setStt, then starts", async () => {
    const voiceInputStatus = createVoiceInputStatus();
    const sttVad = makeSttVad();
    const voiceInput = wireVoiceInput({
      voiceInputStatus,
      voicePersistence: makePersistence(false),
    });
    voiceInputStatus.set("listening");
    await flush();
    // No engine yet → start not called.
    expect(sttVad.start).not.toHaveBeenCalled();
    voiceInput.setStt(sttVad as never);
    await flush();
    // startRequested path resumes once bound.
    expect(sttVad.start).toHaveBeenCalledTimes(1);
  });

  it("persists on/off intent through the persistence port", () => {
    const voiceInputStatus = createVoiceInputStatus();
    const voicePersistence = makePersistence(false);
    wireVoiceInput({ voiceInputStatus, voicePersistence });
    voiceInputStatus.set("listening");
    expect(voicePersistence.set).toHaveBeenLastCalledWith(true);
    voiceInputStatus.set("idle");
    expect(voicePersistence.set).toHaveBeenLastCalledWith(false);
  });

  it("without a persistence port it neither resumes on setStt nor throws on a status change", async () => {
    const voiceInputStatus = createVoiceInputStatus();
    const sttVad = makeSttVad();
    const voiceInput = wireVoiceInput({ voiceInputStatus });
    voiceInput.setStt(sttVad as never);
    await flush();
    expect(sttVad.start).not.toHaveBeenCalled();

    voiceInputStatus.set("listening");
    await flush();
    expect(sttVad.start).toHaveBeenCalledTimes(1);
  });

  describe("voice host", () => {
    const bound = (
      voiceHost: { wanted(): boolean; onCaptureStarted(): void; onCaptureFailed(): void },
      sttVad = makeSttVad(),
    ) => {
      const voiceInputStatus = createVoiceInputStatus();
      const voiceInput = wireVoiceInput({ voiceInputStatus, voiceHost });
      voiceInput.setStt(sttVad as never);
      return { voiceInputStatus, sttVad };
    };
    const host = () => ({
      wanted: () => true,
      onCaptureStarted: vi.fn(),
      onCaptureFailed: vi.fn(),
    });

    it("reports a started capture once start() resolves", async () => {
      const h = host();
      const { voiceInputStatus } = bound(h);
      voiceInputStatus.set("listening");
      expect(h.onCaptureStarted).not.toHaveBeenCalled();
      await flush();
      await flush();
      expect(h.onCaptureStarted).toHaveBeenCalledTimes(1);
    });

    it("does not report a capture that failed to start", async () => {
      const h = host();
      const sttVad = makeSttVad();
      sttVad.start.mockRejectedValueOnce(new Error("mic_denied"));
      const { voiceInputStatus } = bound(h, sttVad);
      voiceInputStatus.set("listening");
      await flush();
      await flush();
      expect(h.onCaptureStarted).not.toHaveBeenCalled();
      expect(h.onCaptureFailed).toHaveBeenCalledTimes(1);
      expect(voiceInputStatus.get()).toMatchObject({ state: "error", detail: "mic_denied" });
    });

    it("does not report a capture that stop() cancelled before start() resolved", async () => {
      const h = host();
      let finish!: () => void;
      const sttVad = makeSttVad();
      sttVad.start.mockImplementationOnce(() => new Promise<void>((r) => (finish = r)));
      const { voiceInputStatus } = bound(h, sttVad);
      voiceInputStatus.set("listening");
      await flush();
      voiceInputStatus.set("idle");
      finish();
      await flush();
      await flush();
      expect(h.onCaptureStarted).not.toHaveBeenCalled();
    });
  });

  it("dispose unsubscribes from the status store and disposes the engine", async () => {
    const voiceInputStatus = createVoiceInputStatus();
    const sttVad = makeSttVad();
    const voiceInput = wireVoiceInput({
      voiceInputStatus,
      voicePersistence: makePersistence(false),
    });
    voiceInput.setStt(sttVad as never);
    await flush();
    voiceInput.dispose();
    expect(sttVad.dispose).toHaveBeenCalledTimes(1);
    sttVad.start.mockClear();
    voiceInputStatus.set("listening");
    await flush();
    expect(sttVad.start).not.toHaveBeenCalled();
  });
});

describe("wireTurnVoice", () => {
  const active: Array<() => void> = [];

  beforeEach(() => {
    mocks.captured.sttVad = undefined;
    mocks.sink.play.mockImplementation(async () => {});
    mocks.sink.stop.mockImplementation(() => {});
    mocks.createWebAudioSink.mockImplementation(() => mocks.sink);
    mocks.createSttVad.mockImplementation((options) => {
      mocks.captured.sttVad = options;
      return mocks.sttVad;
    });
  });

  afterEach(() => {
    for (const dispose of active.splice(0)) dispose();
  });

  const setup = (over: Partial<Parameters<typeof wireTurnVoice>[0]> = {}) => {
    const voiceInputStatus = createVoiceInputStatus();
    const submitVoice = vi.fn();
    const teardowns: Array<() => void> = [];
    const surfaces = {
      beginSpeech: vi.fn(),
      pushSpeech: vi.fn(),
      endSpeech: vi.fn(),
      finishSpeech: vi.fn(),
      restoreSpeech: vi.fn(),
      speechPlayback: vi.fn(),
      quoteUser: vi.fn(),
      quoteSignals: vi.fn(),
      quoteTrigger: vi.fn(),
      settleQuote: vi.fn(),
      clearQuote: vi.fn(),
      restoreInput: vi.fn(),
    };
    const renderer = {
      setMouthOpen: vi.fn(),
      stopMouth: vi.fn(),
      showFace: vi.fn(() => ({ release: vi.fn(), releaseAfterHold: vi.fn() })),
      showFaceBeneath: vi.fn(() => ({ release: vi.fn(), releaseAfterHold: vi.fn() })),
      playMotion: vi.fn(() => null),
      endStateMotion: vi.fn(),
      setAttentionPhase: vi.fn(),
    };
    const handle = wireTurnVoice({
      renderer: renderer as never,
      surfaces: surfaces as never,
      voiceInputStatus,
      ttsSettings: { get: () => ({ enabled: false }) },
      oneVoiceSettings: { get: () => ({ enabled: false }) },
      lipsyncSettings: { get: () => ({ gain: 1 }) },
      fillerSettings: {
        get: () => ({ enabled: false, language: "ja", customPools: {}, customEmotions: {} }),
      } as never,
      readingsSettings: { get: () => ({ text: "" }) } as never,
      ttsParamsSettings: createTtsParamsSettings(),
      vadSettings: { get: () => ({ silenceMs: 500, bargeIn: false }) } as never,
      speakerSelection: { getActive: () => ({ id: "voice", ref_url: "" }) } as never,
      getServerVoiceSchema: () => undefined,
      refreshVoiceList: async () => ({ kind: "skipped" }),
      checkTtsServer: async () => null,
      isWritten: () => false,
      getEndpoints: () => ({}) as never,
      getConfig: () =>
        ({
          filler: {
            gap_ms: 0,
            gap_jitter_ms: 0,
            max_repeats: 0,
            gap_growth: 1,
            long_wait_ms: 0,
            pools: {},
          },
        }) as never,
      getSecret: () => Promise.resolve(undefined),
      submitVoice,
      register: (teardown) => {
        teardowns.push(teardown);
      },
      ...over,
    });
    active.push(() => {
      for (const teardown of teardowns) teardown();
    });
    return { handle, voiceInputStatus, submitVoice, surfaces, renderer };
  };

  it("hands the voice host to the error dwell so a revert follows wanted()", () => {
    vi.useFakeTimers();
    try {
      const { handle, voiceInputStatus } = setup({
        voiceHost: { wanted: () => false, onCaptureStarted: vi.fn(), onCaptureFailed: vi.fn() },
      });
      handle.voiceErrorDwell.show("network_drop");
      expect(voiceInputStatus.get().state).toBe("error");

      vi.advanceTimersByTime(60_000);

      expect(voiceInputStatus.get().state).toBe("idle");
    } finally {
      vi.useRealTimers();
    }
  });

  it("setStrolling reaches the pipeline's stroll query", () => {
    const { handle, renderer } = setup();

    handle.voice.turnOutput.thinkingStart(1);
    expect(renderer.playMotion).toHaveBeenCalledWith({ id: "thinking", loop: true });
    handle.voice.turnOutput.thinkingEnd(1);

    renderer.playMotion.mockClear();
    handle.setStrolling({ isStrolling: () => true });
    handle.voice.turnOutput.thinkingStart(2);
    expect(renderer.playMotion).not.toHaveBeenCalled();
  });

  it("an utterance end reaches the previous-turn slot, then each listener until it unsubscribes", async () => {
    const { handle } = setup();
    const identity = { turn_id: "greeting:1", event_name: "greeting" };
    const seen: string[] = [];
    handle.previousTurn.subscribe(() => seen.push("slot"));
    const off = handle.voice.onUtteranceEnd((identity, ended) =>
      seen.push(`listener:${identity.turn_id}:${ended}`),
    );

    handle.voice.turnOutput.delta("hi", identity);
    handle.voice.turnOutput.interrupt();
    expect(seen).toEqual(["slot", "listener:greeting:1:interrupted"]);

    off();
    handle.voice.turnOutput.speak("hi", identity);
    await vi.waitFor(() =>
      expect(seen).toEqual(["slot", "listener:greeting:1:interrupted", "slot"]),
    );
  });

  it("an utterance start reaches the previous-turn slot and the quoted turn", async () => {
    const { handle, surfaces } = setup();
    const turn = handle.turnLog.begin({
      source: "user_input_source",
      event_name: "user.text_submitted",
      ts: 0,
      payload: { text: "hi" },
    });
    handle.quotedTurn.admitted(turn);

    const identity = { turn_id: String(turn.id), event_name: turn.trigger.event_name };
    handle.voice.turnOutput.speak("hi", identity);
    await vi.waitFor(() =>
      expect(handle.previousTurn.get()).toMatchObject({ ...identity, ended: "complete" }),
    );
    expect(surfaces.quoteUser).toHaveBeenCalledTimes(1);

    // The utterance start recorded this turn as client-started, so a later call failure leaves the record.
    handle.previousTurn.callFailed(turn, "network_drop");
    expect(handle.previousTurn.get()).toMatchObject({ ...identity, ended: "complete" });

    handle.quotedTurn.failed(turn);
    expect(surfaces.settleQuote).toHaveBeenCalledTimes(1);
    expect(surfaces.restoreInput).not.toHaveBeenCalled();
  });

  it("onVoiceSegment submits the text and notes the interaction once the source is set", async () => {
    const { handle, submitVoice } = setup();
    const noteInteraction = vi.fn();

    await handle.voice.createSttEngine();
    const sttOptions = mocks.captured.sttVad!;
    sttOptions.onVoiceSegment("hello");
    expect(submitVoice).toHaveBeenCalledWith("hello");

    handle.setProactiveSource({ noteInteraction });
    sttOptions.onVoiceSegment("again");
    expect(submitVoice).toHaveBeenLastCalledWith("again");
    expect(noteInteraction).toHaveBeenCalledTimes(1);
  });
});
