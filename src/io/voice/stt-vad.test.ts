/**
 * stt-vad.test.ts — STT + VAD pipeline.
 *
 * Locks:
 *  - VAD onSpeechEnd → STT fetch (POST /audio/transcriptions) → onVoiceSegment.
 *  - silenceMs is passed through as redemptionFrames override (default 1500).
 *  - voice mode is off by default; start()/stop() control it.
 *  - dispose() tears down the VAD instance.
 *  - STT fetch sends multipart/form-data with audio blob.
 *  - STT error does not crash; onVoiceSegment is not called.
 *
 * No real mic / ONNX runtime in CI — mock @ricky0123/vad-web and fetch.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EndpointsConfig } from "../../contract";

// ── mock @ricky0123/vad-web ───────────────────────────────────────────────────
// Capture the options passed to MicVAD.new() and expose a handle to trigger onSpeechEnd.
let capturedOptions: Record<string, unknown> = {};
let triggerSpeechStart: (() => void) | null = null;
let triggerSpeechEnd: ((audio: Float32Array) => Promise<void>) | null = null;
let triggerSpeechRealStart: (() => void) | null = null;

const mockMicVadInstance = {
  start: vi.fn(async (): Promise<void> => {}),
  pause: vi.fn(async (): Promise<void> => {}),
  destroy: vi.fn(async (): Promise<void> => {}),
};

vi.mock("@ricky0123/vad-web", () => ({
  MicVAD: {
    new: vi.fn(async (opts: Record<string, unknown>) => {
      capturedOptions = opts;
      triggerSpeechStart = opts.onSpeechStart as () => void;
      triggerSpeechEnd = opts.onSpeechEnd as (audio: Float32Array) => Promise<void>;
      triggerSpeechRealStart = opts.onSpeechRealStart as () => void;
      return mockMicVadInstance;
    }),
  },
}));

// ── helpers ───────────────────────────────────────────────────────────────────

const CONFIG: EndpointsConfig = {
  chat_base_url: "http://localhost:8643/v1",
  stt_base_url: "http://localhost:5517/v1",
  tts_base_url: "http://localhost:8092",
};

/** Build a fake fetch that returns a successful STT response. */
function buildFetchMock(responseText = "hello world") {
  return vi
    .fn<(input: URL | RequestInfo, init?: RequestInit) => Promise<Response>>()
    .mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ text: responseText }),
    } as unknown as Response);
}

/** Replace the default MicVAD.new mock with one that resolves only when `resolve` is called. */
async function deferMicVadLoad(): Promise<{ resolve: () => void }> {
  const { MicVAD } = await import("@ricky0123/vad-web");
  let resolve!: () => void;
  const gate = new Promise<void>((r) => {
    resolve = r;
  });
  (MicVAD.new as ReturnType<typeof vi.fn>).mockImplementationOnce(
    async (opts: Record<string, unknown>) => {
      capturedOptions = opts;
      await gate;
      return mockMicVadInstance;
    },
  );
  return { resolve };
}

// The wrapper acquires the mic stream itself and hands it to the VAD.
let getUserMedia: ReturnType<typeof vi.fn>;
let track: { stop: ReturnType<typeof vi.fn> };
let stream: { getTracks: () => (typeof track)[] };

beforeEach(() => {
  track = { stop: vi.fn() };
  stream = { getTracks: () => [track] };
  getUserMedia = vi.fn(async () => stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  capturedOptions = {};
  triggerSpeechStart = null;
  triggerSpeechEnd = null;
  triggerSpeechRealStart = null;
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// ── import after mocks ────────────────────────────────────────────────────────
const { createSttVad, STT_REQUEST_TIMEOUT_MS } = await import("./stt-vad");

// ── tests ─────────────────────────────────────────────────────────────────────

describe("createSttVad — voice mode default", () => {
  it("starts with voice mode OFF (does not call MicVAD.new until start() is called)", async () => {
    const { MicVAD } = await import("@ricky0123/vad-web");
    const onVoiceSegment = vi.fn();
    createSttVad({ config: () => CONFIG, onVoiceSegment });
    expect(MicVAD.new).not.toHaveBeenCalled();
  });
});

describe("createSttVad — start() loads VAD", () => {
  it("calls MicVAD.new after start()", async () => {
    const { MicVAD } = await import("@ricky0123/vad-web");
    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment });
    await stt.start();
    expect(MicVAD.new).toHaveBeenCalledOnce();
  });

  it("serves VAD model, worklet, and ONNX wasm assets from Vite public path", async () => {
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });
    await stt.start();

    expect(capturedOptions.baseAssetPath).toBe("/vad/");
    expect(capturedOptions.onnxWASMBasePath).toBe("/vad/");
  });
});

