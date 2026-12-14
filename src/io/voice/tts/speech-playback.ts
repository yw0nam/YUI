/**
 * Glue connecting TTS playback ↔ renderer mouth shape ↔ speech-bubble lifetime.
 *
 * Wires three halves together:
 *  - tts-pipeline onAmplitude → renderer.setMouthOpen  (mouth follows TTS volume)
 *  - tts-pipeline onCuePlay → the sentence's face, held by a lease speech gives back
 *  - tts-pipeline onPlaybackEnd → renderer.stopMouth + surfaces.finishSpeech + speech's face back
 *  - onSpeechDelta/onSpeechEnd → speech-bubble streaming (fade deferred) + drives the pipeline
 *
 * The bubble is held via endSpeech({ defer:true }) and only dwells→fades once playback ends
 * (onPlaybackEnd) through finishSpeech(). Even on turns where audio never plays (TTS disabled/empty
 * text/all-failed), the pipeline fires onPlaybackEnd, so the bubble is never trapped forever.
 *
 * interrupt() disposes the current pipeline and builds a new one, releasing any held bubble immediately (non-defer).
 */

import type { EmotionId, ExpressArgs, PlaybackOutcome, UtteranceIdentity } from "../../../contract";
import type { FaceLease, MotionClaim } from "../../../renderer";
import type { RenderEmotionSignal } from "../../../renderer/expression/emotion-resolver";
import { createEmojiStripper } from "./strip-emoji";
import { createLinkStripper } from "./strip-links";
import {
  createTtsPipeline,
  type SpokenSplit,
  type TtsPipeline,
  type TtsPipelineOptions,
} from "./tts-pipeline";

/** Two cues as one. A later value wins the field it carries; an empty value never overrides. */
function mergeCues(base: ExpressArgs | null, next: ExpressArgs): ExpressArgs {
  const merged: ExpressArgs = { ...base };
  if (next.emotion_id) merged.emotion_id = next.emotion_id;
  if (next.motion_id) merged.motion_id = next.motion_id;
  return merged;
}

interface PlaybackRenderer {
  setMouthOpen(value: number): void;
  stopMouth(): void;
  showFace(signal: RenderEmotionSignal): FaceLease;
  playMotion(motion: { id: string } | null): MotionClaim | null;
}

interface PlaybackSurfaces {
  beginSpeech(identity?: UtteranceIdentity, opts?: { aside?: boolean; parks?: boolean }): void;
  pushSpeech(delta: string, identity?: UtteranceIdentity): void;
  endSpeech(opts?: { defer?: boolean }, identity?: UtteranceIdentity): void;
  finishSpeech(outcome?: PlaybackOutcome): void;
  /** Shows the line a parking beginSpeech set aside, fully revealed, with its deferred state. */
  restoreSpeech?(): void;
}

export interface SpeechBreakOff {
  /** "held" once the sentence playing has ended and her speech waits; "cut" when Stop, a new turn, barge-in, abort or dispose came first, or release() ran before the hold. */
  readonly held: Promise<"held" | "cut">;
  /** Resolved whenever the handle is cut, before or after "held". */
  readonly cut: Promise<void>;
  /** Speaks one line while held: the bubble parks the interrupted line and shows this one. "spoken" when it played, failed or was skipped; "cut" on interrupt/abort/dispose. Ignored (resolves "cut") unless held. */
  say(line: string): Promise<"spoken" | "cut">;
  /** Ends the break-off. */
  release(resumeLine: string | undefined): void;
}

export interface SpeechPlaybackOptions {
  renderer: PlaybackRenderer;
  surfaces: PlaybackSurfaces;
  /** Base options injected when building the pipeline (synth, sink, …). onAmplitude/onPlaybackEnd/onIdle are overridden here. */
  pipeline: Omit<TtsPipelineOptions, "onAmplitude" | "onPlaybackEnd" | "onCuePlay" | "onIdle">;
  /** Pipeline factory injection for tests. */
  createPipeline?: (opts: TtsPipelineOptions) => TtsPipeline;
  /** Called after stopMouth/finishSpeech and giving speech's face back on each playback-end. */
  onPlaybackEnd?: () => void;
  /** A backend utterance opened. Client-side phrases (speakAside) never report. */
  onUtteranceStart?: (identity: UtteranceIdentity) => void;
  onUtteranceEnd?: (
    ended: "complete" | "interrupted",
    split: SpokenSplit | undefined,
    identity: UtteranceIdentity,
  ) => void;
  /** Reports whether the pipeline still owes audio. Called after every state change that can flip it. */
  reportAudioOwed?: (owed: boolean) => void;
}

