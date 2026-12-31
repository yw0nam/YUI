/** Push-to-talk press/release state machine: idle → arming → recording → idle, flushed to STT. */

import type { EndpointsConfig } from "../../../contract";
import { type MicErrorCode, micErrorCode } from "../../../io/voice/mic-error";
import type { VoiceInputState } from "../../../io/voice/stt-vad";

/** Shortest captured audio (ms) that counts as a spoken turn; a shorter tap posts nothing. */
export const MIN_CAPTURED_MS = 200;
/** Longest hold (ms); reaching it releases the hold and submits what was captured. */
export const MAX_HOLD_MS = 60_000;

/** Open-mic VAD owns the mic while it listens, posts, or delivers a segment; an error does not hold it. */
export function openMicOwnsMic(state: VoiceInputState): boolean {
  return state === "listening" || state === "asr" || state === "fired";
}

export interface CapturedAudio {
  samples: Float32Array;
  sampleRate: number;
}

export interface HoldCapture {
  /** Resolves once the audio graph is tapping the stream. */
  ready(): Promise<void>;
  /** Stops tapping immediately, releases the stream and closes its context; returns the captured audio. */
  stop(): CapturedAudio;
}

export interface PushToTalkDeps {
  getEndpoints(): EndpointsConfig;
  /** Open-mic VAD owns the microphone right now. */
  openMicActive(): boolean;
  getStream(): Promise<MediaStream>;
  /** Releases a stream's tracks when no capture started. */
  stopTracks(stream: MediaStream): void;
  openCapture(stream: MediaStream): HoldCapture;
  /** Sends captured audio to STT; resolves the transcript, or null when it failed. */
  transcribe(audio: CapturedAudio): Promise<string | null>;
  submit(text: string): void;
  /** Interrupts speech and cuts the active reply, regardless of the VAD barge-in setting. */
  bargeIn(): void;
  onMicError?(code: MicErrorCode): void;
  /** STT returned no transcript or its request rejected. */
  onTranscribeFailed?(): void;
  log?: { warn(event: string, fields?: Record<string, unknown>): void };
}

export type PushToTalkState = "idle" | "arming" | "recording";

export interface PushToTalk {
  press(): void;
  release(): void;
  /** Cancels an active hold: stops capture and drops it with no STT request. */
  cancel(): void;
  state(): PushToTalkState;
  /** Registers a listener for hold start and end; returns an unsubscribe. */
  onHeld(cb: (held: boolean) => void): () => void;
  /** Stops capture, drops any hold and discards in-flight transcriptions. */
  dispose(): void;
}