describe("createSttVad — silenceMs configurable", () => {
  it("silenceMs=2000 produces higher redemptionMs than silenceMs=1500", async () => {
    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment, silenceMs: () => 2000 });
    await stt.start();
    const ms2000 = capturedOptions.redemptionMs as number;

    vi.clearAllMocks();
    capturedOptions = {};
    triggerSpeechEnd = null;

    const stt2 = createSttVad({ config: () => CONFIG, onVoiceSegment, silenceMs: () => 1500 });
    await stt2.start();
    const ms1500 = capturedOptions.redemptionMs as number;

    expect(ms2000).toBeGreaterThan(ms1500);
  });

  it("default silenceMs is 1500 (redemptionMs is a positive number)", async () => {
    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment });
    await stt.start();
    expect(typeof capturedOptions.redemptionMs).toBe("number");
    expect((capturedOptions.redemptionMs as number) > 0).toBe(true);
  });
});

describe("createSttVad — runtime state callbacks", () => {
  it("reports listening when VAD detects speech start", async () => {
    const onState = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn(), onState });
    await stt.start();

    triggerSpeechStart!();

    expect(onState).toHaveBeenCalledWith("listening");
  });

  it("reports ASR posting before STT and fired after transcript forwarding", async () => {
    const fetchMock = buildFetchMock("hello");

    const onState = vi.fn();
    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment, onState, fetch: fetchMock });
    await stt.start();

    await triggerSpeechEnd!(new Float32Array([0.1, 0.2]));

    expect(onState.mock.calls.map(([state]) => state)).toEqual(["asr", "fired"]);
    expect(onVoiceSegment).toHaveBeenCalledWith("hello");
  });

  it("reports error when STT fails", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const onState = vi.fn();
    const stt = createSttVad({
      config: () => CONFIG,
      onVoiceSegment: vi.fn(),
      onState,
      fetch: fetchMock,
    });
    await stt.start();

    await triggerSpeechEnd!(new Float32Array([0.1, 0.2]));

    expect(onState).toHaveBeenCalledWith("asr");
    expect(onState).toHaveBeenCalledWith("error", "HTTP 500");
  });
});

describe("createSttVad — onSpeechActive (barge-in trigger, #279)", () => {
  it("fires onSpeechActive when the VAD's onSpeechRealStart callback fires", async () => {
    const onSpeechActive = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn(), onSpeechActive });
    await stt.start();

    expect(triggerSpeechRealStart).toBeTypeOf("function");
    triggerSpeechRealStart!();

    expect(onSpeechActive).toHaveBeenCalledOnce();
  });

  it("does not throw when onSpeechActive is not provided", async () => {
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });
    await stt.start();

    expect(() => triggerSpeechRealStart!()).not.toThrow();
  });

  it("onSpeechRealStart is distinct from onSpeechStart — only onState('listening') fires on raw start", async () => {
    const onState = vi.fn();
    const onSpeechActive = vi.fn();
    const stt = createSttVad({
      config: () => CONFIG,
      onVoiceSegment: vi.fn(),
      onState,
      onSpeechActive,
    });
    await stt.start();

    triggerSpeechStart!();

    expect(onState).toHaveBeenCalledWith("listening");
    expect(onSpeechActive).not.toHaveBeenCalled();
  });
});