export interface SpeechPlayback {
  /** One speech-text unit (streaming token): accumulate into the bubble + drive TTS playback. Opens the bubble on the first token. */
  onSpeechDelta(delta: string, identity: UtteranceIdentity): void;
  /** Speech end: defer the bubble dwell + flush the pipeline. no-op if there were no deltas. */
  onSpeechEnd(): void;
  /** One speech-text unit (whole): sugar for onSpeechDelta + onSpeechEnd. */
  onSpeech(text: string, identity: UtteranceIdentity): void;
  /** One client-side phrase (thinking filler, failure): spoken like onSpeech, never tracked as backend speech. */
  speakAside(text: string): void;
  /** speakAside that resolves "spoken" at the first playback end after which no speech is owed, "cut" on interrupt, abort or dispose. */
  speakAsideAndWait(text: string): Promise<"spoken" | "cut">;
  /**
   * Forwards a per-beat cue to the pipeline. `withSpeech` marks a cue whose own sentence follows
   * it in the same stretch of work, so the motion hold has nothing to protect it from.
   */
  setCue(cue: ExpressArgs | null, options?: { withSpeech?: boolean }): void;
  /** Renders a cue that has no speech of its own, once nothing holds the motion. */
  silentCue(cue: ExpressArgs): void;
  /**
   * While held (true), cue-less applyCue skips releasing speech's motion claim so an externally
   * started looping motion (e.g. thinking) is not reset by cue-less filler sentences.
   * Only the motion reset is suppressed; a parked cue still gives its face back after the hold.
   */
  holdMotion(held: boolean): void;
  /** Interrupts an in-progress utterance: dispose/rebuild the pipeline + release the held bubble immediately. */
  interrupt(opts?: { muteCurrentTurn?: boolean }): void;
  /** Starts a break-off at the next sentence boundary; a second call while one is live returns the live handle. */
  breakOff(): SpeechBreakOff;
  /** Whether a break-off is live, from breakOff() until its release or cut. */
  isOnBreak(): boolean;
  /** Ends a barge-in mute window, so the next reply is spoken and not only shown in the bubble. */
  releaseMute(): void;
  /** Whether audio is still owed — speech the backend started on its own included. */
  hasOutstandingSpeech(): boolean;
  /** Cleanup on abnormal end (error/network drop): dispose the pipeline + release the held bubble immediately. No rebuild, as there's no next turn. */
  abort(): void;
  /** Registers a one-shot callback for the boundary of the speech queued so far (the open utterance, else the last queued one; with none, the next boundary) — a caller sequencing its own work behind it. */
  onQueueDrained(callback: () => void): void;
  dispose(): void;
}

