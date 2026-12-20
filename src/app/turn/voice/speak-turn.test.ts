import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FillerPool } from "../../../config/validators/filler";
import type { FillerLoop } from "../../../io/voice/filler/filler-loop";
import { fillerPool } from "../../../io/voice/filler/filler-test-helpers";
import type { SpeechPlayback } from "../../../io/voice/tts/speech-playback";
import { createFaceLeases } from "../../../renderer/expression/face-leases";
import { createSpeakTurn } from "./speak-turn";

function createFakes() {
  const speech = { outstanding: false };
  const speechPlayback = {
    onSpeechDelta: vi.fn<SpeechPlayback["onSpeechDelta"]>(() => {
      speech.outstanding = true;
    }),
    onSpeech: vi.fn<SpeechPlayback["onSpeech"]>(() => {
      speech.outstanding = true;
    }),
    onSpeechEnd: vi.fn(),
    speakAside: vi.fn(),
    speakAsideAndWait: vi.fn(),
    setCue: vi.fn(),
    silentCue: vi.fn(),
    holdMotion: vi.fn(),
    interrupt: vi.fn<SpeechPlayback["interrupt"]>(() => {
      speech.outstanding = false;
    }),
    hasOutstandingSpeech: vi.fn(() => speech.outstanding),
    breakOff: vi.fn<SpeechPlayback["breakOff"]>(() => ({
      held: Promise.resolve("cut"),
      cut: Promise.resolve(),
      say: () => Promise.resolve("cut"),
      release: () => {},
    })),
    abort: vi.fn(),
    dispose: vi.fn(),
    releaseMute: vi.fn(),
    onQueueDrained: vi.fn(),
  } satisfies SpeechPlayback;
  const fillerLoop = {
    start: vi.fn(),
    stop: vi.fn(),
    onUtteranceDone: vi.fn(),
    onToolRunning: vi.fn(),
    onActivity: vi.fn(),
    onSynthFailure: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
  } satisfies FillerLoop;
  return { speechPlayback, fillerLoop };
}
let mocks: ReturnType<typeof createFakes>;
beforeEach(() => {
  mocks = createFakes();
});

function setup(
  over: {
    isStrolling?: () => boolean;
    face?: { release: () => void; releaseAfterHold: () => void } | null;
    faces?: ReturnType<typeof createFaceLeases>;
  } = {},
) {
  let pools: FillerPool = fillerPool({ first: ["first"], repeat: ["repeat"] });
  let bargeIn = false;
  const renderer = { playMotion: vi.fn() };
  const endStateMotion = vi.fn();
  const onBargeIn = vi.fn();
  const onSpeechActive = vi.fn();
  const lease = { release: vi.fn(), releaseAfterHold: vi.fn() };
  const face = over.face === undefined ? lease : over.face;
  const showFaceIfResting = vi.fn((signal: { id: "thinking" }) =>
    over.faces ? over.faces.showIfResting(signal) : face,
  );
  const setAttentionPhase = vi.fn();
  const voice = createSpeakTurn({
    ...mocks,
    getPools: () => pools,
    playMotion: renderer.playMotion,
    endStateMotion,
    isStrolling: over.isStrolling ?? (() => false),
    bargeInEnabled: () => bargeIn,
    onBargeIn,
    onSpeechActive,
    showFaceIfResting,
    setAttentionPhase,
  });
  return {
    voice,
    renderer,
    endStateMotion,
    onBargeIn,
    onSpeechActive,
    lease,
    showFaceIfResting,
    setAttentionPhase,
    setPools: (next: FillerPool) => {
      pools = next;
    },
    setBargeIn: (next: boolean) => {
      bargeIn = next;
    },
  };
}