describe("createSttVad — start() failure handling", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  async function failLoad(error: unknown): Promise<void> {
    const { MicVAD } = await import("@ricky0123/vad-web");
    (MicVAD.new as ReturnType<typeof vi.fn>).mockRejectedValueOnce(error);
  }

  function failCapture(error: unknown): void {
    getUserMedia.mockRejectedValueOnce(error);
  }

  async function startError(stt: { start(): Promise<void> }): Promise<unknown> {
    return stt.start().then(
      () => undefined,
      (err: unknown) => err,
    );
  }

  it.each([
    ["NotAllowedError", "mic_denied"],
    ["SecurityError", "mic_denied"],
    ["NotFoundError", "no_mic"],
    ["DevicesNotFoundError", "no_mic"],
    ["NotReadableError", "mic_unavailable"],
  ])("a first-start %s reports %s as state detail and rejection", async (name, code) => {
    failCapture(new DOMException("x", name));
    const onState = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn(), onState });

    const err = await startError(stt);

    expect(onState).toHaveBeenCalledWith("error", code);
    expect((err as Error).message).toBe(code);
  });

  it("keeps the message for failures that are not a mic cause", async () => {
    await failLoad(new Error("failed to fetch /vad/silero_vad_v5.onnx"));
    const onState = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn(), onState });

    await startError(stt);

    const detail = onState.mock.calls.find(([state]) => state === "error")?.[1];
    expect(detail).toBe("Voice init failed: failed to fetch /vad/silero_vad_v5.onnx");
  });

  it("keeps the loaded model through a denied start: the next start does not reload it", async () => {
    const { MicVAD } = await import("@ricky0123/vad-web");
    failCapture(new DOMException("denied", "NotAllowedError"));
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });

    await startError(stt);
    await stt.start();

    expect(MicVAD.new).toHaveBeenCalledTimes(1);
    expect(mockMicVadInstance.destroy).not.toHaveBeenCalled();
    expect(mockMicVadInstance.start).toHaveBeenCalledTimes(1);
  });

  it("keeps the instance through a denied resume as well, reporting the same cause code", async () => {
    const { MicVAD } = await import("@ricky0123/vad-web");
    const onState = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn(), onState });
    await stt.start();
    stt.stop();
    failCapture(new DOMException("busy", "NotReadableError"));

    await startError(stt);
    expect(onState).toHaveBeenCalledWith("error", "mic_unavailable");
    await stt.start();

    expect(MicVAD.new).toHaveBeenCalledTimes(1);
    expect(mockMicVadInstance.destroy).not.toHaveBeenCalled();
  });

  it("stops the tracks and drops the instance when the VAD fails to start with a stream in hand", async () => {
    const { MicVAD } = await import("@ricky0123/vad-web");
    mockMicVadInstance.start.mockRejectedValueOnce(new Error("worklet failed"));
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });

    await expect(stt.start()).rejects.toThrow("Voice init failed: worklet failed");
    expect(track.stop).toHaveBeenCalled();
    expect(mockMicVadInstance.destroy).toHaveBeenCalledOnce();

    await stt.start();
    expect(MicVAD.new).toHaveBeenCalledTimes(2);
  });

  it("a failed destroy of the dropped instance does not mask the start error", async () => {
    mockMicVadInstance.start.mockRejectedValueOnce(new Error("worklet failed"));
    mockMicVadInstance.destroy.mockRejectedValueOnce(new Error("null stream"));
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });

    await expect(stt.start()).rejects.toThrow("Voice init failed: worklet failed");
  });

  it("retries a failed model load on the next start", async () => {
    const { MicVAD } = await import("@ricky0123/vad-web");
    await failLoad(new Error("onnx wasm load error"));
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });

    await startError(stt);
    await stt.start();

    expect(MicVAD.new).toHaveBeenCalledTimes(2);
  });
});

describe("createSttVad — stream ownership", () => {
  it("acquires the mic with the VAD's constraints and hands the stream to getStream", async () => {
    mockMicVadInstance.start.mockImplementationOnce(async () => {
      expect(await (capturedOptions.getStream as () => Promise<unknown>)()).toBe(stream);
    });
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });

    await stt.start();

    expect(getUserMedia).toHaveBeenCalledWith({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        autoGainControl: true,
        noiseSuppression: true,
      },
    });
    expect(mockMicVadInstance.start).toHaveBeenCalledOnce();
  });

  it("hands a fresh stream to resumeStream on a resume", async () => {
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });
    await stt.start();
    stt.stop();
    const second = { getTracks: () => [track] };
    getUserMedia.mockResolvedValueOnce(second);
    mockMicVadInstance.start.mockImplementationOnce(async () => {
      expect(await (capturedOptions.resumeStream as () => Promise<unknown>)()).toBe(second);
    });

    await stt.start();

    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it("stops the acquired tracks and starts nothing when stop() lands during the prompt", async () => {
    let grant!: (s: typeof stream) => void;
    getUserMedia.mockImplementationOnce(
      () =>
        new Promise((r) => {
          grant = r;
        }),
    );
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });
    const started = stt.start();
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalled());

    stt.stop();
    grant(stream);
    await started;

    expect(track.stop).toHaveBeenCalled();
    expect(mockMicVadInstance.start).not.toHaveBeenCalled();
  });

  it("dispose() of an instance that never started does not reject, whatever destroy does", async () => {
    mockMicVadInstance.destroy.mockRejectedValueOnce(new Error("null stream"));
    const { resolve } = await deferMicVadLoad();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });
    const started = stt.start();
    stt.stop();
    resolve();
    await started;

    await expect(stt.dispose()).resolves.toBeUndefined();
    expect(mockMicVadInstance.start).not.toHaveBeenCalled();
  });
});

describe("createSttVad — capture lifecycle", () => {
  it("creates the VAD without starting capture on load", async () => {
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });
    await stt.start();
    expect(capturedOptions.startOnLoad).toBe(false);
  });

  it("start() resolves only once vad.start() has resolved", async () => {
    let finishCapture!: () => void;
    mockMicVadInstance.start.mockImplementationOnce(
      () =>
        new Promise<void>((r) => {
          finishCapture = r;
        }),
    );
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });
    let resolved = false;
    const started = stt.start().then(() => {
      resolved = true;
    });
    await vi.waitFor(() => expect(mockMicVadInstance.start).toHaveBeenCalled());

    expect(resolved).toBe(false);
    finishCapture();
    await started;
    expect(resolved).toBe(true);
  });

  it("pauses capture that finishes starting after stop() landed", async () => {
    let finishCapture!: () => void;
    mockMicVadInstance.start.mockImplementationOnce(
      () =>
        new Promise<void>((r) => {
          finishCapture = r;
        }),
    );
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });
    const started = stt.start();
    await vi.waitFor(() => expect(mockMicVadInstance.start).toHaveBeenCalled());

    stt.stop();
    finishCapture();
    await started;

    expect(mockMicVadInstance.pause).toHaveBeenCalled();
  });
});

