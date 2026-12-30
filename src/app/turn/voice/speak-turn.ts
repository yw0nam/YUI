/** The speech turn behind TurnOutput: thinking guard and motion hold, filler availability, failure asides, barge-in. */
import type { FillerPool } from "../../../config/validators/filler";
import type { TurnFailure } from "../../../dispatcher/backend/backend-caller";
import type { TurnOutput } from "../../../dispatcher/turn/turn-output";
import {
  DEFAULT_TOOL_KEY,
  type FillerLoop,
  type FillerOpening,
} from "../../../io/voice/filler/filler-loop";
import { createShuffleBag } from "../../../io/voice/filler/shuffle-bag";
import type { SpeechPlayback } from "../../../io/voice/tts/speech-playback";
import type { FaceLease } from "../../../renderer";

interface SpeakTurnDeps {
  speechPlayback: SpeechPlayback;
  fillerLoop: FillerLoop;
  getPools: () => FillerPool;
  playMotion: (motion: { id: string; loop?: boolean } | null) => void;
  endStateMotion: (id: string) => void;
  isDozing: () => boolean;
  isStrolling: () => boolean;
  bargeInEnabled: () => boolean;
  onBargeIn?: () => void;
  onSpeechActive?: () => void;
  showFaceBeneath: (signal: { id: "thinking" }) => FaceLease;
  setAttentionPhase: (phase: "waiting", held: boolean) => void;
}

/** Owns the turn's speech lifecycle; synthesis and playback remain injected I/O. */
export function createSpeakTurn(deps: SpeakTurnDeps) {
  const { speechPlayback, fillerLoop } = deps;
  // Only the current thinking turn may release its motion or update its filler.
  let thinkingTurnId: number | null = null;
  // Only the current reply wait may release the waiting face; a superseding wait inherits it.
  let waitingTurnId: number | null = null;
  let waitingFace: FaceLease | null = null;

  function openingTier(): FillerOpening {
    return deps.isDozing() ? "sleep_talk" : "first";
  }

  function hasFiller(): boolean {
    const pool = deps.getPools();
    return (
      pool[openingTier()].length > 0 ||
      pool.repeat.length > 0 ||
      pool.long_wait.length > 0 ||
      Object.keys(pool.tool).length > 0
    );
  }

  function onWaitingStart(turnId: number): void {
    waitingTurnId = turnId;
    deps.setAttentionPhase("waiting", true);
    waitingFace ??= deps.showFaceBeneath({ id: "thinking" });
  }

  function onWaitingEnd(turnId: number): void {
    if (turnId !== waitingTurnId) return;
    waitingTurnId = null;
    waitingFace?.release();
    waitingFace = null;
    deps.setAttentionPhase("waiting", false);
  }

  function onThinkingStart(turnId: number): void {
    thinkingTurnId = turnId;
    // hold BEFORE the first filler can speak so no filler sentence resets the motion.
    speechPlayback.holdMotion(true);
    if (!deps.isStrolling()) deps.playMotion({ id: "thinking", loop: true });
    fillerLoop.start(openingTier());
  }

  function resumeThinking(): void {
    if (thinkingTurnId === null) return;
    deps.playMotion({ id: "thinking", loop: true });
  }

  function onThinkingEnd(turnId: number): void {
    if (turnId !== thinkingTurnId) return;
    thinkingTurnId = null;
    // A cue parked under the hold applies here; the motion it plays is the one to keep.
    speechPlayback.holdMotion(false);
    fillerLoop.stop();
    // A clip covering thinking keeps playing and hands over to baseline when it ends.
    deps.endStateMotion("thinking");
  }

  const turnOutput: TurnOutput = {
    interrupt: () => speechPlayback.interrupt(),
    hasFiller,
    waitingStart: onWaitingStart,
    waitingEnd: onWaitingEnd,
    thinkingStart: onThinkingStart,
    thinkingEnd: onThinkingEnd,
    delta: (text, identity) => speechPlayback.onSpeechDelta(text, identity),
    speak: (text, identity) => speechPlayback.onSpeech(text, identity),
    end: () => speechPlayback.onSpeechEnd(),
    abort: () => speechPlayback.abort(),
    cue: (args) => speechPlayback.setCue(args),
    cueWithSpeech: (args) => speechPlayback.setCue(args, { withSpeech: true }),
    silentCue: (args) => speechPlayback.silentCue(args),
    toolStatus: (turnId, state, toolId) => {
      // Ignores an event from a turn other than the one currently thinking — a superseded turn's
      // late tool_status must not reach whichever newer turn's filler loop is now running.
      if (turnId !== thinkingTurnId) return;
      if (state === "running") fillerLoop.onToolRunning(toolId ?? DEFAULT_TOOL_KEY);
      else fillerLoop.onActivity();
    },
    activity: (turnId) => {
      if (turnId !== thinkingTurnId) return;
      fillerLoop.onActivity();
    },
    releaseMute: () => speechPlayback.releaseMute(),
    hasOutstandingSpeech: () => speechPlayback.hasOutstandingSpeech(),
    onQueueDrained: (callback) => speechPlayback.onQueueDrained(callback),
  };

  // One bag per failure tier, drawn the same way the filler loop draws its own tiers.
  const timeoutBag = createShuffleBag();
  const unreachableBag = createShuffleBag();

  /** Ends the sleep-talk hold and speaks the waking line for the depth she woke from. */
  function wake(depth: "light" | "deep" | null): void {
    fillerLoop.wake(depth === "light" ? "wake_light" : depth === "deep" ? "wake_deep" : null);
  }

  /** Says one sleep-talk line as an aside; resolves when it ended or was cut. */
  function sleepTalk(): Promise<unknown> {
    const phrase = fillerLoop.drawSleepTalk();
    if (phrase === undefined) return Promise.resolve();
    return speechPlayback.speakAsideAndWait(phrase, "sleep_talk");
  }

  function speakFailure(reason: TurnFailure): void {
    const pool = deps.getPools();
    const tier =
      reason === "network_stall"
        ? "timeout"
        : reason === "network_drop"
          ? "unreachable"
          : undefined;
    if (tier === undefined) return;
    const phrase =
      tier === "timeout" ? timeoutBag.draw(pool.timeout) : unreachableBag.draw(pool.unreachable);
    if (phrase === undefined) return;
    speechPlayback.speakAside(phrase, tier);
  }

  /** Ungated barge-in: cuts the reply and filler without asking the VAD barge-in setting. */
  function bargeIn(): void {
    if (!speechPlayback.hasOutstandingSpeech()) return;
    deps.onBargeIn?.();
    speechPlayback.interrupt({ muteCurrentTurn: true });
    // The interrupted utterance can no longer report completion, and the user is talking, so this window's filler is over.
    fillerLoop.stop();
  }

  function onSpeechActive(): void {
    deps.onSpeechActive?.();
    if (deps.bargeInEnabled()) bargeIn();
  }

  return { turnOutput, speakFailure, resumeThinking, onSpeechActive, bargeIn, wake, sleepTalk };
}