describe("speakTurn", () => {
  it("A's late thinkingEnd(idA) does not tear down B's thinking once B's thinkingStart(idB) has begun", () => {
    const { voice, renderer, endStateMotion } = setup();

    voice.turnOutput.thinkingStart(1); // A starts
    voice.turnOutput.thinkingStart(2); // B starts before A's late end arrives
    vi.clearAllMocks();
    voice.turnOutput.thinkingEnd(1); // A's late end

    expect(mocks.speechPlayback.holdMotion).not.toHaveBeenCalled();
    expect(mocks.fillerLoop.stop).not.toHaveBeenCalled();
    expect(renderer.playMotion).not.toHaveBeenCalled();
    expect(endStateMotion).not.toHaveBeenCalled();

    voice.turnOutput.thinkingEnd(2); // B's own end
    expect(mocks.speechPlayback.holdMotion).toHaveBeenCalledWith(false);
    expect(mocks.fillerLoop.stop).toHaveBeenCalledOnce();
    expect(endStateMotion).toHaveBeenCalledWith("thinking");
  });

  it("a turn's own thinkingEnd tears down its hold, the filler and the thinking motion", () => {
    const { voice, endStateMotion } = setup();

    voice.turnOutput.thinkingStart(1);
    voice.turnOutput.thinkingEnd(1);

    expect(mocks.speechPlayback.holdMotion).toHaveBeenCalledWith(false);
    expect(mocks.fillerLoop.stop).toHaveBeenCalledOnce();
    expect(endStateMotion).toHaveBeenCalledWith("thinking");
  });

  it("ends the thinking state without playing a motion of its own after a silent cue under the hold", () => {
    const { voice, renderer, endStateMotion } = setup();

    voice.turnOutput.thinkingStart(1);
    voice.turnOutput.silentCue({ motion_id: "wave" });
    renderer.playMotion.mockClear();
    voice.turnOutput.thinkingEnd(1);

    expect(mocks.speechPlayback.silentCue).toHaveBeenCalledWith({ motion_id: "wave" });
    expect(renderer.playMotion).not.toHaveBeenCalled();
    expect(endStateMotion).toHaveBeenCalledWith("thinking");
  });

  it("holds motion before starting the thinking motion and filler", () => {
    const { voice, renderer } = setup();

    voice.turnOutput.thinkingStart(1);

    expect(mocks.speechPlayback.holdMotion).toHaveBeenCalledWith(true);
    expect(renderer.playMotion).toHaveBeenCalledWith({ id: "thinking", loop: true });
    expect(mocks.speechPlayback.holdMotion.mock.invocationCallOrder[0]).toBeLessThan(
      renderer.playMotion.mock.invocationCallOrder[0]!,
    );
    expect(renderer.playMotion.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.fillerLoop.start.mock.invocationCallOrder[0]!,
    );
  });

  it("leaves the body to a running stroll when thinking starts, and still holds motion and starts the filler", () => {
    const { voice, renderer } = setup({ isStrolling: () => true });

    voice.turnOutput.thinkingStart(1);

    expect(mocks.speechPlayback.holdMotion).toHaveBeenCalledWith(true);
    expect(renderer.playMotion).not.toHaveBeenCalled();
    expect(mocks.fillerLoop.start).toHaveBeenCalledTimes(1);
  });

  it("ends the thinking motion on a thinking end, strolling or not", () => {
    let strolling = true;
    const { voice, endStateMotion } = setup({ isStrolling: () => strolling });

    voice.turnOutput.thinkingStart(1);
    voice.turnOutput.thinkingEnd(1);
    expect(endStateMotion).toHaveBeenCalledTimes(1);

    strolling = false;
    voice.turnOutput.thinkingStart(2);
    voice.turnOutput.thinkingEnd(2);
    expect(endStateMotion).toHaveBeenCalledTimes(2);
  });

  it("replays the thinking clip when the stroll ends while the turn is still thinking", () => {
    let strolling = true;
    const { voice, renderer } = setup({ isStrolling: () => strolling });

    voice.turnOutput.thinkingStart(1);
    strolling = false;
    voice.resumeThinking();

    expect(renderer.playMotion).toHaveBeenCalledWith({ id: "thinking", loop: true });
  });

  it("does not replay thinking after the turn's thinking has ended", () => {
    let strolling = true;
    const { voice, renderer } = setup({ isStrolling: () => strolling });

    voice.turnOutput.thinkingStart(1);
    voice.turnOutput.thinkingEnd(1);
    renderer.playMotion.mockClear();
    strolling = false;
    voice.resumeThinking();

    expect(renderer.playMotion).not.toHaveBeenCalled();
  });

  it("reports whether either effective filler pool is non-empty", () => {
    const state = setup();
    state.setPools(fillerPool());
    expect(state.voice.turnOutput.hasFiller()).toBe(false);

    state.setPools(fillerPool({ first: ["first"], repeat: [] }));
    expect(state.voice.turnOutput.hasFiller()).toBe(true);

    state.setPools(fillerPool({ first: [], repeat: ["repeat"] }));
    expect(state.voice.turnOutput.hasFiller()).toBe(true);
  });

  it("counts long_wait and tool as filler too — a pool with only those still opens a thinking window", () => {
    const state = setup();
    state.setPools(fillerPool({ long_wait: ["still working on it"] }));
    expect(state.voice.turnOutput.hasFiller()).toBe(true);

    state.setPools(fillerPool({ tool: { terminal: ["running it"] } }));
    expect(state.voice.turnOutput.hasFiller()).toBe(true);
  });

  it("speakFailure speaks as an aside", () => {
    const state = setup();
    state.setPools(fillerPool({ timeout: ["少し待ってね"] }));
    state.voice.speakFailure("network_stall");
    expect(mocks.speechPlayback.speakAside).toHaveBeenCalledWith("少し待ってね");
    expect(mocks.speechPlayback.onSpeech).not.toHaveBeenCalled();
    expect(mocks.speechPlayback.onSpeechEnd).not.toHaveBeenCalled();
  });

  it("toolStatus(turnId, 'running', id) calls fillerLoop.onToolRunning(id) while that turn is thinking", () => {
    const { voice } = setup();
    voice.turnOutput.thinkingStart(1);
    voice.turnOutput.toolStatus(1, "running", "terminal");
    expect(mocks.fillerLoop.onToolRunning).toHaveBeenCalledWith("terminal");
  });

  it("toolStatus(turnId, 'done'|'idle'|'error') calls fillerLoop.onActivity() while that turn is thinking", () => {
    const { voice } = setup();
    voice.turnOutput.thinkingStart(1);
    voice.turnOutput.toolStatus(1, "done");
    voice.turnOutput.toolStatus(1, "idle");
    voice.turnOutput.toolStatus(1, "error");
    expect(mocks.fillerLoop.onActivity).toHaveBeenCalledTimes(3);
    expect(mocks.fillerLoop.onToolRunning).not.toHaveBeenCalled();
  });

  it("activity(turnId) calls fillerLoop.onActivity() while that turn is thinking", () => {
    const { voice } = setup();
    voice.turnOutput.thinkingStart(1);
    voice.turnOutput.activity(1);
    expect(mocks.fillerLoop.onActivity).toHaveBeenCalledOnce();
  });

  it("ignores toolStatus/activity when no turn is thinking", () => {
    const { voice } = setup();
    voice.turnOutput.toolStatus(1, "running", "terminal");
    voice.turnOutput.activity(1);
    expect(mocks.fillerLoop.onToolRunning).not.toHaveBeenCalled();
    expect(mocks.fillerLoop.onActivity).not.toHaveBeenCalled();
  });

  it("ignores toolStatus/activity once thinking has ended", () => {
    const { voice } = setup();
    voice.turnOutput.thinkingStart(1);
    voice.turnOutput.thinkingEnd(1);
    vi.clearAllMocks();
    voice.turnOutput.toolStatus(1, "running", "terminal");
    voice.turnOutput.activity(1);
    expect(mocks.fillerLoop.onToolRunning).not.toHaveBeenCalled();
    expect(mocks.fillerLoop.onActivity).not.toHaveBeenCalled();
  });

  it("ignores toolStatus/activity from a superseded turn once a newer turn is thinking", () => {
    const { voice } = setup();
    voice.turnOutput.thinkingStart(1); // turn A starts thinking
    voice.turnOutput.thinkingStart(2); // turn B supersedes A before A's late events arrive
    vi.clearAllMocks();

    // Late events from the superseded turn A must not reach B's filler loop.
    voice.turnOutput.toolStatus(1, "running", "terminal");
    voice.turnOutput.activity(1);
    expect(mocks.fillerLoop.onToolRunning).not.toHaveBeenCalled();
    expect(mocks.fillerLoop.onActivity).not.toHaveBeenCalled();

    // Turn B's own events still reach it.
    voice.turnOutput.toolStatus(2, "running", "terminal");
    voice.turnOutput.activity(2);
    expect(mocks.fillerLoop.onToolRunning).toHaveBeenCalledWith("terminal");
    expect(mocks.fillerLoop.onActivity).toHaveBeenCalledOnce();
  });

  it("interrupts active playback only when barge-in is enabled", () => {
    const state = setup();
    const onSpeechActive = state.voice.onSpeechActive;

    onSpeechActive();
    expect(mocks.speechPlayback.interrupt).not.toHaveBeenCalled();

    state.setBargeIn(true);
    onSpeechActive();
    expect(mocks.speechPlayback.interrupt).not.toHaveBeenCalled();

    state.voice.turnOutput.delta("여기 있어.", { turn_id: "7", event_name: "user.text_submitted" });
    state.voice.turnOutput.end();
    onSpeechActive();
    expect(mocks.speechPlayback.interrupt).toHaveBeenCalledWith({ muteCurrentTurn: true });
  });

  it("bargeIn() interrupts active playback even when barge-in is disabled", () => {
    const state = setup();
    state.voice.turnOutput.delta("여기 있어.", { turn_id: "7", event_name: "user.text_submitted" });
    state.voice.turnOutput.end();
    expect(mocks.speechPlayback.hasOutstandingSpeech()).toBe(true);

    state.voice.bargeIn();

    expect(mocks.speechPlayback.interrupt).toHaveBeenCalledWith({ muteCurrentTurn: true });
    expect(state.onBargeIn).toHaveBeenCalledOnce();
    expect(mocks.fillerLoop.stop).toHaveBeenCalledOnce();
    expect(state.onSpeechActive).not.toHaveBeenCalled();
  });

  it("reports the start of a voice turn even with barge-in off", () => {
    const state = setup();

    state.voice.onSpeechActive();

    expect(state.onSpeechActive).toHaveBeenCalledOnce();
    expect(mocks.speechPlayback.interrupt).not.toHaveBeenCalled();
  });

  it("barges in on speech a render started", () => {
    const state = setup();
    const onSpeechActive = state.voice.onSpeechActive;

    state.setBargeIn(true);
    state.voice.turnOutput.delta("여기 있어.", { turn_id: "7", event_name: "user.text_submitted" });
    state.voice.turnOutput.end();
    onSpeechActive();

    expect(mocks.speechPlayback.interrupt).toHaveBeenCalledWith({ muteCurrentTurn: true });
  });

  it("reports the barge-in, so the reply the user talked over stops arriving", () => {
    const state = setup();
    const onSpeechActive = state.voice.onSpeechActive;

    state.setBargeIn(true);
    onSpeechActive();
    expect(state.onBargeIn).not.toHaveBeenCalled();

    state.voice.turnOutput.delta("여기 있어.", { turn_id: "7", event_name: "user.text_submitted" });
    state.voice.turnOutput.end();
    onSpeechActive();
    expect(state.onBargeIn).toHaveBeenCalledOnce();
  });

  it("stops the filler loop when barge-in interrupts", () => {
    const state = setup();
    const onSpeechActive = state.voice.onSpeechActive;

    state.setBargeIn(true);
    state.voice.turnOutput.thinkingStart(1);
    state.voice.turnOutput.delta("여기 있어.", { turn_id: "7", event_name: "user.text_submitted" });
    state.voice.turnOutput.end();
    onSpeechActive();

    // The interrupted utterance is disposed, so its onPlaybackEnd can never reschedule the loop.
    expect(mocks.fillerLoop.stop).toHaveBeenCalledOnce();
  });

  it("barges in in order: speech-active, barge-in callback, mute interruption, filler stop", () => {
    const state = setup();
    state.setBargeIn(true);
    state.voice.turnOutput.delta("여기 있어.", { turn_id: "7", event_name: "user.text_submitted" });
    state.voice.onSpeechActive();

    const order = [
      state.onSpeechActive,
      state.onBargeIn,
      mocks.speechPlayback.interrupt,
      mocks.fillerLoop.stop,
    ].map((fn) => fn.mock.invocationCallOrder[0]!);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(mocks.speechPlayback.interrupt).toHaveBeenCalledWith({ muteCurrentTurn: true });
  });
});

