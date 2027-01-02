import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const captured: {
    audioSink?: Parameters<
      typeof import("../../../io/voice/tts/audio-player").createWebAudioSink
    >[0];
    sttVad?: import("../../../io/voice/stt-vad").SttVadOptions;
  } = {};
  const sink = {
    play: vi.fn<
      (
        wav: ArrayBuffer,
        onAmplitude?: (v: number) => void,
        onStart?: (durationMs: number) => void,
      ) => Promise<void>
    >(async () => {}),
    stop: vi.fn(),
  };
  const sttVad = {
    start: vi.fn(async () => undefined),
    stop: vi.fn(),
    dispose: vi.fn(async () => undefined),
  };
  const fetchImpl = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
    async () =>
      ({
        ok: true,
        status: 200,
        headers: new Headers(),
        arrayBuffer: async () => new ArrayBuffer(4),
        blob: async () => new Blob([new ArrayBuffer(4)]),
        json: async () => ({}),
      }) as unknown as Response,
  );
  // The Rust voice-import commands, so the real pick/rename/commit flow runs around them.
  const invoke = vi.fn(async (cmd: string): Promise<unknown> => {
    if (cmd === "import_voice_file") {
      return { id: "import-staged", refPath: "/app-data/import-staged.wav", seedName: "MyVoice" };
    }
    if (cmd === "rename_user_voice") {
      return { id: "myvoice", refPath: "/app-data/myvoice.wav" };
    }
    return undefined;
  });

  return {
    captured,
    sink,
    sttVad,
    fetchImpl,
    invoke,
    isTauri: vi.fn(() => false),
    createWebAudioSink: vi.fn<
      typeof import("../../../io/voice/tts/audio-player").createWebAudioSink
    >((options) => {
      captured.audioSink = options;
      return sink;
    }),
    createSttVad: vi.fn<typeof import("../../../io/voice/stt-vad").createSttVad>((options) => {
      captured.sttVad = options;
      return sttVad;
    }),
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
vi.mock("../../../tauri-env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../tauri-env")>()),
  isTauri: mocks.isTauri,
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));

import type { FillerConfig, FillerPool } from "../../../config/validators/filler";
import type { EndpointsConfig, ExpressArgs, UtteranceIdentity } from "../../../contract";
import { createTurnLog } from "../../../dispatcher/turn/turn";
import { TTS_ADAPTERS } from "../../../io/voice/tts-providers/tts-adapters";
import {
  createSpeakerSelection,
  localStorageSpeakerStorage,
  localStorageUserSpeakerStorage,
  type SpeakerOption,
} from "../../../io/voice/voices/speaker-selection";
import { createVoiceImportFlow } from "../../../io/voice/voices/voice-import-flow";
import type { CustomEmotions } from "../../../settings/voice/filler-emotions";
import type { VoiceInputStatusSnapshot } from "../../../ui/chips/voice-input-status";
import { type VoicePipeline, wireVoicePipeline } from "./wire-voice-pipeline";

const IDENTITY: UtteranceIdentity = { turn_id: "7", event_name: "user.text_submitted" };
const CAPTION = "囁くような小さな声で。";
const noopLog = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

function okResponse(): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    arrayBuffer: async () => new ArrayBuffer(4),
    blob: async () => new Blob([new ArrayBuffer(4)]),
    json: async () => ({}),
  } as unknown as Response;
}

function fillerPool(overrides: Partial<FillerPool> = {}): FillerPool {
  return {
    first: [],
    sleep_talk: [],
    wake_light: [],
    wake_deep: [],
    repeat: [],
    long_wait: [],
    tool: {},
    timeout: [],
    unreachable: [],
    threads_open: [],
    threads_raise: [],
    ask_allow: [],
    ask_choose: [],
    ask_allow_interject: [],
    ask_choose_interject: [],
    resume: [],
    quit_confirm: [],
    ...overrides,
  };
}

// In-memory Storage stand-in shared by two speakerSelection instances, so they behave like the
// same localStorage two real windows would share (jsdom/window are not available in this file's
// node test environment).
function sharedLocalStorage(): Storage {
  const backing = new Map<string, string>();
  return {
    getItem: (key: string) => backing.get(key) ?? null,
    setItem: (key: string, value: string) => void backing.set(key, value),
    removeItem: (key: string) => void backing.delete(key),
    clear: () => backing.clear(),
    key: () => null,
    get length() {
      return backing.size;
    },
  } as Storage;
}

function endpoints(overrides: Partial<EndpointsConfig> = {}): EndpointsConfig {
  return {
    chat_base_url: "http://chat.test/v1",
    stt_base_url: "http://stt.test/v1",
    tts_base_url: "http://tts.test",
    tts_model: "irodori-tts",
    ...overrides,
  };
}

// Fetch calls the synth path makes: POST {tts_base_url}/v1/audio/speech.
function synthCalls(): Array<[string, RequestInit]> {
  return mocks.fetchImpl.mock.calls.filter(([url]) => String(url).endsWith("/v1/audio/speech"));
}

function synthInputs(): string[] {
  return synthCalls().map(([, init]) => JSON.parse(init.body as string).input);
}