describe("createSttVad — transcription after stop()", () => {
  function deferredFetch(): { fetch: typeof fetch; finish: (text: string) => void } {
    let finish!: (text: string) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((r) => {
          finish = (text) =>
            r({ ok: true, json: () => Promise.resolve({ text }) } as unknown as Response);
        }),
    );
    return { fetch: fetchMock as unknown as typeof fetch, finish: (t) => finish(t) };
  }

  it("submits nothing and posts no state when stop() lands while the request is in flight", async () => {
    const { fetch: fetchMock, finish } = deferredFetch();
    const onState = vi.fn();
    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment, onState, fetch: fetchMock });
    await stt.start();

    const pending = triggerSpeechEnd!(new Float32Array([0.1]));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    onState.mockClear();
    stt.stop();
    finish("late words");
    await pending;

    expect(onVoiceSegment).not.toHaveBeenCalled();
    expect(onState).not.toHaveBeenCalled();
  });

  it("posts no error either when the request fails after stop()", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = vi.fn(() => Promise.reject(new Error("net")));
    const onState = vi.fn();
    const stt = createSttVad({
      config: () => CONFIG,
      onVoiceSegment: vi.fn(),
      onState,
      fetch: fetchMock as unknown as typeof fetch,
      getApiKey: async () => {
        stt.stop();
        return undefined;
      },
    });
    await stt.start();
    onState.mockClear();

    await triggerSpeechEnd!(new Float32Array([0.1]));

    expect(onState.mock.calls.filter(([s]) => s !== "asr")).toEqual([]);
  });

  it("submits nothing when dispose() lands while the request is in flight", async () => {
    const { fetch: fetchMock, finish } = deferredFetch();
    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment, fetch: fetchMock });
    await stt.start();

    const pending = triggerSpeechEnd!(new Float32Array([0.1]));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    void stt.dispose();
    finish("late words");
    await pending;

    expect(onVoiceSegment).not.toHaveBeenCalled();
  });

  it("still submits a transcription when start() ran again after a stop() before the segment ended", async () => {
    const onVoiceSegment = vi.fn();
    const stt = createSttVad({
      config: () => CONFIG,
      onVoiceSegment,
      fetch: buildFetchMock("hi"),
    });
    await stt.start();
    stt.stop();
    await stt.start();

    await triggerSpeechEnd!(new Float32Array([0.1]));

    expect(onVoiceSegment).toHaveBeenCalledWith("hi");
  });
});