export function createPushToTalk(deps: PushToTalkDeps): PushToTalk {
  let phase: PushToTalkState = "idle";
  // Per-hold generation: guards arming and the max-hold timer against stale async work.
  let holdToken = 0;
  // Only dispose() cancels transcriptions already in flight; a new hold must not drop an older one.
  let disposed = false;
  let yieldHold = false;
  let capture: HoldCapture | null = null;
  let maxTimer: ReturnType<typeof setTimeout> | undefined;
  let held = false;
  const heldListeners = new Set<(held: boolean) => void>();

  function setHeld(next: boolean): void {
    if (held === next) return;
    held = next;
    for (const cb of [...heldListeners]) cb(next);
  }

  function clearMaxTimer(): void {
    if (maxTimer !== undefined) {
      clearTimeout(maxTimer);
      maxTimer = undefined;
    }
  }

  function startMaxTimer(myHold: number): void {
    clearMaxTimer();
    maxTimer = setTimeout(() => {
      maxTimer = undefined;
      if (myHold !== holdToken) return;
      finishHold();
    }, MAX_HOLD_MS);
  }

  function safeStop(active: HoldCapture): CapturedAudio | null {
    try {
      return active.stop();
    } catch (err) {
      deps.log?.warn("capture_stop_failed", { error: String(err) });
      return null;
    }
  }

  function releaseStream(acquired: MediaStream): void {
    try {
      deps.stopTracks(acquired);
    } catch (err) {
      deps.log?.warn("stream_release_failed", { error: String(err) });
    }
  }

  /** Stops any capture and drops the active hold without submitting anything. */
  function stopHold(): void {
    holdToken += 1;
    clearMaxTimer();
    yieldHold = false;
    const active = capture;
    capture = null;
    phase = "idle";
    if (active) safeStop(active);
    setHeld(false);
  }

  async function arm(myHold: number): Promise<void> {
    let acquired: MediaStream;
    try {
      acquired = await deps.getStream();
    } catch (err) {
      if (myHold !== holdToken) return;
      const code = micErrorCode(err);
      if (code) deps.onMicError?.(code);
      else deps.log?.warn("mic_open_failed", { error: String(err) });
      stopHold();
      return;
    }
    if (myHold !== holdToken || phase !== "arming") {
      releaseStream(acquired);
      return;
    }
    let opened: HoldCapture | null = null;
    try {
      opened = deps.openCapture(acquired);
      capture = opened;
      await opened.ready();
    } catch (err) {
      if (myHold !== holdToken || phase !== "arming") {
        if (opened !== null && capture === opened) {
          capture = null;
          safeStop(opened);
        }
        return;
      }
      if (opened !== null) {
        if (capture === opened) capture = null;
        safeStop(opened);
      } else {
        releaseStream(acquired);
      }
      deps.log?.warn("capture_start_failed", { error: String(err) });
      stopHold();
      return;
    }
    if (myHold !== holdToken || phase !== "arming") {
      if (capture === opened) {
        capture = null;
        safeStop(opened);
      }
      return;
    }
    phase = "recording";
  }

  function finishHold(): void {
    if (phase === "idle") return;
    const wasArming = phase === "arming";
    const wasYield = yieldHold;
    yieldHold = false;
    holdToken += 1;
    clearMaxTimer();
    const active = capture;
    capture = null;
    phase = "idle";
    const openMicNow = wasYield ? true : deps.openMicActive();
    // Release the mic and close the audio context before encoding or posting anything.
    const captured = active ? safeStop(active) : null;
    setHeld(false);
    if (wasArming || wasYield || openMicNow || captured === null) return;
    if (captured.sampleRate <= 0 || captured.samples.length === 0) return;
    if ((captured.samples.length / captured.sampleRate) * 1000 < MIN_CAPTURED_MS) return;
    void deps.transcribe(captured).then(
      (text) => {
        if (disposed) return;
        if (text !== null && text.trim() !== "") deps.submit(text);
        else if (text === null) deps.onTranscribeFailed?.();
      },
      (err: unknown) => {
        if (disposed) return;
        deps.log?.warn("transcribe_failed", { error: String(err) });
        deps.onTranscribeFailed?.();
      },
    );
  }

  function press(): void {
    if (disposed || phase !== "idle") return;
    // Without stt_base_url, push-to-talk is unavailable.
    if (!deps.getEndpoints().stt_base_url) return;
    const myHold = holdToken + 1;
    holdToken = myHold;
    deps.bargeIn();
    setHeld(true);
    if (deps.openMicActive()) {
      // Open-mic VAD already owns the mic: hold listening only and open no second mic.
      yieldHold = true;
      phase = "recording";
      startMaxTimer(myHold);
      return;
    }
    phase = "arming";
    startMaxTimer(myHold);
    void arm(myHold);
  }

  function cancel(): void {
    stopHold();
  }

  function dispose(): void {
    disposed = true;
    stopHold();
    heldListeners.clear();
  }

  return {
    press,
    release: finishHold,
    cancel,
    state: () => phase,
    onHeld(cb) {
      heldListeners.add(cb);
      return () => heldListeners.delete(cb);
    },
    dispose,
  };
}