function plays(): number {
  return mocks.sink.play.mock.calls.length;
}

// Yields the macrotask queue, which is where a settled fetch and its playback land.
async function drainTimers(cycles: number): Promise<void> {
  for (let i = 0; i < cycles; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

type SetupOptions = {
  isDozing?: () => boolean;
  isStrolling?: () => boolean;
  isWritten?: (identity?: UtteranceIdentity) => boolean;
  getActive?: () => SpeakerOption;
  ttsParams?: () => Record<string, Record<string, number>>;
  emotions?: FillerConfig["emotions"];
  customEmotions?: CustomEmotions;
};

const wired: VoicePipeline[] = [];

function setup(over: SetupOptions = {}) {
  let currentEndpoints = endpoints();
  let fillerConfig: FillerConfig = {
    gap_ms: 1_000,
    gap_jitter_ms: 100,
    max_repeats: 3,
    gap_growth: 2,
    long_wait_ms: 40000,
    ...(over.emotions === undefined ? {} : { emotions: over.emotions }),
    pools: { ja: fillerPool({ first: ["first"], repeat: ["repeat"] }) },
  };
  const fillerSettings = {
    enabled: true,
    language: "ja" as const,
    customPools: {},
    customEmotions: over.customEmotions ?? {},
  };
  let ttsEnabled = true;
  let ttsApiKey = "tts-key";
  let gain = 2;
  let silenceMs = 1_500;
  let bargeIn = false;
  let activeSpeaker: SpeakerOption = { id: "speaker-a", ref_url: "/speaker-a.wav" };
  const renderer = {
    setMouthOpen: vi.fn(),
    stopMouth: vi.fn(),
    showFace: vi.fn(() => ({ release: vi.fn(), releaseAfterHold: vi.fn() })),
    showFaceIfResting: vi.fn((_signal: { id: string }) => ({
      release: vi.fn(),
      releaseAfterHold: vi.fn(),
    })),
    showFaceBeneath: vi.fn(() => ({ release: vi.fn(), releaseAfterHold: vi.fn() })),
    playMotion: vi.fn(() => null),
    endStateMotion: vi.fn(),
    setAttentionPhase: vi.fn(),
    showReactionMark: vi.fn(),
  };
  const surfaces = {
    beginSpeech: vi.fn(),
    pushSpeech: vi.fn(),
    endSpeech: vi.fn(),
    finishSpeech: vi.fn(),
    restoreSpeech: vi.fn(),
    speechPlayback: vi.fn(),
  };
  const getSttApiKey = async () => "stt-key";
  const onVoiceSegment = vi.fn();
  const onUtteranceStart = vi.fn();
  const onUtteranceEnd = vi.fn();
  const onBargeIn = vi.fn();
  const onSpeechActive = vi.fn();
  const voiceStatus = {
    state: "idle" as VoiceInputStatusSnapshot["state"],
    detail: "",
    visible: false,
  };
  let voiceStatusListener: ((snapshot: VoiceInputStatusSnapshot) => void) | null = null;
  const voiceInputStatus = {
    set: vi.fn(),
    get: () => ({ ...voiceStatus }),
    subscribe: vi.fn((cb: (snapshot: VoiceInputStatusSnapshot) => void) => {
      voiceStatusListener = cb;
      return () => {
        voiceStatusListener = null;
      };
    }),
  };

  const voice = wireVoicePipeline({
    renderer,
    surfaces,
    turnLog: createTurnLog(),
    getEndpoints: () => currentEndpoints,
    getFillerConfig: () => fillerConfig,
    getTtsApiKey: async () => ttsApiKey,
    getSttApiKey,
    ttsSettings: { get: () => ({ enabled: ttsEnabled }) },
    oneVoiceSettings: { get: () => ({ enabled: false }) },
    lipsyncSettings: { get: () => ({ gain }) },
    fillerSettings: { get: () => fillerSettings },
    readingsSettings: { get: () => ({ text: "" }) },
    ttsParamsSettings: { get: over.ttsParams ?? (() => ({})) },
    vadSettings: { get: () => ({ silenceMs, bargeIn }) },
    speakerSelection: { getActive: over.getActive ?? (() => activeSpeaker) },
    getServerVoiceSchema: () => undefined,
    refreshVoiceList: async () => ({ kind: "skipped" }),
    checkTtsServer: async () => null,
    voiceInputStatus,
    onVoiceSegment,
    onUtteranceStart,
    onUtteranceEnd,
    onBargeIn,
    onSpeechActive,
    isDozing: over.isDozing ?? (() => false),
    isStrolling: over.isStrolling ?? (() => false),
    isWritten: over.isWritten ?? (() => false),
  });
  wired.push(voice);

  return {
    voice,
    renderer,
    surfaces,
    fillerSettings,
    getSttApiKey,
    onVoiceSegment,
    onUtteranceStart,
    onUtteranceEnd,
    onBargeIn,
    onSpeechActive,
    voiceInputStatus,
    setVoiceStatus: (next: VoiceInputStatusSnapshot["state"]) => {
      voiceStatus.state = next;
      voiceStatusListener?.({
        state: next,
        detail: "",
        visible: next !== "idle",
      });
    },
    setEndpoints: (next: EndpointsConfig) => {
      currentEndpoints = next;
    },
    setFillerConfig: (next: FillerConfig) => {
      fillerConfig = next;
    },
    setTtsEnabled: (enabled: boolean) => {
      ttsEnabled = enabled;
    },
    setTtsKey: (key: string) => {
      ttsApiKey = key;
    },
    setGain: (next: number) => {
      gain = next;
    },
    setSilenceMs: (next: number) => {
      silenceMs = next;
    },
    setBargeIn: (next: boolean) => {
      bargeIn = next;
    },
    setActiveSpeaker: (next: SpeakerOption) => {
      activeSpeaker = next;
    },
  };
}

type Setup = ReturnType<typeof setup>;

describe("wireVoicePipeline", () => {
  beforeEach(() => {
    delete mocks.captured.audioSink;
    delete mocks.captured.sttVad;
    mocks.fetchImpl.mockImplementation(async () => okResponse());
    mocks.sink.play.mockImplementation(async () => {});
    mocks.sink.stop.mockImplementation(() => {});
    vi.stubGlobal("fetch", mocks.fetchImpl);
  });

  afterEach(() => {
    for (const voice of wired.splice(0)) voice.dispose();
    vi.unstubAllGlobals();
  });

  it("skips synth when TTS is off, the server is unset, or no speaker is selected", async () => {
    const state = setup();
    const { speechPlayback } = state.voice;

    // A filler phrase cached while TTS was on must still skip once TTS is switched off.
    await speechPlayback.speakAsideAndWait("first", "first");
    expect(synthCalls()).toHaveLength(1);

    state.setTtsEnabled(false);
    await speechPlayback.speakAsideAndWait("first", "first");
    await speechPlayback.speakAsideAndWait("off", "first");

    state.setTtsEnabled(true);
    state.setEndpoints(endpoints({ tts_base_url: "" }));
    await speechPlayback.speakAsideAndWait("missing base", "first");

    state.setEndpoints(endpoints());
    state.setActiveSpeaker({ id: "", ref_url: "/missing.wav" });
    await speechPlayback.speakAsideAndWait("missing speaker", "first");

    // None of the skip paths may have reached the network.
    expect(synthCalls()).toHaveLength(1);
  });

  it("writes the reply and the filler that open during a Focus, and speaks the next line after it", async () => {
    let written = true;
    const state = setup({ isWritten: () => written });

    state.voice.speechPlayback.onSpeech("During.", IDENTITY);
    state.voice.speechPlayback.speakAside("Hmm.", "first");
    await drainTimers(5);
    expect(state.surfaces.beginSpeech.mock.calls).toEqual([
      [IDENTITY, { written: true }],
      [undefined, { aside: true, written: true }],
    ]);
    expect(state.surfaces.pushSpeech.mock.calls.map(([text]) => text)).toEqual(["During.", "Hmm."]);
    expect(synthCalls()).toEqual([]);

    written = false;
    state.voice.speechPlayback.onSpeech("After.", IDENTITY);
    await drainTimers(5);
    expect(synthInputs()).toEqual(["After."]);
  });

  it("reports voiceAvailable from TTS enabled, URL presence, and server reach", async () => {
    const state = setup();
    expect(typeof state.voice.voiceAvailable).toBe("function");
    expect(state.voice.voiceAvailable()).toBe(true);

    state.setTtsEnabled(false);
    expect(state.voice.voiceAvailable()).toBe(false);
    state.setTtsEnabled(true);

    state.setEndpoints(endpoints({ tts_base_url: "" }));
    expect(state.voice.voiceAvailable()).toBe(false);
    state.setEndpoints(endpoints());
    expect(state.voice.voiceAvailable()).toBe(true);

    // Network failure marks the TTS server unreachable until reconnect or a later ok reach.
    mocks.fetchImpl.mockImplementation(async () => {
      throw new TypeError("fetch failed");
    });
    await state.voice.speechPlayback.speakAsideAndWait("Are you there?", "first");
    expect(state.voice.voiceAvailable()).toBe(false);

    mocks.fetchImpl.mockImplementation(async () => okResponse());
    expect(await state.voice.reconnectTts()).toBe(true);
    expect(state.voice.voiceAvailable()).toBe(true);
  });

  it("reports voiceStatus as on, off, or unreachable", async () => {
    const state = setup();
    expect(state.voice.voiceStatus?.()).toBe("on");

    state.setTtsEnabled(false);
    expect(state.voice.voiceStatus?.()).toBe("off");
    state.setTtsEnabled(true);

    state.setEndpoints(endpoints({ tts_base_url: "" }));
    expect(state.voice.voiceStatus?.()).toBe("off");
    state.setEndpoints(endpoints());
    expect(state.voice.voiceStatus?.()).toBe("on");

    mocks.fetchImpl.mockImplementation(async () => {
      throw new TypeError("fetch failed");
    });
    await state.voice.speechPlayback.speakAsideAndWait("Are you there?", "first");
    expect(state.voice.voiceStatus?.()).toBe("unreachable");
  });

  it("reports voice off once a sentence found no voice for her", async () => {
    const state = setup();
    state.setActiveSpeaker({ id: "", ref_url: "" });
    // Nothing has looked for her voice yet: the list may still be on its way.
    expect(state.voice.voiceStatus?.()).toBe("on");

    await state.voice.speechPlayback.speakAsideAndWait("Hello?", "first");

    expect(state.voice.voiceStatus?.()).toBe("off");
    expect(state.voice.voiceAvailable()).toBe(false);
  });

  it("keeps voice unreachable while the server is down and no voice was found", async () => {
    const state = setup();
    mocks.fetchImpl.mockImplementation(async () => {
      throw new TypeError("fetch failed");
    });
    await state.voice.speechPlayback.speakAsideAndWait("Are you there?", "first");
    state.setActiveSpeaker({ id: "", ref_url: "" });
    await state.voice.speechPlayback.speakAsideAndWait("Still there?", "first");

    expect(state.voice.voiceStatus?.()).toBe("unreachable");
  });

  // A skip is silent by contract: reaching the listener here would surface a synth-failure notice
  // for the very conditions (toggle off, no server, no voice) that are not failures.
  it.each([
    { name: "TTS is off", apply: (state: Setup) => state.setTtsEnabled(false) },
    {
      name: "the server is unset",
      apply: (state: Setup) => state.setEndpoints(endpoints({ tts_base_url: "" })),
    },
    {
      name: "no speaker is selected",
      apply: (state: Setup) => state.setActiveSpeaker({ id: "", ref_url: "/missing.wav" }),
    },
  ])("skips silently without a synth-failure notice when $name", async ({ apply }) => {
    const state = setup();
    const synthFailure = vi.fn();
    state.voice.onSynthFailure(synthFailure);
    apply(state);

    state.voice.turnOutput.speak("hello", IDENTITY);

    await vi.waitFor(() => expect(state.onUtteranceEnd.mock.calls).toHaveLength(1));
    expect(synthFailure).not.toHaveBeenCalled();
    expect(synthCalls()).toHaveLength(0);
  });

  it("routes synth to the TTS server with the model, the active speaker as voice, and the live key", async () => {
    const state = setup();
    state.setActiveSpeaker({ id: "ナツメ", ref_url: "/natsume.wav" });

    await state.voice.speechPlayback.speakAsideAndWait("hello", "first");

    expect(synthCalls()).toHaveLength(1);
    const [url, init] = synthCalls()[0];
    expect(url).toBe("http://tts.test/v1/audio/speech");
    expect(JSON.parse(init.body as string)).toEqual({
      input: "hello",
      response_format: "wav",
      model: "irodori-tts",
      voice: "ナツメ",
      speed: 1,
      irodori: { num_steps: 40 },
    });
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tts-key");

    // The key is resolved per request, not captured when the pipeline is wired.
    state.setTtsKey("tts-key-2");
    await state.voice.speechPlayback.speakAsideAndWait("world", "first");
    const [, second] = synthCalls()[1];
    expect((second.headers as Record<string, string>).Authorization).toBe("Bearer tts-key-2");
  });

  it("a cue's voice reaches the next sentence's request body and not the one after", async () => {
    const state = setup();
    state.voice.turnOutput.cueWithSpeech({ voice: { style_caption: CAPTION } });
    state.voice.turnOutput.speak("hello. Bye.", IDENTITY);

    await vi.waitFor(() => expect(synthCalls()).toHaveLength(2));
    const bodies = synthCalls().map(([, init]) => JSON.parse(init.body as string));
    expect(bodies[0].irodori).toEqual({ num_steps: 40, style_caption: CAPTION });
    expect(bodies[1].irodori).toEqual({ num_steps: 40 });
  });

  it("a schema-failing voice leaves the request plain and still plays its sentence, emotion and motion", async () => {
    const state = setup();
    state.voice.turnOutput.cueWithSpeech({
      emotion_id: "happy",
      motion_id: "wave",
      voice: { style_caption: 5 },
    } as unknown as ExpressArgs);
    state.voice.turnOutput.speak("hello.", IDENTITY);

    await vi.waitFor(() => expect(synthCalls()).toHaveLength(1));
    const body = JSON.parse(synthCalls()[0][1].body as string);
    expect(body.irodori).toEqual({ num_steps: 40 });
    expect(plays()).toBe(1);
    expect(state.renderer.showFace).toHaveBeenCalledWith({ id: "happy" });
    expect(state.renderer.playMotion).toHaveBeenCalledWith({ id: "wave" });

    state.voice.turnOutput.cueWithSpeech({ voice: { style_caption: CAPTION } });
    state.voice.turnOutput.speak("again.", IDENTITY);
    await vi.waitFor(() => expect(synthCalls()).toHaveLength(2));
    expect(JSON.parse(synthCalls()[1][1].body as string).irodori).toEqual({
      num_steps: 40,
      style_caption: CAPTION,
    });
  });

  it("sends the voice only when the cue's voice_spec_id matches the adapter's spec", async () => {
    const state = setup();
    state.voice.turnOutput.cueWithSpeech({
      voice: { style_caption: CAPTION },
      voice_spec_id: "stale",
    });
    state.voice.turnOutput.speak("hello.", IDENTITY);
    await vi.waitFor(() => expect(synthCalls()).toHaveLength(1));
    expect(JSON.parse(synthCalls()[0][1].body as string).irodori).toEqual({ num_steps: 40 });

    state.voice.turnOutput.cueWithSpeech({
      voice: { style_caption: CAPTION },
      voice_spec_id: TTS_ADAPTERS.irodori.voiceSpec({ model: "irodori-tts" })?.id,
    });
    state.voice.turnOutput.speak("again.", IDENTITY);
    await vi.waitFor(() => expect(synthCalls()).toHaveLength(2));
    expect(JSON.parse(synthCalls()[1][1].body as string).irodori).toEqual({
      num_steps: 40,
      style_caption: CAPTION,
    });
  });

  it.each([
    {
      name: "the TTS model changes",
      apply: (state: Setup) => state.setEndpoints(endpoints({ tts_model: "another-model" })),
    },
    {
      name: "the active speaker changes",
      apply: (state: Setup) =>
        state.setActiveSpeaker({ id: "speaker-b", ref_url: "/speaker-b.wav" }),
    },
    {
      name: "the clip behind the active voice is replaced",
      apply: (state: Setup) =>
        state.setActiveSpeaker({ id: "speaker-a", ref_url: "/speaker-a.wav", revision: 1 }),
    },
  ])("re-synthesizes cached filler audio when $name", async ({ apply }) => {
    const state = setup();
    await state.voice.speechPlayback.speakAsideAndWait("first", "first");
    await state.voice.speechPlayback.speakAsideAndWait("first", "first");
    expect(synthCalls()).toHaveLength(1);

    apply(state);
    await state.voice.speechPlayback.speakAsideAndWait("first", "first");
    expect(synthCalls()).toHaveLength(2);
  });

  it("re-synthesizes cached filler audio when the character's TTS params change", async () => {
    let stored: Record<string, Record<string, number>> = {};
    const state = setup({ ttsParams: () => stored });

    await state.voice.speechPlayback.speakAsideAndWait("first", "first");
    expect(synthCalls()).toHaveLength(1);

    await state.voice.speechPlayback.speakAsideAndWait("first", "first");
    expect(synthCalls()).toHaveLength(1);

    stored = { irodori: { speed: 1.2, num_steps: 20 } };
    await state.voice.speechPlayback.speakAsideAndWait("first", "first");
    expect(synthCalls()).toHaveLength(2);
    expect(JSON.parse(synthCalls()[1][1].body as string)).toEqual({
      input: "first",
      response_format: "wav",
      model: "irodori-tts",
      voice: "speaker-a",
      speed: 1.2,
      irodori: { num_steps: 20 },
    });
  });

  it("re-synthesizes filler after commitVoiceImport re-imports the already-active voice in another window", async () => {
    // Two independent speakerSelection instances sharing one localStorage — stand-ins for the
    // settings window (A, performs the re-import) and the pet window (B, owns the filler cache).
    const storage = sharedLocalStorage();
    vi.stubGlobal("localStorage", storage);
    const storageOpts = () => ({
      storage: localStorageSpeakerStorage(),
      userStorage: localStorageUserSpeakerStorage(),
    });

    // Seed the prior import directly — the event under test is the re-import below, not this setup.
    const windowA = createSpeakerSelection({ defaultValue: "", ...storageOpts() });
    windowA.addUserOption({
      id: "myvoice",
      label: "My Voice",
      ref_url: "/myvoice-v1.wav",
      source: "user",
    });
    windowA.select("myvoice");
    const { pickVoiceImport: pickOnWindowA, commitVoiceImport: commitOnWindowA } =
      createVoiceImportFlow({
        getEndpoints: () => ({ tts_base_url: "http://tts.test" }),
        speakerSelection: windowA,
        log: noopLog,
      });

    // Window B loads the already-persisted option at construction time, same as opening the
    // pet window after a voice was imported in a prior session.
    const windowB = createSpeakerSelection({ defaultValue: "", ...storageOpts() });
    // Production wires speakerSelection.subscribe(broadcastSettings), which (via the bridge and
    // the other window's onSettingsChanged, see wire-window-sync.ts) ends in the other window's
    // reloadFromStorage() — that glue is covered by settings-window.test.ts/wire-window-sync.test.ts.
    // Standing in for it directly here keeps this test scoped to what actually broke: window B
    // is only ever woken through window A's own subscriber, never by an unconditional reload.
    let windowAChanged = false;
    windowA.subscribe(() => {
      windowAChanged = true;
      windowB.reloadFromStorage();
    });

    const state = setup({ getActive: () => windowB.getActive() });

    await state.voice.speechPlayback.speakAsideAndWait("first", "first");
    await state.voice.speechPlayback.speakAsideAndWait("first", "first");
    expect(synthCalls()).toHaveLength(1);

    // Window A re-imports "myvoice" under the same name it is already active under — same id,
    // new clip, no selection change. This is the #506 scenario: re-importing the active voice.
    const staged = (await pickOnWindowA())!.stagedId;
    await commitOnWindowA(staged, "myvoice");

    // The store must have notified its own subscribers — without that, nothing wakes window B.
    expect(windowAChanged).toBe(true);

    await state.voice.speechPlayback.speakAsideAndWait("first", "first");
    expect(synthCalls()).toHaveLength(2);
  });

  it("drops cached filler audio only for the phrase an edit removed from the pool", async () => {
    const state = setup();

    await state.voice.speechPlayback.speakAsideAndWait("first", "first");
    await state.voice.speechPlayback.speakAsideAndWait("repeat", "repeat");
    expect(synthCalls()).toHaveLength(2);

    state.setFillerConfig({
      gap_ms: 1_000,
      gap_jitter_ms: 100,
      max_repeats: 3,
      gap_growth: 2,
      long_wait_ms: 40000,
      pools: { ja: fillerPool({ first: ["first"], repeat: ["another"] }) },
    });

    // The untouched phrase keeps its audio.
    await state.voice.speechPlayback.speakAsideAndWait("first", "first");
    expect(synthCalls()).toHaveLength(2);

    // The edited-out phrase lost its audio: back in the pool, it synthesizes again.
    state.setFillerConfig({
      gap_ms: 1_000,
      gap_jitter_ms: 100,
      max_repeats: 3,
      gap_growth: 2,
      long_wait_ms: 40000,
      pools: { ja: fillerPool({ first: ["first"], repeat: ["repeat"] }) },
    });
    await state.voice.speechPlayback.speakAsideAndWait("repeat", "repeat");
    expect(synthCalls()).toHaveLength(3);
  });

  it("reads the sink gain, the synth cap, and the VAD silence from live settings", async () => {
    const state = setup();
    const sinkOptions = mocks.captured.audioSink!;
    expect(sinkOptions.getGain!()).toBe(2);
    state.setGain(5);
    expect(sinkOptions.getGain!()).toBe(5);

    // The cap is evaluated per drain: with one request unanswered, a cap of 3 lets two more start.
    const pending: Array<(res: Response) => void> = [];
    mocks.fetchImpl.mockImplementation(
      () => new Promise<Response>((resolve) => pending.push(resolve)),
    );
    state.voice.turnOutput.speak("one. Two.", IDENTITY);
    await vi.waitFor(() => expect(synthCalls()).toHaveLength(1));

    state.setEndpoints(endpoints({ tts_max_inflight: 3 }));
    state.voice.turnOutput.speak("three. Four.", IDENTITY);
    await vi.waitFor(() => expect(synthCalls()).toHaveLength(3));
    for (const resolve of pending) resolve(okResponse());

    const engine = await state.voice.createSttEngine();
    expect(engine).toBe(mocks.sttVad);
    const sttOptions = mocks.captured.sttVad!;
    expect(sttOptions.silenceMs!()).toBe(1_500);
    state.setSilenceMs(900);
    expect(sttOptions.silenceMs!()).toBe(900);
  });

  describe("backend utterance lifecycle", () => {
    it("reports a backend utterance's start and complete end with its identity", async () => {
      const state = setup();

      state.voice.turnOutput.speak("こんにちは。", IDENTITY);

      await vi.waitFor(() => expect(state.onUtteranceEnd.mock.calls).toHaveLength(1));
      expect(state.onUtteranceStart.mock.calls).toEqual([[IDENTITY]]);
      expect(state.onUtteranceEnd.mock.calls).toEqual([["complete", undefined, IDENTITY]]);
    });

    it("speaks thinking filler as an aside, not as tracked backend speech", async () => {
      const state = setup();

      state.voice.turnOutput.thinkingStart(1);

      await vi.waitFor(() => expect(synthInputs()).toEqual(["first"]));
      expect(state.surfaces.beginSpeech.mock.calls).toEqual([[undefined, { aside: true }]]);
      expect(state.onUtteranceStart).not.toHaveBeenCalled();
      state.voice.turnOutput.thinkingEnd(1);
    });

    it.each([
      { depth: "light" as const, wakeTier: "wake_light", wakeLine: "light waking line" },
      { depth: "deep" as const, wakeTier: "wake_deep", wakeLine: "deep waking line" },
    ])("speaks the sleep-talk line while dozing and $wakeTier only after wake", async ({
      depth,
      wakeTier,
      wakeLine,
    }) => {
      const state = setup({ isDozing: () => true });
      state.setFillerConfig({
        gap_ms: 1_000,
        gap_jitter_ms: 100,
        max_repeats: 3,
        gap_growth: 2,
        long_wait_ms: 40000,
        pools: {
          ja: fillerPool({ sleep_talk: ["sleep talk line"], [wakeTier]: [wakeLine] }),
        },
      });

      state.voice.turnOutput.thinkingStart(1);
      expect(state.voice.turnOutput.hasFiller()).toBe(true);
      await drainTimers(5);
      expect(synthInputs()).toEqual(["sleep talk line"]);

      state.voice.wake(depth);
      await vi.waitFor(() => expect(synthInputs()).toEqual(["sleep talk line", wakeLine]));
      state.voice.turnOutput.thinkingEnd(1);
    });
  });

  it("arms the filler loop's next phrase when playback ends", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const state = setup();
      state.setFillerConfig({
        gap_ms: 0,
        gap_jitter_ms: 0,
        max_repeats: 1,
        gap_growth: 1,
        long_wait_ms: 40000,
        pools: { ja: fillerPool({ first: ["first"], repeat: ["repeat"] }) },
      });

      state.voice.turnOutput.thinkingStart(1);

      await vi.advanceTimersByTimeAsync(0);
      expect(synthInputs()).toEqual(["first", "repeat"]);
      state.voice.turnOutput.thinkingEnd(1);
    } finally {
      vi.useRealTimers();
    }
  });

  // Fake timers keep the gap and the long wait on their measured boundaries, not on waitFor's poll.
  // A repeat phrase is cache-hit, so playback count (not synth count) is what the schedule moves.
  it("waits the configured gap before the next filler and grows it per repeat", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const state = setup();
      state.setFillerConfig({
        gap_ms: 2000,
        gap_jitter_ms: 0,
        max_repeats: 3,
        gap_growth: 2,
        long_wait_ms: 9000,
        pools: { ja: fillerPool({ first: ["first"], repeat: ["repeat"] }) },
      });

      state.voice.turnOutput.thinkingStart(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(plays()).toBe(1);

      await vi.advanceTimersByTimeAsync(1999);
      expect(plays()).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(plays()).toBe(2);

      // The second repeat is backed off by gap_growth: 2000 ms × 2.
      await vi.advanceTimersByTimeAsync(3999);
      expect(plays()).toBe(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(plays()).toBe(3);

      state.voice.turnOutput.thinkingEnd(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("holds the long wait before speaking its phrase", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const state = setup();
      state.setFillerConfig({
        gap_ms: 2000,
        gap_jitter_ms: 0,
        max_repeats: 0,
        gap_growth: 2,
        long_wait_ms: 9000,
        pools: { ja: fillerPool({ first: ["first"], long_wait: ["later"] }) },
      });

      state.voice.turnOutput.thinkingStart(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(plays()).toBe(1);

      await vi.advanceTimersByTimeAsync(8999);
      expect(plays()).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(plays()).toBe(2);
      expect(synthInputs()).toEqual(["first", "later"]);

      state.voice.turnOutput.thinkingEnd(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("builds the STT engine and synth requests from live endpoints through the desktop fetch", async () => {
    const desktopFetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () =>
      okResponse(),
    );
    mocks.isTauri.mockReturnValue(true);
    vi.stubGlobal("fetchCORS", desktopFetch);
    const state = setup();
    const snapshot = endpoints({ stt_base_url: "http://snapshot.test/v1" });
    state.setEndpoints(snapshot);

    const engine = await state.voice.createSttEngine();
    const options = mocks.captured.sttVad!;

    expect(engine).toBe(mocks.sttVad);
    // Tauri selects the CORS-bypassing fetch; the webview's own fetch is never the request path.
    expect(options.fetch).toBe(desktopFetch);
    expect((options.config as () => EndpointsConfig)()).toEqual(snapshot);

    // A settings-UI override applied after the engine was created must be read on the next
    // resolve — the bug this locks was the engine capturing a static snapshot at construction.
    const overridden = endpoints({ stt_base_url: "http://override.test/v1" });
    state.setEndpoints(overridden);
    expect((options.config as () => EndpointsConfig)()).toEqual(overridden);

    expect(options.getApiKey).toBe(state.getSttApiKey);
    options.onSpeechActive!();
    expect(state.onSpeechActive.mock.calls).toHaveLength(1);
    options.onVoiceSegment("transcript");
    options.onState!("error", "detail");
    expect(state.onVoiceSegment.mock.calls).toEqual([["transcript"]]);
    expect(state.voiceInputStatus.set.mock.calls).toEqual([["error", "detail"]]);

    // The synth path takes the same selected fetch, never the webview's global fetch.
    state.voice.turnOutput.speak("hello", IDENTITY);
    await vi.waitFor(() =>
      expect(
        desktopFetch.mock.calls.filter(([url]) => String(url).endsWith("/v1/audio/speech")),
      ).toHaveLength(1),
    );
    const [, init] = desktopFetch.mock.calls.find(([url]) =>
      String(url).endsWith("/v1/audio/speech"),
    )!;
    expect(JSON.parse((init as RequestInit).body as string).input).toBe("hello");
    expect(mocks.fetchImpl).not.toHaveBeenCalled();
  });

  it("cuts the reply at the sink on a barge-in read from live settings", async () => {
    const state = setup();
    await state.voice.createSttEngine();
    const sttOptions = mocks.captured.sttVad!;
    // Leave the sentence unanswered, so it is still owed when the user talks.
    const pending: Array<(res: Response) => void> = [];
    mocks.fetchImpl.mockImplementation(
      () => new Promise<Response>((resolve) => pending.push(resolve)),
    );

    state.setBargeIn(true);
    state.voice.turnOutput.delta("여기 있어.", IDENTITY);
    state.voice.turnOutput.end();
    await vi.waitFor(() => expect(synthCalls()).toHaveLength(1));
    expect(state.voice.turnOutput.hasOutstandingSpeech()).toBe(true);

    sttOptions.onSpeechActive!();

    expect(state.onBargeIn.mock.calls).toHaveLength(1);
    expect(mocks.sink.stop).toHaveBeenCalledOnce();
    expect(state.voice.turnOutput.hasOutstandingSpeech()).toBe(false);
    for (const resolve of pending) resolve(okResponse());
    await drainTimers(2);
    expect(mocks.sink.play).not.toHaveBeenCalled();

    expect(state.voice.turnOutput.hasFiller()).toBe(true);
    state.fillerSettings.enabled = false;
    expect(state.voice.turnOutput.hasFiller()).toBe(false);
    state.fillerSettings.enabled = true;
    state.setFillerConfig({
      gap_ms: 1_000,
      gap_jitter_ms: 100,
      max_repeats: 3,
      gap_growth: 2,
      long_wait_ms: 40000,
      pools: { ja: fillerPool({ long_wait: ["still working on it"] }) },
    });
    expect(state.voice.turnOutput.hasFiller()).toBe(true);
  });

  it("holds the listening attention phase only while push-to-talk is held", () => {
    const state = setup();

    state.setVoiceStatus("listening");
    state.setVoiceStatus("idle");
    state.voice.setPushToTalkHeld(true);
    state.voice.setPushToTalkHeld(false);
    state.setVoiceStatus("listening");

    expect(state.renderer.setAttentionPhase.mock.calls).toEqual([
      ["listening", true],
      ["listening", false],
    ]);
  });

  it("silences the sink when the pipeline is disposed", async () => {
    const { voice } = setup();
    voice.turnOutput.thinkingStart(1);
    await vi.waitFor(() => expect(synthCalls()).toHaveLength(1));

    voice.dispose();

    expect(mocks.sink.stop).toHaveBeenCalledOnce();
  });

  it("drives the speaking attention phase from reportAudioOwed", async () => {
    const state = setup();
    state.voice.turnOutput.speak("hello.", IDENTITY);
    await vi.waitFor(() => expect(state.surfaces.finishSpeech).toHaveBeenCalled());

    expect(state.renderer.setAttentionPhase.mock.calls).toEqual([
      ["speaking", false],
      ["speaking", true],
      ["speaking", false],
      ["speaking", false],
    ]);
  });

  it("drives the listening attention phase from the STT engine's user speech", async () => {
    const state = setup();
    await state.voice.createSttEngine();
    const options = mocks.captured.sttVad!;
    expect(typeof options.onUserSpeech).toBe("function");

    options.onUserSpeech!(true);
    options.onUserSpeech!(false);

    expect(state.renderer.setAttentionPhase.mock.calls).toEqual([
      ["listening", true],
      ["listening", false],
    ]);
  });

  it("keeps listening attention held while VAD speech or push-to-talk is active", async () => {
    const state = setup();
    await state.voice.createSttEngine();
    const options = mocks.captured.sttVad!;

    options.onUserSpeech!(true);
    state.voice.setPushToTalkHeld(true);
    options.onUserSpeech!(false);
    state.voice.setPushToTalkHeld(false);
    expect(state.renderer.setAttentionPhase.mock.calls).toEqual([
      ["listening", true],
      ["listening", false],
    ]);

    state.voice.setPushToTalkHeld(true);
    options.onUserSpeech!(true);
    state.voice.setPushToTalkHeld(false);
    state.voice.dispose();
    expect(state.renderer.setAttentionPhase.mock.calls).toEqual([
      ["listening", true],
      ["listening", false],
      ["listening", true],
      ["listening", false],
    ]);
  });

  it("speaks a filler line with the character's own emotion in the synth request and on her face, and shows no line face for the doze and wake kinds", async () => {
    const state = setup({
      emotions: { first: "happy", sleep_talk: "sleepy", wake_light: "relaxed", wake_deep: "sad" },
      customEmotions: { first: "sad" },
    });
    mocks.sink.play.mockImplementation(async (_wav, _onAmplitude, onStart) => {
      onStart?.(1000);
    });

    await state.voice.speechPlayback.speakAsideAndWait("Hm.", "first");
    expect(JSON.parse(synthCalls()[0][1].body as string).input).toBe("<soft>[sad]Hm.</soft>");
    expect(state.renderer.showFaceIfResting.mock.calls).toEqual([[{ id: "sad" }]]);

    for (const [tier, text, tagged] of [
      ["sleep_talk", "Zzz.", "<soft>[sleepy, groggy]Zzz.</soft>"],
      ["wake_light", "Morning.", "[relaxed]Morning."],
      ["wake_deep", "Up.", "<soft>[sad]Up.</soft>"],
    ] as const) {
      await state.voice.speechPlayback.speakAsideAndWait(text, tier);
      const calls = synthCalls();
      expect(JSON.parse(calls[calls.length - 1][1].body as string).input).toBe(tagged);
    }
    expect(state.renderer.showFaceIfResting.mock.calls).toEqual([[{ id: "sad" }]]);
  });
});