describe("createSttVad — onSpeechEnd → STT fetch → onVoiceSegment", () => {
  it("fetches /audio/transcriptions and calls onVoiceSegment with text", async () => {
    const fetchMock = buildFetchMock("こんにちは");
    const wrongTransport = buildFetchMock("wrong transport");
    vi.stubGlobal("fetch", wrongTransport);

    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment, fetch: fetchMock });
    await stt.start();

    expect(triggerSpeechEnd).toBeTypeOf("function");
    const audio = new Float32Array([0.1, 0.2, 0.3]);
    await triggerSpeechEnd!(audio);

    // Must POST to stt_base_url/audio/transcriptions (server has the /v1 prefix)
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(wrongTransport).not.toHaveBeenCalled();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:5517/v1/audio/transcriptions");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBeInstanceOf(FormData);

    // text forwarded
    expect(onVoiceSegment).toHaveBeenCalledOnce();
    expect(onVoiceSegment).toHaveBeenCalledWith("こんにちは");
  });

  it("fetches /audio/transcriptions without a double slash when stt_base_url ends with /", async () => {
    const fetchMock = buildFetchMock("こんにちは");
    const trailingSlashConfig: EndpointsConfig = {
      ...CONFIG,
      stt_base_url: "http://localhost:5517/v1/",
    };

    const onVoiceSegment = vi.fn();
    const stt = createSttVad({
      config: () => trailingSlashConfig,
      onVoiceSegment,
      fetch: fetchMock,
    });
    await stt.start();

    await triggerSpeechEnd!(new Float32Array([0.1, 0.2, 0.3]));

    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:5517/v1/audio/transcriptions");
  });

  it("uses globalThis.fetch when no fetch is injected", async () => {
    const globalFetch = buildFetchMock("global transport");
    vi.stubGlobal("fetch", globalFetch);

    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment });
    await stt.start();

    await triggerSpeechEnd!(new Float32Array([0.1, 0.2, 0.3]));

    expect(globalFetch).toHaveBeenCalledOnce();
    expect(onVoiceSegment).toHaveBeenCalledWith("global transport");
  });

  it("sends audio as a Blob under the key 'file' in FormData", async () => {
    const fetchMock = buildFetchMock("test");

    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment, fetch: fetchMock });
    await stt.start();

    const audio = new Float32Array(16);
    await triggerSpeechEnd!(audio);

    const body = fetchMock.mock.calls[0][1]?.body as FormData;
    const file = body.get("file");
    expect(file).toBeInstanceOf(Blob);
    expect(body.has("model")).toBe(false);
    expect(body.has("language")).toBe(false);
  });

  it("sends stt_model as the 'model' field when set", async () => {
    const fetchMock = buildFetchMock("ok");
    const withModel = { ...CONFIG, stt_model: "whisper-large-v3-turbo" };

    const stt = createSttVad({
      config: () => withModel,
      onVoiceSegment: vi.fn(),
      fetch: fetchMock,
    });
    await stt.start();

    await triggerSpeechEnd!(new Float32Array(16));

    const body = fetchMock.mock.calls[0][1]?.body as FormData;
    expect(body.get("model")).toBe("whisper-large-v3-turbo");
  });

  it("sends stt_language as the 'language' field, and omits it for 'auto' in any case", async () => {
    for (const [stt_language, expected] of [
      ["ja", "ja"],
      [" JA ", "ja"],
      ["auto", null],
      ["Auto ", null],
    ] as const) {
      const fetchMock = buildFetchMock("ok");
      const stt = createSttVad({
        config: () => ({ ...CONFIG, stt_language }),
        onVoiceSegment: vi.fn(),
        fetch: fetchMock,
      });
      await stt.start();
      await triggerSpeechEnd!(new Float32Array(16));

      const body = fetchMock.mock.calls[0][1]?.body as FormData;
      expect(body.get("language")).toBe(expected);
      stt.dispose();
    }
  });

  it("sends audio data that encodes the Float32Array samples", async () => {
    const fetchMock = buildFetchMock("ok");

    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment, fetch: fetchMock });
    await stt.start();

    const audio = new Float32Array([0.5, -0.5, 0.1]);
    await triggerSpeechEnd!(audio);

    const body = fetchMock.mock.calls[0][1]?.body as FormData;
    const file = body.get("file") as Blob;
    // Blob must be non-empty (encodes PCM samples)
    expect(file.size).toBeGreaterThan(0);
  });
});

describe("createSttVad — Authorization", () => {
  it("adds Authorization: Bearer when getApiKey resolves a key, never Content-Type", async () => {
    const fetchMock = buildFetchMock("ok");

    const stt = createSttVad({
      config: () => CONFIG,
      onVoiceSegment: vi.fn(),
      getApiKey: async () => "sk-stt",
      fetch: fetchMock,
    });
    await stt.start();
    await triggerSpeechEnd!(new Float32Array([0.1]));

    const headers = (fetchMock.mock.calls[0][1]?.headers ?? {}) as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer sk-stt");
    // FormData body must keep the browser-set multipart boundary — never set Content-Type.
    expect("Content-Type" in headers).toBe(false);
  });

  it("omits Authorization when getApiKey is absent, empty, or whitespace", async () => {
    for (const getApiKey of [undefined, async () => "", async () => "   "]) {
      const fetchMock = buildFetchMock("ok");
      const stt = createSttVad({
        config: () => CONFIG,
        onVoiceSegment: vi.fn(),
        getApiKey,
        fetch: fetchMock,
      });
      await stt.start();
      await triggerSpeechEnd!(new Float32Array([0.1]));
      const headers = (fetchMock.mock.calls[0][1]?.headers ?? {}) as Record<string, string>;
      expect("Authorization" in headers).toBe(false);
    }
  });
});

describe("createSttVad — STT error resilience", () => {
  it("does not call onVoiceSegment when fetch rejects", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("network error"));
    const consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment, fetch: fetchMock });
    await stt.start();
    await triggerSpeechEnd!(new Float32Array(16));

    expect(onVoiceSegment).not.toHaveBeenCalled();
    consoleWarnSpy.mockRestore();
  });

  it("does not call onVoiceSegment when response.ok is false", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    const consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment, fetch: fetchMock });
    await stt.start();
    await triggerSpeechEnd!(new Float32Array(16));

    expect(onVoiceSegment).not.toHaveBeenCalled();
    consoleWarnSpy.mockRestore();
  });
});

