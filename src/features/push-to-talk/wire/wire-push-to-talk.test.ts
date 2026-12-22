import { afterEach, describe, expect, it, vi } from "vitest";
import { createShortcutRegistry } from "../../../io/window/pet/shortcut-registry";
import { createVoiceInputStatus } from "../../../ui/chips/voice-input-status";
import { openMicOwnsMic } from "../dispatcher/push-to-talk";
import { wirePushToTalk } from "./wire-push-to-talk";

class FakeGainNode {
  gain = { value: 1 };
  connect = vi.fn();
  disconnect = vi.fn();
}

class FakeSourceNode {
  connect = vi.fn();
  disconnect = vi.fn();
}

class FakeAudioWorkletNode {
  static instances: FakeAudioWorkletNode[] = [];
  name: string;
  port = {
    onmessage: null as ((event: { data: Float32Array }) => void) | null,
    close: vi.fn(),
  };
  connect = vi.fn();
  disconnect = vi.fn();
  constructor(_context: unknown, name: string) {
    this.name = name;
    FakeAudioWorkletNode.instances.push(this);
  }
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  sampleRate = 48000;
  destination = {};
  audioWorklet = { addModule: vi.fn(async () => {}) };
  createMediaStreamSource = vi.fn(() => new FakeSourceNode());
  createGain = vi.fn(() => new FakeGainNode());
  resume = vi.fn(async () => {});
  close = vi.fn(async () => {});
  constructor() {
    FakeAudioContext.instances.push(this);
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function setup(
  over: {
    refused?: { set(value: string | null): void };
    onTranscribeFailed?: () => void;
    register?: (accelerator: string, handler: (event: { state: string }) => void) => Promise<void>;
  } = {},
) {
  FakeAudioWorkletNode.instances = [];
  FakeAudioContext.instances = [];
  const track = { stop: vi.fn() };
  const stream = { getTracks: () => [track] } as unknown as MediaStream;
  const getUserMedia = vi.fn(async () => stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("AudioWorkletNode", FakeAudioWorkletNode);

  const handlers = new Map<string, (event: { state: string }) => void>();
  const registry = createShortcutRegistry({
    register: vi.fn(
      over.register ??
        (async (accelerator: string, handler: (event: { state: string }) => void) => {
          handlers.set(accelerator, handler);
        }),
    ),
    unregister: vi.fn(async (accelerator: string) => {
      handlers.delete(accelerator);
    }),
    unregisterAll: vi.fn(async () => {
      handlers.clear();
    }),
  });

  const status = createVoiceInputStatus();
  const setStatus = vi.spyOn(status, "set");
  const persistenceWrites: boolean[] = [];
  status.subscribe((snapshot) => persistenceWrites.push(snapshot.state !== "idle"));

  const response = deferred<Response>();
  const fetchMock = vi.fn(() => response.promise);
  const submit = vi.fn();
  const bargeIn = vi.fn();
  const ptt = wirePushToTalk({
    registry,
    getEndpoints: () => ({
      chat_base_url: "http://chat.test/v1",
      stt_base_url: "http://stt.test/v1",
      tts_base_url: "http://tts.test",
    }),
    getSttApiKey: async () => "sk-stt",
    openMicActive: () => openMicOwnsMic(status.get().state),
    submit,
    bargeIn,
    fetch: fetchMock as unknown as typeof fetch,
    log: { warn: vi.fn() },
    refused: over.refused,
    onTranscribeFailed: over.onTranscribeFailed,
  });

  return {
    ptt,
    status,
    setStatus,
    persistenceWrites,
    handlers,
    track,
    response,
    fetchMock,
    submit,
    bargeIn,
    getUserMedia,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("wirePushToTalk", () => {
  it("runs a full hold-release through STT while voiceInputStatus stays idle and no persistence is written", async () => {
    const s = setup();
    await s.ptt.apply("CmdOrCtrl+Shift+Space");
    const handler = s.handlers.get("CmdOrCtrl+Shift+Space")!;

    handler({ state: "Pressed" });
    await vi.waitFor(() => expect(FakeAudioWorkletNode.instances).toHaveLength(1));
    const context = FakeAudioContext.instances[0]!;
    const node = FakeAudioWorkletNode.instances[0]!;
    expect(context.audioWorklet.addModule).toHaveBeenCalledWith("/voice/pcm-tap.worklet.js");
    expect(node.name).toBe("pcm-tap");
    expect(s.getUserMedia).toHaveBeenCalledWith({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        autoGainControl: true,
        noiseSuppression: true,
      },
    });
    expect(s.bargeIn).toHaveBeenCalledOnce();
    node.port.onmessage?.({ data: new Float32Array(16000).fill(0.5) });

    handler({ state: "Released" });
    await vi.waitFor(() => expect(s.fetchMock).toHaveBeenCalledOnce());
    expect(s.track.stop).toHaveBeenCalledOnce();
    expect(context.close).toHaveBeenCalledOnce();
    expect(s.status.get().state).toBe("idle");
    expect(s.setStatus).not.toHaveBeenCalled();
    expect(s.persistenceWrites).toEqual([]);

    const [url, init] = s.fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://stt.test/v1/audio/transcriptions");
    expect(init.method).toBe("POST");
    expect(init.body).toBeInstanceOf(FormData);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-stt");

    s.response.resolve({ ok: true, json: async () => ({ text: "hello" }) } as unknown as Response);
    await vi.waitFor(() => expect(s.submit).toHaveBeenCalledExactlyOnceWith("hello"));
    expect(s.status.get().state).toBe("idle");
    expect(s.setStatus).not.toHaveBeenCalled();
    expect(s.persistenceWrites).toEqual([]);

    await s.ptt.dispose();
  });

  it("records normally when voiceInputStatus is in error", async () => {
    const s = setup();
    s.status.set("error", "mic_denied");
    s.setStatus.mockClear();
    s.persistenceWrites.length = 0;
    await s.ptt.apply("CmdOrCtrl+Shift+Space");
    const handler = s.handlers.get("CmdOrCtrl+Shift+Space")!;

    handler({ state: "Pressed" });
    await vi.waitFor(() => expect(FakeAudioWorkletNode.instances).toHaveLength(1));
    const node = FakeAudioWorkletNode.instances[0]!;
    node.port.onmessage?.({ data: new Float32Array(16000).fill(0.5) });
    handler({ state: "Released" });
    await vi.waitFor(() => expect(s.fetchMock).toHaveBeenCalledOnce());

    s.response.resolve({
      ok: true,
      json: async () => ({ text: "from error" }),
    } as unknown as Response);
    await vi.waitFor(() => expect(s.submit).toHaveBeenCalledExactlyOnceWith("from error"));
    expect(s.status.get().state).toBe("error");
    expect(s.setStatus).not.toHaveBeenCalled();
    expect(s.persistenceWrites).toEqual([]);
    await s.ptt.dispose();
  });

  it("cancels an active hold when apply changes the accelerator", async () => {
    const s = setup();
    await s.ptt.apply("CmdOrCtrl+Shift+Space");
    const handler = s.handlers.get("CmdOrCtrl+Shift+Space")!;

    handler({ state: "Pressed" });
    await vi.waitFor(() => expect(FakeAudioWorkletNode.instances).toHaveLength(1));
    const context = FakeAudioContext.instances[0]!;
    const node = FakeAudioWorkletNode.instances[0]!;
    node.port.onmessage?.({ data: new Float32Array(16000).fill(0.5) });

    await s.ptt.apply("CmdOrCtrl+Shift+Space");
    expect(s.track.stop).not.toHaveBeenCalled();

    await s.ptt.apply("Alt+Shift+Space");
    expect(s.track.stop).toHaveBeenCalledOnce();
    expect(context.close).toHaveBeenCalledOnce();
    expect(s.fetchMock).not.toHaveBeenCalled();
    expect(s.submit).not.toHaveBeenCalled();

    handler({ state: "Released" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(s.fetchMock).not.toHaveBeenCalled();
    await s.ptt.dispose();
  });

  it("reports a rejected accelerator as refused and clears it on the next good apply", async () => {
    vi.useFakeTimers();
    try {
      const seen: Array<string | null> = [];
      const s = setup({
        refused: { set: (value) => void seen.push(value) },
        register: async (accelerator) => {
          if (accelerator === "Ctrl+Shift+K") throw new Error("refused");
        },
      });

      const failed = s.ptt.apply("Ctrl+Shift+K");
      await vi.advanceTimersByTimeAsync(2500);
      await failed;
      expect(seen).toEqual(["Ctrl+Shift+K"]);

      await s.ptt.apply("Alt+Space");
      expect(seen).toEqual(["Ctrl+Shift+K", null]);

      await s.ptt.apply("");
      expect(seen.at(-1)).toBeNull();
      await s.ptt.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("ends with nothing refused when A, B, A queue up and only the first A is refused", async () => {
    vi.useFakeTimers();
    try {
      const seen: Array<string | null> = [];
      let tries = 0;
      const s = setup({
        refused: { set: (value) => void seen.push(value) },
        register: async (accelerator) => {
          if (accelerator === "Ctrl+Shift+K" && ++tries <= 6) throw new Error("refused");
        },
      });

      const applies = [
        s.ptt.apply("Ctrl+Shift+K"),
        s.ptt.apply("Alt+Space"),
        s.ptt.apply("Ctrl+Shift+K"),
      ];
      await vi.advanceTimersByTimeAsync(2500);
      await Promise.all(applies);

      expect(s.ptt.current()).toBe("Ctrl+Shift+K");
      expect(seen.at(-1)).toBeNull();
      await s.ptt.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports a hold the STT server refused", async () => {
    const onTranscribeFailed = vi.fn();
    const s = setup({ onTranscribeFailed });
    s.response.resolve(new Response("", { status: 401 }));
    await s.ptt.apply("CmdOrCtrl+Shift+Space");
    const handler = s.handlers.get("CmdOrCtrl+Shift+Space")!;
    handler({ state: "Pressed" });
    await vi.waitFor(() => expect(FakeAudioWorkletNode.instances).toHaveLength(1));
    FakeAudioWorkletNode.instances[0]!.port.onmessage?.({
      data: new Float32Array(16000).fill(0.5),
    });
    await vi.waitFor(() => expect(FakeAudioContext.instances[0]!.resume).toHaveBeenCalled());
    handler({ state: "Released" });

    await vi.waitFor(() => expect(onTranscribeFailed).toHaveBeenCalledOnce());
    expect(s.submit).not.toHaveBeenCalled();
    await s.ptt.dispose();
  });
});

describe("openMicOwnsMic", () => {
  it.each([
    ["idle", false],
    ["listening", true],
    ["asr", true],
    ["fired", true],
    ["error", false],
  ] as const)("%s → %s", (state, owns) => {
    expect(openMicOwnsMic(state)).toBe(owns);
  });
});