export function createSpeechPlayback(options: SpeechPlaybackOptions): SpeechPlayback {
  const { renderer, surfaces } = options;
  const factory = options.createPipeline ?? createTtsPipeline;

  let motionHeld = false;
  let heldCue: ExpressArgs | null = null;
  // The latest speechless cue that arrived while the motion was held — applied on release.
  let heldSilentCue: ExpressArgs | null = null;
  // The clip a cue of speech's own started; a cue-less sentence returns it to idle, and only it.
  let cueMotionClaim: MotionClaim | null = null;
  // The face the current utterance took, and the pipeline index of the sentence that took it.
  let speechFace: { lease: FaceLease; index: number } | null = null;
  let muted = false;
  // An identity marks backend speech; client-side phrases carry none.
  // displayIdentity includes muted text; identity excludes it from playback records.
  // `drained` holds the onQueueDrained callbacks that wait for this utterance's own boundary.
  type Utterance = {
    identity?: UtteranceIdentity;
    displayIdentity?: UtteranceIdentity;
    drained?: Array<() => void>;
  };
  let open: Utterance | null = null;
  // One entry per end() whose playback boundary has not fired yet — mirrors the pipeline's boundary queue.
  const queued: Utterance[] = [];
  // The current mute window already reported its cut-off backend utterance. Clears with `muted`.
  let mutedReported = false;
  // Callbacks registered with no utterance open or queued — they run at the next playback end.
  let drainedCallbacks: Array<() => void> = [];
  // speakAsideAndWait lines waiting for a playback end with no speech owed — settled "cut" where drainedCallbacks are dropped.
  let asideWaiters: Array<(result: "spoken" | "cut") => void> = [];

  function settleAsides(result: "spoken" | "cut"): void {
    const waiters = asideWaiters;
    asideWaiters = [];
    for (const settle of waiters) settle(result);
  }

  /** Shows the new face first, then gives the old one back, so no frame drops to her rest between cues. */
  function takeSpeechFace(lease: FaceLease, index: number): void {
    const previous = speechFace;
    speechFace = { lease, index };
    previous?.lease.release();
  }

  function releaseSpeechFace(): void {
    speechFace?.lease.release();
    speechFace = null;
  }

  // fires when a sentence begins playback or its synth fails — audio-timed expression seam.
  function applyCue(
    cue: ExpressArgs | null,
    voiced: boolean,
    tracked: boolean,
    index: number,
  ): void {
    if (cue?.emotion_id) {
      takeSpeechFace(renderer.showFace({ id: cue.emotion_id as EmotionId }), index);
    } else if (tracked) {
      releaseSpeechFace();
    }
    if (cue?.motion_id) {
      cueMotionClaim = renderer.playMotion({ id: cue.motion_id });
    } else if (voiced && !motionHeld) {
      cueMotionClaim?.release();
      cueMotionClaim = null;
    }
  }

  /** Renders a cue that has no speech of its own: its face holds then gives back, its motion plays. */
  function applySilentCue(cue: ExpressArgs): void {
    if (cue.emotion_id) {
      renderer.showFace({ id: cue.emotion_id as EmotionId }).releaseAfterHold();
    }
    if (cue.motion_id) cueMotionClaim = renderer.playMotion({ id: cue.motion_id });
  }

  function buildPipeline(): TtsPipeline {
    return factory({
      ...options.pipeline,
      onAmplitude: (rms) => {
        // Fires only when real audio plays (synth-failed/TTS-off sentences don't reach here).
        renderer.setMouthOpen(rms);
      },
      onCuePlay: applyCue,
      onIdle: reportAudioOwed,
      onPlaybackEnd: (outcome) => {
        renderer.stopMouth();
        surfaces.finishSpeech(outcome);
        // Only a face taken by a sentence this completion closes belongs to it; a later utterance's stays.
        if (speechFace !== null && outcome !== undefined && speechFace.index < outcome.boundary) {
          releaseSpeechFace();
        }
        const ended = queued.shift();
        if (ended?.identity) options.onUtteranceEnd?.("complete", undefined, ended.identity);
        options.onPlaybackEnd?.();
        reportAudioOwed();
        const callbacks = [...(ended?.drained ?? []), ...drainedCallbacks];
        drainedCallbacks = [];
        for (const callback of callbacks) callback();
        if (!pipeline.hasOutstandingWork()) settleAsides("spoken");
      },
    });
  }

  let pipeline = buildPipeline();
  const stripper = createEmojiStripper();
  const links = createLinkStripper();

  // The disposed pipeline never fires the boundaries it held, so the queue drops with the cut report.
  function closeTracked(split: SpokenSplit): boolean {
    const identity = queued.find((utterance) => utterance.identity)?.identity ?? open?.identity;
    open = null;
    queued.length = 0;
    if (identity) options.onUtteranceEnd?.("interrupted", split, identity);
    return identity !== undefined;
  }

  // Single call site for the reporting expression — every state change that can flip it calls this.
  function reportAudioOwed(): void {
    options.reportAudioOwed?.(pipeline.hasOutstandingWork());
  }

  function delta(text: string, identity?: UtteranceIdentity, aside = false): void {
    const clean = stripper.push(text);
    if (open === null) {
      surfaces.beginSpeech(identity, aside ? { aside } : undefined);
      // A muted remainder still shows in the bubble, and stays out of the record.
      open = {
        identity: !muted && identity ? { ...identity } : undefined,
        displayIdentity: identity ? { ...identity } : undefined,
      };
      if (open.identity) {
        options.onUtteranceStart?.(open.identity);
      } else if (identity && !mutedReported) {
        // The barge-in landed before the answer began: the user talked over all of it.
        mutedReported = true;
        const snapshot = { ...identity };
        options.onUtteranceStart?.(snapshot);
        options.onUtteranceEnd?.("interrupted", undefined, snapshot);
      }
    }
    surfaces.pushSpeech(clean, open.displayIdentity);
    if (!muted) pipeline.pushTextDelta(links.push(clean), identity !== undefined);
    reportAudioOwed();
  }

  function end(): void {
    // a held-back `[…` that never became a link is still spoken.
    const tail = links.flush();
    if (tail) pipeline.pushTextDelta(tail, open?.identity !== undefined);
    muted = false;
    mutedReported = false;
    if (open === null) return;
    // flush held-back emoji carry (discards it — it's all emoji).
    stripper.flush();
    // Keep the bubble until playback ends — onPlaybackEnd releases it via finishSpeech.
    surfaces.endSpeech({ defer: true }, open.displayIdentity);
    // Queued before end(), which fires the boundary inline when nothing was submitted.
    queued.push(open);
    open = null;
    pipeline.end();
    reportAudioOwed();
  }

  function speakAside(text: string): void {
    delta(text, undefined, true);
    end();
  }

  return {
    onSpeechDelta(text, identity) {
      delta(text, identity);
    },
    onSpeechEnd() {
      end();
    },
    onSpeech(text, identity) {
      delta(text, identity);
      end();
    },
    speakAside,
    speakAsideAndWait(text) {
      // Registered first: an empty line ends inside end().
      const done = new Promise<"spoken" | "cut">((resolve) => asideWaiters.push(resolve));
      speakAside(text);
      return done;
    },
    setCue(cue, options) {
      if (muted) return;
      if (motionHeld && !options?.withSpeech) {
        heldCue = cue;
      } else {
        pipeline.setCue(cue);
      }
    },
    silentCue(cue) {
      // Segments of one frame park together, the way a segment's own cues merge before they arrive.
      if (motionHeld) heldSilentCue = mergeCues(heldSilentCue, cue);
      else applySilentCue(cue);
    },
    holdMotion(held) {
      if (held) {
        motionHeld = true;
        heldCue = null;
        // A new hold belongs to a newer turn — the cue parked under the old one is superseded.
        heldSilentCue = null;
        return;
      }
      motionHeld = false;
      if (heldCue !== null) {
        pipeline.setCue(heldCue);
        heldCue = null;
      }
      const silent = heldSilentCue;
      heldSilentCue = null;
      if (silent !== null) applySilentCue(silent);
    },
    interrupt(opts) {
      stripper.reset();
      links.reset();
      // Read before the dispose below — a disposed pipeline reports nothing.
      const split = pipeline.spokenSplit();
      pipeline.dispose();
      pipeline = buildPipeline();
      // The disposed pipeline never fires its boundary — a callback still waiting on it would
      // otherwise fire on whatever drains next, applying a now-superseded turn's cue.
      drainedCallbacks = [];
      settleAsides("cut");
      heldSilentCue = null;
      // Release the held bubble immediately (not deferred).
      surfaces.endSpeech(undefined, open?.displayIdentity);
      const reported = closeTracked(split);
      // The pipeline is rebuilt, so its indices restart; speech's face goes with the cut.
      releaseSpeechFace();
      muted = opts?.muteCurrentTurn === true;
      mutedReported = muted && reported;
      reportAudioOwed();
    },
    abort() {
      stripper.reset();
      links.reset();
      const split = pipeline.spokenSplit();
      // Abnormal end: dispose the pipeline + release the held bubble immediately. No rebuild, as there's no next turn.
      pipeline.dispose();
      // No next turn to drain them, and nothing here should still speak.
      drainedCallbacks = [];
      settleAsides("cut");
      heldSilentCue = null;
      surfaces.endSpeech(undefined, open?.displayIdentity);
      closeTracked(split);
      // Terminal like onPlaybackEnd — no next turn to re-assert a face, so give speech's own back.
      releaseSpeechFace();
      muted = false;
      mutedReported = false;
      reportAudioOwed();
    },
    releaseMute() {
      muted = false;
      mutedReported = false;
    },
    hasOutstandingSpeech() {
      return pipeline.hasOutstandingWork();
    },
    breakOff() {
      return {
        held: Promise.resolve("cut" as const),
        cut: Promise.resolve(),
        say: () => Promise.resolve("cut" as const),
        release: () => {},
      };
    },
    isOnBreak() {
      return false;
    },
    onQueueDrained(callback) {
      // Waits for the speech queued so far: the open utterance, else the last one queued.
      const last = open ?? queued.at(-1);
      if (last) (last.drained ??= []).push(callback);
      else drainedCallbacks.push(callback);
    },
    dispose() {
      pipeline.dispose();
      releaseSpeechFace();
      drainedCallbacks = [];
      settleAsides("cut");
    },
  };
}