describe("createSttVad — per-request deadline (#275)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends a signal that aborts a hung STT request once STT_REQUEST_TIMEOUT_MS elapses", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_: URL | RequestInfo, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        const abortWith = () =>
          reject(init?.signal?.reason ?? new DOMException("Aborted", "AbortError"));
        if (init?.signal?.aborted) abortWith();
        else init?.signal?.addEventListener("abort", abortWith);
      });
    });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const onState = vi.fn();
    const stt = createSttVad({
      config: () => CONFIG,
      onVoiceSegment: vi.fn(),
      onState,
      fetch: fetchMock,
    });
    await stt.start();

    const pending = triggerSpeechEnd!(new Float32Array(16));
    await vi.advanceTimersByTimeAsync(STT_REQUEST_TIMEOUT_MS + 10);
    await pending;

    expect(fetchMock).toHaveBeenCalledOnce();
    const init = fetchMock.mock.calls[0][1];
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(onState).toHaveBeenCalledWith("error", expect.any(String));
    warnSpy.mockRestore();
  });

  it("logs a warning via the project logger when the deadline drops the utterance", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_: URL | RequestInfo, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        const abortWith = () =>
          reject(init?.signal?.reason ?? new DOMException("Aborted", "AbortError"));
        if (init?.signal?.aborted) abortWith();
        else init?.signal?.addEventListener("abort", abortWith);
      });
    });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment, fetch: fetchMock });
    await stt.start();

    const pending = triggerSpeechEnd!(new Float32Array(16));
    await vi.advanceTimersByTimeAsync(STT_REQUEST_TIMEOUT_MS + 10);
    await pending;

    expect(onVoiceSegment).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("reports the deadline message when the transport rejects with its own cancel error", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_: URL | RequestInfo, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        if (init?.signal?.aborted) reject("User cancelled the request");
        else init?.signal?.addEventListener("abort", () => reject("User cancelled the request"));
      });
    });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const onState = vi.fn();
    const stt = createSttVad({
      config: () => CONFIG,
      onVoiceSegment: vi.fn(),
      onState,
      fetch: fetchMock,
    });
    await stt.start();

    const pending = triggerSpeechEnd!(new Float32Array(16));
    await vi.advanceTimersByTimeAsync(STT_REQUEST_TIMEOUT_MS + 10);
    await pending;

    expect(onState).toHaveBeenCalledWith("error", "STT request timed out");
    const errorCall = warnSpy.mock.calls.find((call) => String(call[0]).includes("stt_error"));
    expect(JSON.stringify(errorCall)).toContain("STT request timed out");
    warnSpy.mockRestore();
  });

  it("reports the timeout when the transcript settles only after the deadline fired", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      (): Promise<Response> =>
        Promise.resolve({
          ok: true,
          json: () =>
            new Promise((resolve) => {
              setTimeout(() => resolve({ text: "hello" }), STT_REQUEST_TIMEOUT_MS + 10);
            }),
        } as unknown as Response),
    );
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const onState = vi.fn();
    const onVoiceSegment = vi.fn(() => {
      throw new Error("consumer exploded");
    });
    const stt = createSttVad({
      config: () => CONFIG,
      onVoiceSegment,
      onState,
      fetch: fetchMock,
    });
    await stt.start();

    const pending = triggerSpeechEnd!(new Float32Array(16));
    await vi.advanceTimersByTimeAsync(STT_REQUEST_TIMEOUT_MS + 10);
    await pending;

    expect(onState).toHaveBeenCalledWith("error", "STT request timed out");
    expect(onVoiceSegment).not.toHaveBeenCalled();
    const errorCall = warnSpy.mock.calls.find((call) => String(call[0]).includes("stt_error"));
    expect(JSON.stringify(errorCall)).toContain("STT request timed out");
    expect(JSON.stringify(errorCall)).not.toContain("consumer exploded");
    warnSpy.mockRestore();
  });

  it("reports a timeout when the transcript body never settles and the transport ignores the abort", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => new Promise(() => {}),
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const onState = vi.fn();
    const onVoiceSegment = vi.fn();
    const stt = createSttVad({
      config: () => CONFIG,
      onVoiceSegment,
      onState,
      fetch: fetchMock,
    });
    await stt.start();

    const pending = triggerSpeechEnd!(new Float32Array([0.1, 0.2]));
    await vi.advanceTimersByTimeAsync(STT_REQUEST_TIMEOUT_MS + 10);
    await pending;

    expect(onState).toHaveBeenCalledWith("asr");
    expect(onState).toHaveBeenCalledWith("error", "STT request timed out");
    expect(onVoiceSegment).not.toHaveBeenCalled();
  });
});

describe("createSttVad — stop() and dispose()", () => {
  it("stop() pauses the VAD instance", async () => {
    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment });
    await stt.start();
    stt.stop();
    expect(mockMicVadInstance.pause).toHaveBeenCalledOnce();
  });

  it("dispose() destroys the VAD instance", async () => {
    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment });
    await stt.start();
    await stt.dispose();
    expect(mockMicVadInstance.destroy).toHaveBeenCalledOnce();
  });

  it("dispose() before start() does not throw", async () => {
    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment });
    await expect(stt.dispose()).resolves.not.toThrow();
  });

  it("stop() before start() does not throw", () => {
    const onVoiceSegment = vi.fn();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment });
    expect(() => stt.stop()).not.toThrow();
  });
});

