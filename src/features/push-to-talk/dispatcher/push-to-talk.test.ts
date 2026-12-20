import { describe, expect, it, vi } from "vitest";
import type { EndpointsConfig } from "../../../contract";
import { type CapturedAudio, createPushToTalk, type PushToTalkDeps } from "./push-to-talk";

const ENDPOINTS: EndpointsConfig = {
  chat_base_url: "http://chat.test/v1",
  stt_base_url: "http://stt.test/v1",
  tts_base_url: "http://tts.test",
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function captured(ms: number, sampleRate = 16000): CapturedAudio {
  return {
    samples: new Float32Array(Math.round((ms * sampleRate) / 1000)).fill(0.25),
    sampleRate,
  };
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function setup(
  over: {
    openMic?: boolean;
    endpoints?: EndpointsConfig;
    getStream?: (stream: MediaStream) => Promise<MediaStream>;
    audio?: CapturedAudio;
    transcribe?: (audio: CapturedAudio) => Promise<string | null>;
  } = {},
) {
  const calls: string[] = [];
  const track = { stop: vi.fn(() => void calls.push("track.stop")) };
  const stream = { getTracks: () => [track] } as unknown as MediaStream;
  let openMic = over.openMic ?? false;
  const audio = over.audio ?? captured(250);
  const captureStop = vi.fn(() => {
    calls.push("capture.stop");
    return audio;
  });
  const captureReady = vi.fn(async () => {});
  const captureOpen = vi.fn(() => ({ ready: captureReady, stop: captureStop }));
  const transcribe = vi.fn(async (audio: CapturedAudio) => {
    calls.push("transcribe");
    return over.transcribe ? over.transcribe(audio) : "hello";
  });
  const submit = vi.fn((text: string) => void calls.push(`submit:${text}`));
  const bargeIn = vi.fn(() => void calls.push("bargeIn"));
  const onMicError = vi.fn((code: string) => void calls.push(`mic:${code}`));
  const onTranscribeFailed = vi.fn();
  const deps: PushToTalkDeps = {
    getEndpoints: () => over.endpoints ?? ENDPOINTS,
    openMicActive: () => openMic,
    getStream: vi.fn(() => (over.getStream ? over.getStream(stream) : Promise.resolve(stream))),
    stopTracks: vi.fn((s: MediaStream) => {
      for (const t of s.getTracks()) t.stop();
    }),
    openCapture: captureOpen,
    transcribe,
    submit,
    bargeIn,
    onMicError,
    onTranscribeFailed,
  };
  const ptt = createPushToTalk(deps);
  const held: boolean[] = [];
  ptt.onHeld((value) => held.push(value));
  return {
    ptt,
    deps,
    calls,
    held,
    stream,
    audio,
    track,
    captureOpen,
    captureReady,
    captureStop,
    transcribe,
    submit,
    bargeIn,
    onMicError,
    onTranscribeFailed,
    setOpenMic: (next: boolean) => {
      openMic = next;
    },
  };
}

describe("createPushToTalk", () => {
  it("records while held and submits the transcript on release, dropping listening before STT finishes", async () => {
    const transcript = deferred<string | null>();
    const s = setup({ transcribe: () => transcript.promise });

    s.ptt.press();
    await flush();
    expect(s.ptt.state()).toBe("recording");
    expect(s.held).toEqual([true]);

    s.ptt.release();
    expect(s.ptt.state()).toBe("idle");
    expect(s.captureStop).toHaveBeenCalledOnce();
    expect(s.transcribe).toHaveBeenCalledExactlyOnceWith(s.audio);
    expect(s.held).toEqual([true, false]);
    expect(s.submit).not.toHaveBeenCalled();

    transcript.resolve("hello");
    await flush();

    expect(s.submit).toHaveBeenCalledExactlyOnceWith("hello");
    expect(s.calls).toEqual(["bargeIn", "capture.stop", "transcribe", "submit:hello"]);
  });

  it.each([
    ["too short", captured(100)],
    ["empty", { samples: new Float32Array(0), sampleRate: 16000 }],
  ])("cancels a hold with %s captured audio and posts no STT request", async (_name, audio) => {
    const s = setup({ audio });

    s.ptt.press();
    await flush();
    s.ptt.release();
    await flush();

    expect(s.captureStop).toHaveBeenCalledOnce();
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.submit).not.toHaveBeenCalled();
    expect(s.held).toEqual([true, false]);
  });

  it("stops the stream with no STT request when released before getUserMedia resolves", async () => {
    const pending = deferred<MediaStream>();
    const s = setup({ getStream: () => pending.promise });

    s.ptt.press();
    expect(s.held).toEqual([true]);
    s.ptt.release();
    expect(s.held).toEqual([true, false]);
    expect(s.ptt.state()).toBe("idle");

    pending.resolve(s.stream);
    await flush();

    expect(s.track.stop).toHaveBeenCalledOnce();
    expect(s.captureOpen).not.toHaveBeenCalled();
    expect(s.captureStop).not.toHaveBeenCalled();
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.submit).not.toHaveBeenCalled();
  });

  it.each([
    ["NotAllowedError", "mic_denied"],
    ["NotFoundError", "no_mic"],
    ["NotReadableError", "mic_unavailable"],
  ])("reports %s as %s and sends no STT request", async (name, code) => {
    const s = setup({
      getStream: () => Promise.reject(new DOMException("blocked", name)),
    });

    s.ptt.press();
    await flush();

    expect(s.onMicError).toHaveBeenCalledExactlyOnceWith(code);
    expect(s.held).toEqual([true, false]);
    expect(s.ptt.state()).toBe("idle");
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.submit).not.toHaveBeenCalled();
  });

  it("ignores a repeated Pressed while a hold exists", async () => {
    const s = setup();

    s.ptt.press();
    await flush();
    s.ptt.press();

    expect(s.deps.getStream).toHaveBeenCalledOnce();
    expect(s.bargeIn).toHaveBeenCalledOnce();
    expect(s.held).toEqual([true]);

    s.ptt.release();
    await flush();

    expect(s.transcribe).toHaveBeenCalledOnce();
    expect(s.submit).toHaveBeenCalledExactlyOnceWith("hello");
  });

  it("ignores Released with no hold", async () => {
    const s = setup();

    s.ptt.release();
    await flush();

    expect(s.calls).toEqual([]);
    expect(s.held).toEqual([]);
  });

  it("yields to an active open mic: barges in and holds listening without opening a second mic", async () => {
    const s = setup({ openMic: true });

    s.ptt.press();
    expect(s.bargeIn).toHaveBeenCalledOnce();
    expect(s.held).toEqual([true]);
    expect(s.deps.getStream).not.toHaveBeenCalled();
    expect(s.captureOpen).not.toHaveBeenCalled();

    s.ptt.release();
    await flush();

    expect(s.held).toEqual([true, false]);
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.submit).not.toHaveBeenCalled();
  });

  it("cancels with no STT request when an open mic turns on mid-hold", async () => {
    const s = setup();

    s.ptt.press();
    await flush();
    s.setOpenMic(true);
    s.ptt.release();
    await flush();

    expect(s.captureStop).toHaveBeenCalledOnce();
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.submit).not.toHaveBeenCalled();
    expect(s.held).toEqual([true, false]);
  });

  it("auto-submits at the hold cap and ignores a late Released", async () => {
    vi.useFakeTimers();
    try {
      const s = setup();

      s.ptt.press();
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(59_999);
      expect(s.transcribe).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(s.captureStop).toHaveBeenCalledOnce();
      expect(s.transcribe).toHaveBeenCalledOnce();
      expect(s.submit).toHaveBeenCalledExactlyOnceWith("hello");
      expect(s.held).toEqual([true, false]);

      s.ptt.release();
      await vi.advanceTimersByTimeAsync(0);
      expect(s.transcribe).toHaveBeenCalledOnce();
      expect(s.submit).toHaveBeenCalledOnce();
      expect(s.held).toEqual([true, false]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does nothing when stt_base_url is unset", () => {
    const s = setup({
      endpoints: { chat_base_url: "http://chat.test/v1", stt_base_url: "", tts_base_url: "" },
    });

    s.ptt.press();
    s.ptt.release();

    expect(s.bargeIn).not.toHaveBeenCalled();
    expect(s.held).toEqual([]);
    expect(s.deps.getStream).not.toHaveBeenCalled();
    expect(s.transcribe).not.toHaveBeenCalled();
  });

  it("submits both transcripts when a second hold starts while the first transcription is pending", async () => {
    const first = deferred<string | null>();
    const second = deferred<string | null>();
    let calls = 0;
    const s = setup({ transcribe: () => (calls++ === 0 ? first.promise : second.promise) });

    s.ptt.press();
    await flush();
    s.ptt.release();
    await flush();
    expect(s.transcribe).toHaveBeenCalledTimes(1);

    s.ptt.press();
    await flush();
    s.ptt.release();
    await flush();
    expect(s.transcribe).toHaveBeenCalledTimes(2);

    first.resolve("first words");
    await flush();
    expect(s.submit).toHaveBeenCalledExactlyOnceWith("first words");

    second.resolve("second words");
    await flush();
    expect(s.submit.mock.calls).toEqual([["first words"], ["second words"]]);
  });

  it("cancel() stops capture and drops the hold with no STT request", async () => {
    const s = setup();

    s.ptt.press();
    await flush();
    s.ptt.cancel();

    expect(s.captureStop).toHaveBeenCalledOnce();
    expect(s.ptt.state()).toBe("idle");
    expect(s.held).toEqual([true, false]);
    s.ptt.release();
    await flush();
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.submit).not.toHaveBeenCalled();
  });

  it("dispose() while arming stops the stream once it resolves and posts nothing", async () => {
    const pending = deferred<MediaStream>();
    const s = setup({ getStream: () => pending.promise });

    s.ptt.press();
    s.ptt.dispose();
    expect(s.held).toEqual([true, false]);

    pending.resolve(s.stream);
    await flush();

    expect(s.track.stop).toHaveBeenCalledOnce();
    expect(s.captureOpen).not.toHaveBeenCalled();
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.submit).not.toHaveBeenCalled();
  });

  it("dispose() while recording stops capture and drops the hold", async () => {
    const s = setup();

    s.ptt.press();
    await flush();
    s.ptt.dispose();

    expect(s.captureStop).toHaveBeenCalledOnce();
    expect(s.held).toEqual([true, false]);
    s.ptt.release();
    await flush();
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.submit).not.toHaveBeenCalled();
  });

  it("dispose() drops an in-flight transcription", async () => {
    const transcript = deferred<string | null>();
    const s = setup({ transcribe: () => transcript.promise });

    s.ptt.press();
    await flush();
    s.ptt.release();
    await flush();
    expect(s.transcribe).toHaveBeenCalledOnce();

    s.ptt.dispose();
    transcript.resolve("late words");
    await flush();

    expect(s.submit).not.toHaveBeenCalled();
  });

  it("reports a null transcript and a rejection once each, and an empty or blank transcript not at all", async () => {
    const results: Array<() => Promise<string | null>> = [
      () => Promise.resolve(null),
      () => Promise.reject(new Error("stt down")),
      () => Promise.resolve(""),
      () => Promise.resolve("   "),
    ];
    let next = 0;
    const s = setup({ transcribe: () => results[next++]!() });

    for (let i = 0; i < results.length; i += 1) {
      s.ptt.press();
      await flush();
      s.ptt.release();
      await flush();
    }

    expect(s.onTranscribeFailed.mock.calls).toHaveLength(2);
  });

  it("reports once and reports nothing for a transcription that settles after dispose", async () => {
    const late = deferred<string | null>();
    let calls = 0;
    const s = setup({
      transcribe: () => (calls++ === 0 ? Promise.resolve(null) : late.promise),
    });

    s.ptt.press();
    await flush();
    s.ptt.release();
    await flush();
    s.ptt.press();
    await flush();
    s.ptt.release();
    await flush();
    s.ptt.dispose();
    late.resolve(null);
    await flush();

    expect(s.onTranscribeFailed).toHaveBeenCalledOnce();
  });
});
