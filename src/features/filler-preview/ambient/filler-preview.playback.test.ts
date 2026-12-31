/** Tests for the Try preview over the real speech playback: replacing a sounding or gated line, and an open reply. */

import { describe, expect, it, vi } from "vitest";
import type { UtteranceIdentity } from "../../../contract";
import type { FillerPreviewEnded } from "../../../io/bridge/settings-bridge";
import { fakeLocks } from "../../../io/locks/fake-lock-manager";
import type { AudioSink } from "../../../io/voice/tts/audio-player";
import { createSpeechPlayback } from "../../../io/voice/tts/speech-playback";
import { createVoiceGate, type VoiceGate } from "../../../io/voice/tts/voice-gate";
import type { Logger } from "../../../logger";
import { createFillerPreview } from "./filler-preview";

const ID: UtteranceIdentity = { turn_id: "7", event_name: "user.text_submitted" };
const QUIET: Logger = { debug() {}, info() {}, warn() {}, error() {} };
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function playbackPreview(opts: { gate?: VoiceGate } = {}) {
  const answers: FillerPreviewEnded[] = [];
  const synthTexts: string[] = [];
  const synth = (text: string) => {
    synthTexts.push(text);
    return Promise.resolve(new ArrayBuffer(1));
  };
  let finishCurrent: (() => void) | null = null;
  let plays = 0;
  const finishClip = (): void => {
    const finish = finishCurrent;
    finishCurrent = null;
    finish?.();
  };
  const sink: AudioSink = {
    play(_wav, _onAmplitude, onStart) {
      plays++;
      onStart?.(1000);
      return new Promise<void>((resolve) => {
        finishCurrent = resolve;
      });
    },
    stop: finishClip,
  };
  const lease = () => ({ release() {}, releaseAfterHold() {} });
  const sp = createSpeechPlayback({
    renderer: {
      setMouthOpen() {},
      stopMouth() {},
      showFace: lease,
      showFaceIfResting: () => null,
      playMotion: () => null,
    },
    surfaces: {
      beginSpeech() {},
      pushSpeech() {},
      endSpeech() {},
      finishSpeech() {},
      speechPlayback() {},
      restoreSpeech() {},
    },
    pipeline: { synth, sink, logger: QUIET, ...(opts.gate ? { gate: opts.gate } : {}) },
  });
  const preview = createFillerPreview({
    speech: sp,
    voice: {
      voiceForEmotion: () => undefined,
      voiceStatus: () => "on",
      reconnectTts: async () => true,
    },
    voiceOutput: { get: () => ({ enabled: true }), subscribe: () => () => {} },
    isAway: () => false,
    availability: { isConversationFree: () => !sp.hasOutstandingSpeech() },
    renderer: { showFaceIfResting: () => null },
    onReceived: () => {},
    onEnded: (ended) => answers.push(ended),
  });
  return {
    preview,
    sp,
    answers,
    synthTexts,
    isPlaying: () => finishCurrent !== null,
    plays: () => plays,
    finishClip,
    flush: async () => {
      await settle();
      await settle();
    },
  };
}