describe("createSttVad — stop()/dispose() during in-flight MicVAD.new load", () => {
  it("dispose() called mid-load destroys the instance once loaded and never starts the mic", async () => {
    const { resolve } = await deferMicVadLoad();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });

    const startPromise = stt.start();
    const disposePromise = stt.dispose();
    resolve();
    await startPromise;
    await disposePromise;

    expect(mockMicVadInstance.destroy).toHaveBeenCalledOnce();
    expect(mockMicVadInstance.start).not.toHaveBeenCalled();
  });

  it("stop() called mid-load leaves the instance paused (never started) once loaded", async () => {
    const { resolve } = await deferMicVadLoad();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });

    const startPromise = stt.start();
    stt.stop();
    resolve();
    await startPromise;

    expect(mockMicVadInstance.start).not.toHaveBeenCalled();
  });

  it("dispose() wins when both stop() and dispose() are requested mid-load", async () => {
    const { resolve } = await deferMicVadLoad();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });

    const startPromise = stt.start();
    stt.stop();
    const disposePromise = stt.dispose();
    resolve();
    await startPromise;
    await disposePromise;

    expect(mockMicVadInstance.destroy).toHaveBeenCalledOnce();
    expect(mockMicVadInstance.start).not.toHaveBeenCalled();
  });

  it("a fresh start() after a mid-load dispose() creates and starts a new VAD instance", async () => {
    const { resolve } = await deferMicVadLoad();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });

    const startPromise = stt.start();
    const disposePromise = stt.dispose();
    resolve();
    await startPromise;
    await disposePromise;

    await stt.start();

    const { MicVAD } = await import("@ricky0123/vad-web");
    expect(MicVAD.new).toHaveBeenCalledTimes(2);
    expect(mockMicVadInstance.start).toHaveBeenCalledOnce();
  });
});

describe("createSttVad — start() resumes a paused instance instead of no-op'ing (#429)", () => {
  it("start() after stop() resumes the same instance (vad.start() called again, no reload)", async () => {
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });
    await stt.start();
    stt.stop();
    expect(mockMicVadInstance.pause).toHaveBeenCalledOnce();

    await stt.start();

    const { MicVAD } = await import("@ricky0123/vad-web");
    expect(MicVAD.new).toHaveBeenCalledOnce();
    expect(mockMicVadInstance.start).toHaveBeenCalledTimes(2);
  });

  it("start() after a mid-load stop() resumes using the already-loaded instance (no reload)", async () => {
    const { resolve } = await deferMicVadLoad();
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });

    const startPromise = stt.start();
    stt.stop();
    resolve();
    await startPromise;
    expect(mockMicVadInstance.start).not.toHaveBeenCalled();

    await stt.start();

    const { MicVAD } = await import("@ricky0123/vad-web");
    expect(MicVAD.new).toHaveBeenCalledOnce();
    expect(mockMicVadInstance.start).toHaveBeenCalledOnce();
  });

  it("repeated start() calls while already running stay idempotent (no reload, no throw)", async () => {
    const stt = createSttVad({ config: () => CONFIG, onVoiceSegment: vi.fn() });
    await stt.start();

    await expect(stt.start()).resolves.toBeUndefined();
    await expect(stt.start()).resolves.toBeUndefined();

    const { MicVAD } = await import("@ricky0123/vad-web");
    expect(MicVAD.new).toHaveBeenCalledOnce();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });
});

describe("createSttVad — no stt_base_url (silently disabled)", () => {
  it("start() is a no-op and does not throw when stt_base_url is absent", async () => {
    const { MicVAD } = await import("@ricky0123/vad-web");
    const configNoStt = {
      chat_base_url: "http://localhost:8643/v1",
    } as unknown as import("../../contract").EndpointsConfig;

    const stt = createSttVad({ config: () => configNoStt, onVoiceSegment: vi.fn() });
    await expect(stt.start()).resolves.toBeUndefined();
    // VAD should not start.
    expect(MicVAD.new).not.toHaveBeenCalled();
  });

  it("stop() with no stt_base_url does not throw", () => {
    const configNoStt = {
      chat_base_url: "http://localhost:8643/v1",
    } as unknown as import("../../contract").EndpointsConfig;

    const stt = createSttVad({ config: () => configNoStt, onVoiceSegment: vi.fn() });
    expect(() => stt.stop()).not.toThrow();
  });
});