describe("speakTurn — waiting attention and the resting thinking face", () => {
  function waitOf(voice: ReturnType<typeof setup>["voice"]) {
    expect(typeof voice.turnOutput.waitingStart).toBe("function");
    return {
      start: (turnId: number) => voice.turnOutput.waitingStart(turnId),
      end: (turnId: number) => voice.turnOutput.waitingEnd(turnId),
    };
  }

  it("holds the waiting attention and leases one thinking face for the reply wait, giving both back on end", () => {
    const { voice, showFaceIfResting, setAttentionPhase, lease } = setup();
    const wait = waitOf(voice);

    wait.start(1);
    expect(setAttentionPhase.mock.calls).toEqual([["waiting", true]]);
    expect(showFaceIfResting).toHaveBeenCalledExactlyOnceWith({ id: "thinking" });

    wait.end(1);
    expect(setAttentionPhase.mock.calls).toEqual([
      ["waiting", true],
      ["waiting", false],
    ]);
    expect(lease.release).toHaveBeenCalledOnce();
  });

  it("keeps the held face when a newer reply wait supersedes the current one", () => {
    const { voice, showFaceIfResting, lease } = setup();
    const wait = waitOf(voice);

    wait.start(1);
    wait.start(2);

    expect(showFaceIfResting).toHaveBeenCalledOnce();
    wait.end(2);
    expect(lease.release).toHaveBeenCalledOnce();
  });

  it("ignores a superseded reply wait's late end, keeping the face and waiting attention", () => {
    const { voice, showFaceIfResting, setAttentionPhase, lease } = setup();
    const wait = waitOf(voice);

    wait.start(1);
    wait.start(2);
    expect(showFaceIfResting).toHaveBeenCalledOnce();
    setAttentionPhase.mockClear();

    wait.end(1);

    expect(lease.release).not.toHaveBeenCalled();
    expect(setAttentionPhase).not.toHaveBeenCalled();
  });

  it("releases the thinking face after holdMotion(false) when a filler turn ends", () => {
    const { voice, lease } = setup();
    const wait = waitOf(voice);

    wait.start(1);
    voice.turnOutput.thinkingStart(1);
    voice.turnOutput.thinkingEnd(1);
    wait.end(1);

    expect(lease.release).toHaveBeenCalledOnce();
    const unheld =
      mocks.speechPlayback.holdMotion.mock.invocationCallOrder[
        mocks.speechPlayback.holdMotion.mock.calls.findIndex((call) => call[0] === false)
      ]!;
    expect(unheld).toBeLessThan(lease.release.mock.invocationCallOrder[0]!);
  });

  it("ends waiting attention when no face could be leased", () => {
    const { voice, showFaceIfResting, setAttentionPhase } = setup({ face: null });
    const wait = waitOf(voice);

    wait.start(1);
    wait.end(1);

    expect(showFaceIfResting).toHaveBeenCalledOnce();
    expect(setAttentionPhase.mock.calls).toEqual([
      ["waiting", true],
      ["waiting", false],
    ]);
  });

  it("shows the thinking face for the rest of a wait that started under a held face", () => {
    const shown: string[] = [];
    const faces = createFaceLeases({
      crossfade: {
        setEmotion: (signal) => {
          shown.push(signal.id);
          return "base";
        },
        setRegistry: () => {},
        onVrmLoaded: () => {},
      } as Parameters<typeof createFaceLeases>[0]["crossfade"],
    });
    const { voice } = setup({ faces });
    const wait = waitOf(voice);
    const happy = faces.show({ id: "happy" });

    wait.start(1);
    expect(shown).toEqual(["happy"]);

    happy.release();
    expect(shown).toEqual(["happy", "thinking"]);

    wait.end(1);
    expect(shown).toEqual(["happy", "thinking", "neutral"]);
  });

  it("holds waiting attention and the face without filler lines or thinking body motion when no filler runs", () => {
    const { voice, renderer, showFaceIfResting, setAttentionPhase, lease, setPools } = setup();
    const wait = waitOf(voice);
    setPools(fillerPool());

    wait.start(1);
    expect(setAttentionPhase.mock.calls).toEqual([["waiting", true]]);
    expect(showFaceIfResting).toHaveBeenCalledExactlyOnceWith({ id: "thinking" });
    expect(mocks.fillerLoop.start).not.toHaveBeenCalled();
    expect(mocks.speechPlayback.holdMotion).not.toHaveBeenCalled();
    expect(renderer.playMotion).not.toHaveBeenCalled();

    wait.end(1);
    expect(lease.release).toHaveBeenCalledOnce();
    expect(setAttentionPhase.mock.calls).toEqual([
      ["waiting", true],
      ["waiting", false],
    ]);
  });
});