describe("createFillerPreview over speech playback", () => {
  it("keeps a Try written only and answers off when voiceOn is false even while her voice reads on", async () => {
    const h = playbackPreview();
    h.preview.request({ id: "a", text: "Line.", emotion: null, voiceOn: false });
    await h.flush();

    expect(h.synthTexts).toEqual([]);
    expect(h.answers).toEqual([{ id: "a", result: "off" }]);
  });

  it("says another Try whole when it replaces a line that still sounds", async () => {
    const h = playbackPreview();
    h.preview.request({ id: "a", text: "First.", emotion: null, voiceOn: true });
    await h.flush();
    expect([h.isPlaying(), h.synthTexts]).toEqual([true, ["First."]]);

    h.preview.request({ id: "b", text: "Second.", emotion: null, voiceOn: true });
    await h.flush();
    expect(h.answers).toEqual([{ id: "a", result: "cut" }]);
    expect([h.isPlaying(), h.synthTexts]).toEqual([true, ["First.", "Second."]]);

    h.finishClip();
    await h.flush();
    expect(h.answers).toEqual([
      { id: "a", result: "cut" },
      { id: "b", result: "spoken" },
    ]);
    expect(h.plays()).toBe(2);
  });

  it("says another Try whole when the replaced line waits for a gate another window holds", async () => {
    const { locks } = fakeLocks();
    const holder = createVoiceGate({ enabled: () => true, locks });
    const gate = createVoiceGate({ enabled: () => true, locks });
    await holder.acquire(new AbortController().signal);
    const h = playbackPreview({ gate });

    h.preview.request({ id: "a", text: "First.", emotion: null, voiceOn: true });
    await h.flush();
    expect([h.isPlaying(), h.answers]).toEqual([false, []]);

    h.preview.request({ id: "b", text: "Second.", emotion: null, voiceOn: true });
    await h.flush();
    expect(h.answers).toEqual([{ id: "a", result: "cut" }]);
    expect(h.isPlaying()).toBe(false);

    holder.release();
    await h.flush();
    expect([h.isPlaying(), h.synthTexts]).toEqual([true, ["First.", "Second."]]);

    h.finishClip();
    await h.flush();
    expect(h.answers).toEqual([
      { id: "a", result: "cut" },
      { id: "b", result: "spoken" },
    ]);
    expect(h.plays()).toBe(1);
  });

  it("says a Try whole right after stop", async () => {
    const h = playbackPreview();
    h.preview.request({ id: "a", text: "First.", emotion: null, voiceOn: true });
    await h.flush();
    expect(h.isPlaying()).toBe(true);

    h.preview.stop("a");
    expect(h.answers).toEqual([{ id: "a", result: "cut" }]);
    h.preview.request({ id: "b", text: "Second.", emotion: null, voiceOn: true });
    await h.flush();
    expect([h.isPlaying(), h.synthTexts]).toEqual([true, ["First.", "Second."]]);

    h.finishClip();
    await h.flush();
    expect(h.answers).toEqual([
      { id: "a", result: "cut" },
      { id: "b", result: "spoken" },
    ]);
  });

  it("answers busy after the wait when a cancelled line is parked by an Ask, and nothing is said when it ends", async () => {
    const h = playbackPreview();
    h.preview.request({ id: "a", text: "First.", emotion: null, voiceOn: true });
    await h.flush();
    expect(h.isPlaying()).toBe(true);

    const turn = h.sp.breakOff();
    h.preview.stop("a");
    expect(await turn.held).toBe("held");
    expect(h.answers).toEqual([{ id: "a", result: "cut" }]);

    vi.useFakeTimers();
    try {
      h.preview.request({ id: "b", text: "Second.", emotion: null, voiceOn: true });
      await vi.advanceTimersByTimeAsync(999);
      expect(h.answers).toEqual([{ id: "a", result: "cut" }]);
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(h.answers).toEqual([
        { id: "a", result: "cut" },
        { id: "b", result: "busy" },
      ]);

      turn.release(() => undefined);
      await vi.advanceTimersByTimeAsync(0);
      expect(h.synthTexts).toEqual(["First."]);
      expect(h.isPlaying()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers busy while the reply has text but no whole sentence yet", async () => {
    const h = playbackPreview();
    h.sp.onSpeechDelta("Partial", ID);
    h.preview.request({ id: "a", text: "Line.", emotion: null, voiceOn: true });
    await h.flush();
    expect(h.answers).toEqual([{ id: "a", result: "busy" }]);
    expect(h.synthTexts).toEqual([]);

    h.sp.onSpeechEnd();
    await h.flush();
    expect(h.synthTexts).toEqual(["Partial"]);
  });
});