describe("createSttVad — live config getter tracks settings-UI overrides (#611)", () => {
  it("accepts a config getter and reads stt_base_url from it at request time, not at construction", async () => {
    const fetchMock = buildFetchMock("ok");
    let current = CONFIG;

    const stt = createSttVad({ config: () => current, onVoiceSegment: vi.fn(), fetch: fetchMock });
    // Override applied after the engine was created — the bug this test locks was the engine
    // capturing a static config object at construction time and never re-reading it.
    current = { ...CONFIG, stt_base_url: "http://override.test/v1" };
    await stt.start();

    await triggerSpeechEnd!(new Float32Array([0.1]));

    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe("http://override.test/v1/audio/transcriptions");
  });

  it("changing the override between requests retargets the next transcription request", async () => {
    const fetchMock = buildFetchMock("ok");
    let current = CONFIG;

    const stt = createSttVad({ config: () => current, onVoiceSegment: vi.fn(), fetch: fetchMock });
    await stt.start();

    await triggerSpeechEnd!(new Float32Array([0.1]));
    expect(fetchMock.mock.calls[0][0]).toBe("http://localhost:5517/v1/audio/transcriptions");

    current = { ...CONFIG, stt_base_url: "http://override2.test/v1" };
    await triggerSpeechEnd!(new Float32Array([0.1]));
    expect(fetchMock.mock.calls[1][0]).toBe("http://override2.test/v1/audio/transcriptions");
  });

  it("start() is still a no-op when the config getter currently returns no stt_base_url", async () => {
    const { MicVAD } = await import("@ricky0123/vad-web");
    const current: import("../../contract").EndpointsConfig = {
      chat_base_url: "http://localhost:8643/v1",
    } as unknown as import("../../contract").EndpointsConfig;

    const stt = createSttVad({ config: () => current, onVoiceSegment: vi.fn() });
    await expect(stt.start()).resolves.toBeUndefined();
    expect(MicVAD.new).not.toHaveBeenCalled();
  });
});

describe("createSttVad — onUserSpeech", () => {
  function deferredFetch() {
    const resolvers: Array<(text: string) => void> = [];
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolvers.push((text) =>
            resolve({ ok: true, json: () => Promise.resolve({ text }) } as unknown as Response),
          );
        }),
    );
    return {
      fetch: fetchMock as unknown as typeof fetch,
      resolvers,
      finish: (index: number, text: string) => resolvers[index]!(text),
    };
  }

  it("starts on real speech, stays on through transcription, and ends after fired", async () => {
    const { fetch: fetchMock, resolvers, finish } = deferredFetch();
    const onUserSpeech = vi.fn();
    const stt = createSttVad({
      config: () => CONFIG,
      onVoiceSegment: vi.fn(),
      onUserSpeech,
      fetch: fetchMock,
    });
    await stt.start();

    triggerSpeechStart!();
    expect(onUserSpeech).not.toHaveBeenCalled();
    triggerSpeechRealStart!();
    expect(onUserSpeech.mock.calls).toEqual([[true]]);

    const pending = triggerSpeechEnd!(new Float32Array([0.1]));
    expect(onUserSpeech.mock.calls).toEqual([[true]]);
    await vi.waitFor(() => expect(resolvers).toHaveLength(1));
    finish(0, "hi");
    await pending;
    expect(onUserSpeech.mock.calls).toEqual([[true], [false]]);
    await stt.dispose();
  });

  it("ends after a failed transcription", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    const onUserSpeech = vi.fn();
    const stt = createSttVad({
      config: () => CONFIG,
      onVoiceSegment: vi.fn(),
      onUserSpeech,
      fetch: fetchMock,
    });
    await stt.start();

    triggerSpeechRealStart!();
    await triggerSpeechEnd!(new Float32Array([0.1]));

    expect(onUserSpeech.mock.calls).toEqual([[true], [false]]);
    await stt.dispose();
  });

  it.each([
    "stop",
    "dispose",
  ] as const)("%s() during speech turns listening off", async (how) => {
    const onUserSpeech = vi.fn();
    const stt = createSttVad({
      config: () => CONFIG,
      onVoiceSegment: vi.fn(),
      onUserSpeech,
    });
    await stt.start();
    triggerSpeechRealStart!();

    if (how === "stop") stt.stop();
    else await stt.dispose();

    expect(onUserSpeech.mock.calls).toEqual([[true], [false]]);
    if (how === "stop") await stt.dispose();
  });

  it("stays on until every overlapping utterance is transcribed", async () => {
    const { fetch: fetchMock, finish } = deferredFetch();
    const onUserSpeech = vi.fn();
    const stt = createSttVad({
      config: () => CONFIG,
      onVoiceSegment: vi.fn(),
      onUserSpeech,
      fetch: fetchMock,
    });
    await stt.start();

    triggerSpeechRealStart!();
    const first = triggerSpeechEnd!(new Float32Array([0.1]));
    triggerSpeechRealStart!();
    const second = triggerSpeechEnd!(new Float32Array([0.2]));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(onUserSpeech.mock.calls).toEqual([[true]]);

    finish(0, "one");
    await first;
    expect(onUserSpeech.mock.calls).toEqual([[true]]);
    finish(1, "two");
    await second;
    expect(onUserSpeech.mock.calls).toEqual([[true], [false]]);
    await stt.dispose();
  });
});
