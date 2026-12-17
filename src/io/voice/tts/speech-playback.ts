/**
 * Glue connecting TTS playback ↔ renderer mouth shape ↔ speech-bubble lifetime.
 *
 * Wires three halves together:
 *  - tts-pipeline onAmplitude → renderer.setMouthOpen  (mouth follows TTS volume)
 *  - tts-pipeline onCuePlay → the sentence's face, held by a lease speech gives back
 *  - tts-pipeline onPlaybackEnd → renderer.stopMouth + surfaces.finishSpeech + speech's face back
 *  - onSpeechDelta/onSpeechEnd → one sentence at a time: its raw markdown slice to the bubble, its
 *    spoken text to the pipeline, whose playback position comes back as surfaces.speechPlayback
 *
 * The bubble is held via endSpeech({ defer:true }) and only dwells→fades once playback ends
 * (onPlaybackEnd) through finishSpeech(). Even on turns where audio never plays (TTS disabled/empty
 * text/all-failed), the pipeline fires onPlaybackEnd, so the bubble is never trapped forever.
 *
 * interrupt() disposes the current pipeline and builds a new one, releasing any held bubble immediately (non-defer).
 *
 * A break-off parks the pipeline at a sentence boundary, plays one client line in the bubble, and
 * then resumes the queue; a resume line restores the interrupted line before it plays on.
 */

import type {
  EmotionId,
  ExpressArgs,
  PlaybackOutcome,
  SentencePlayback,
  UtteranceIdentity,
} from "../../../contract";
import type { FaceLease, MotionClaim } from "../../../renderer";
import type { RenderEmotionSignal } from "../../../renderer/expression/emotion-resolver";
import { createSentenceSegmenter } from "./sentence-segmenter";
import { createEmojiStripper } from "./strip-emoji";
import { createLinkStripper, type LinkSpan } from "./strip-links";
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

/** An unvoiced line keeps its reading time at the bubble's 15 characters a second, with this floor for short lines. */
const UNVOICED_LINE_MIN_MS = 1500;
const UNVOICED_CHARS_PER_SEC = 15;

interface PlaybackRenderer {
  setMouthOpen(value: number): void;
  stopMouth(): void;
  showFace(signal: RenderEmotionSignal): FaceLease;
  playMotion(motion: { id: string } | null): MotionClaim | null;
}

interface PlaybackSurfaces {
  beginSpeech(
    identity?: UtteranceIdentity,
    opts?: { aside?: boolean; parks?: "new" | "keep" },
  ): void;
  pushSpeech(text: string, identity?: UtteranceIdentity, sentence?: number): void;
  endSpeech(opts?: { defer?: boolean }, identity?: UtteranceIdentity): void;
  finishSpeech(outcome?: PlaybackOutcome): void;
  speechPlayback(event: SentencePlayback): void;
  /** Shows the line a parking beginSpeech set aside, fully revealed, with its deferred state. */
  restoreSpeech(): void;
}

export interface SpeechBreakOff {
  /** "held" once the sentence playing has ended and her speech waits; "cut" when Stop, a new turn, barge-in, abort or dispose came first, or release() ran before the hold. */
  readonly held: Promise<"held" | "cut">;
  /** Resolved whenever the handle is cut, before or after "held". */
  readonly cut: Promise<void>;
  /** Speaks one line while held: the bubble parks the interrupted line and shows this one. "spoken" when it played, failed or was skipped; "cut" on interrupt/abort/dispose. Ignored (resolves "cut") unless held. */
  say(line: string): Promise<"spoken" | "cut">;
  /** Ends the break-off. `resumeLine` is drawn only when she will speak it: a line was said and speech is queued. */
  release(resumeLine: () => string | undefined): void;
}

export interface SpeechPlaybackOptions {
  renderer: PlaybackRenderer;
  surfaces: PlaybackSurfaces;
  /** Base options injected when building the pipeline (synth, sink, …). onAmplitude/onPlaybackEnd/onIdle are overridden here. */
  pipeline: Omit<
    TtsPipelineOptions,
    "onAmplitude" | "onPlaybackEnd" | "onCuePlay" | "onIdle" | "onInterjectEnd"
  >;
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
  /** Reports whether she is speaking (audio owed or a break-off live). Called after every state change that can flip it. */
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
  /** Ends a barge-in mute window, so the next reply is spoken and not only shown in the bubble. */
  releaseMute(): void;
  /** Whether she is speaking: audio still owed (speech the backend started on its own included), or a break-off live. */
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

  // A break-off: her speech waits at a sentence boundary, one aside line plays, then the queue plays on.
  type BreakSession = {
    state: "waiting" | "held" | "ending" | "cut";
    lineSaid: boolean;
    /** The last aside line still playing, so an end that lands mid-line waits for it. */
    lineRun: Promise<PlaybackOutcome | "cut"> | null;
    /** The end currently running; a later release replaces it and a revive clears it. */
    end: object | null;
    /** A resume line is the last thing she said, so a later end restores without another. */
    resumed: boolean;
    held: Promise<"held" | "cut">;
    cut: Promise<void>;
    settleHeld(result: "held" | "cut"): void;
    settleCut(): void;
    handle: SpeechBreakOff;
  };
  let onBreak: BreakSession | null = null;
  // True from breakOff() until its release ends or it is cut: her speech is not done until then.
  let breakLive = false;
  // Her speech's surface calls wait here while the bubble shows the aside lines.
  let parkedCalls: Array<() => void> | null = null;
  // The voicing of each interjected line, in the order the lines play.
  const interjectOutcomes: PlaybackOutcome[] = [];

  // The bubble shows one line at a time: a reply's calls wait while a break-off holds the bubble.
  function emit(call: () => void): void {
    if (parkedCalls) parkedCalls.push(call);
    else call();
  }

  // Ends the live break-off where it stands: no resume line, and the parked calls are dropped.
  function cutBreakOff(): void {
    const session = onBreak;
    onBreak = null;
    parkedCalls = null;
    // A cut ends the break she owed speech for; the caller reports the new state once it settles.
    breakLive = false;
    if (!session) return;
    session.state = "cut";
    session.settleHeld("cut");
    session.settleCut();
  }

  // Speaks one aside line while held: the bubble parks the interrupted line and shows this one.
  // "new" parks the line showing now, replacing an earlier break-off's park; "keep" shows this one over that park.
  // Returns the line's voicing once it played, without finishing it: the break-off's end makes one terminal call.
  async function speakLine(line: string, parks: "new" | "keep"): Promise<PlaybackOutcome | "cut"> {
    const began = Date.now();
    surfaces.beginSpeech(undefined, { aside: true, parks });
    const shown = createEmojiStripper().push(line);
    const aside = createLinkStripper();
    const spoken = aside.push(shown).text + aside.flush().text;
    surfaces.pushSpeech(shown);
    surfaces.endSpeech({ defer: true });
    const pending = pipeline.interject(spoken);
    reportAudioOwed();
    const result = await pending;
    renderer.stopMouth();
    reportAudioOwed();
    if (result === "cut") return "cut";
    const outcome = interjectOutcomes.shift() ?? { played: false, failed: false };
    // An unvoiced line keeps its reading time, so the next line or the restore cannot erase it unread.
    const reading = Math.max(
      UNVOICED_LINE_MIN_MS,
      Math.ceil((line.length * 1000) / UNVOICED_CHARS_PER_SEC),
    );
    const left = reading - (Date.now() - began);
    if (!outcome.played && left > 0) await new Promise((resolve) => setTimeout(resolve, left));
    return outcome;
  }

  // Replays her speech's surface calls, then lets the rest of the queue play on.
  function resumeSpeech(): void {
    const calls = parkedCalls;
    parkedCalls = null;
    for (const call of calls ?? []) call();
    pipeline.release();
    breakLive = false;
    reportAudioOwed();
  }

  // Completes the end that is still running: a revived session stays live, a cut one already cleared.
  function finishEnd(session: BreakSession): void {
    if (onBreak === session) onBreak = null;
    resumeSpeech();
  }

  function releaseBreakOff(session: BreakSession, line: () => string | undefined): void {
    if (onBreak !== session) return;
    if (session.state === "waiting") {
      // Released before the boundary: the hold never happens.
      pipeline.release();
      cutBreakOff();
      reportAudioOwed();
      return;
    }
    if (session.state !== "held") return;
    // The session stays live until its end completes, so a cut or a new card can still reach it.
    session.state = "ending";
    const end = (session.end = {});
    const parkedAtRelease = parkedCalls?.length ?? 0;
    const remains = pipeline.hasQueuedSpeech() || open !== null;
    const resumeLine = session.lineSaid && remains && !session.resumed ? line() : undefined;
    void endBreakOff(session, end, parkedAtRelease, remains, resumeLine);
  }

  // Ends the break-off with one terminal call for its temporary lines, after the last one has played.
  // A cut, a revive or a later release supersedes the end: only the current one goes on.
  async function endBreakOff(
    session: BreakSession,
    end: object,
    parkedAtRelease: number,
    remains: boolean,
    resumeLine: string | undefined,
  ): Promise<void> {
    const current = (): boolean => session.state === "ending" && session.end === end;
    const last = session.lineRun === null ? undefined : await session.lineRun;
    if (!current()) return;
    if (!session.lineSaid || last === "cut") {
      finishEnd(session);
      return;
    }
    if (!remains) {
      // Only the calls parked up to the release belong to the interrupted line; later speech still shows.
      const later = parkedCalls?.slice(parkedAtRelease) ?? [];
      parkedCalls = later.length > 0 ? later : null;
      surfaces.finishSpeech(last);
      finishEnd(session);
      return;
    }
    if (resumeLine === undefined) {
      surfaces.restoreSpeech();
      finishEnd(session);
      return;
    }
    // The resume line plays without a finish; the interrupted line comes back once it is done.
    const run = speakLine(resumeLine, "keep");
    session.lineRun = run;
    session.resumed = true;
    const result = await run;
    if (!current()) return;
    if (result !== "cut") surfaces.restoreSpeech();
    finishEnd(session);
  }

  function buildPipeline(): TtsPipeline {
    return factory({
      ...options.pipeline,
      onAmplitude: (rms) => {
        // Fires only when real audio plays (synth-failed/TTS-off sentences don't reach here).
        renderer.setMouthOpen(rms);
      },
      onCuePlay: applyCue,
      onSentencePlayback: (event) => emit(() => surfaces.speechPlayback(event)),
      onIdle: reportAudioOwed,
      onInterjectEnd: (outcome) => {
        interjectOutcomes.push(outcome);
      },
      onPlaybackEnd: (outcome) => {
        renderer.stopMouth();
        emit(() => surfaces.finishSpeech(outcome));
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

  // The line in, sentence by sentence: the display text it has shown, the spoken text its
  // segmenter cut, and the raw index of each spoken character, so every sentence carries its
  // whole markdown slice — a link's `](url)` included — beside the words the voice says.
  let stripper = createEmojiStripper();
  let links = createLinkStripper();
  let segmenter = createSentenceSegmenter();
  let rawLine = "";
  let spoken = "";
  let rawAt: number[] = [];
  // The spoken index just past the last sentence handled and the raw index just past the last slice.
  let spokenAt = 0;
  let sliceAt = 0;
  let spans: LinkSpan[] = [];
  // Whether the sentence now being cut is backend speech; a client line's delta marks its own.
  let lineTracked = false;
  // A sentence whose cut fell inside a link's label waits here for the sentence it joins.
  let pending: { text: string; at: number } | null = null;

  function resetLine(): void {
    stripper = createEmojiStripper();
    links = createLinkStripper();
    segmenter = createSentenceSegmenter();
    rawLine = "";
    spoken = "";
    rawAt = [];
    spokenAt = 0;
    sliceAt = 0;
    spans = [];
    pending = null;
    lineTracked = false;
  }

  // Hands the bubble one sentence's raw slice and the voice its spoken text, with the index it gave it.
  function pushSlice(text: string, start: number, end: number): void {
    const slice = rawLine.slice(start, end);
    sliceAt = end;
    const display = open?.displayIdentity;
    const index = muted ? -1 : pipeline.pushSentence(text, lineTracked);
    emit(() => surfaces.pushSpeech(slice, display, index === -1 ? undefined : index));
  }

  // One closed sentence: its raw slice ends where its last spoken character does, past any link
  // syntax that belongs with its label; a cut inside a link's label joins the next sentence.
  function saySentence(spokenSentence: string, last: boolean): void {
    const at = spoken.indexOf(spokenSentence, spokenAt);
    spokenAt = at + spokenSentence.length;
    const endOfSpeech = rawAt[spokenAt - 1] + 1;
    const text = pending === null ? spokenSentence : `${pending.text} ${spokenSentence}`;
    const start = pending === null ? sliceAt : pending.at;
    pending = null;
    if (!last && spans.some((span) => span.start <= endOfSpeech && endOfSpeech < span.end)) {
      pending = { text, at: start };
      return;
    }
    let end = endOfSpeech;
    for (const span of spans) if (span.start <= end && end < span.end) end = span.end;
    pushSlice(text, start, last ? rawLine.length : end);
  }

  // The line's rest: a bracket run that never became a link, then the segmenter's held text.
  function flushSpeech(): void {
    const tail = links.flush();
    if (tail.text !== "") {
      rawAt.push(...tail.raw);
      spans.push(...tail.links);
      spoken += tail.text;
      for (const sentence of segmenter.push(tail.text)) saySentence(sentence, false);
    }
    // flush held-back emoji carry (discards it — it's all emoji).
    stripper.flush();
    const rest = segmenter.flush();
    if (rest !== null) saySentence(rest, true);
    const held = pending;
    pending = null;
    if (held) pushSlice(held.text, held.at, rawLine.length);
  }

  // The unspoken half of a cut: the sentence the segmenter holds and the one waiting on a link.
  function cutSplit(): SpokenSplit {
    const split = pipeline.spokenSplit();
    const tail = [pending?.text, segmenter.peek()].filter(Boolean).join(" ");
    if (tail !== "" && open?.identity !== undefined) {
      split.unspoken = split.unspoken === "" ? tail : `${split.unspoken} ${tail}`;
    }
    return split;
  }

  // The disposed pipeline never fires the boundaries it held, so the queue drops with the cut report.
  function closeTracked(split: SpokenSplit): boolean {
    const identity = queued.find((utterance) => utterance.identity)?.identity ?? open?.identity;
    open = null;
    queued.length = 0;
    if (identity) options.onUtteranceEnd?.("interrupted", split, identity);
    return identity !== undefined;
  }

  // Is she speaking: audio owed, or a break-off live until its release ends or it is cut.
  function speechOwed(): boolean {
    return breakLive || pipeline.hasOutstandingWork();
  }

  // Single call site for the reporting expression — every state change that can flip it calls this.
  function reportAudioOwed(): void {
    options.reportAudioOwed?.(speechOwed());
  }

  function delta(text: string, identity?: UtteranceIdentity, aside = false): void {
    if (open === null) {
      resetLine();
      emit(() => surfaces.beginSpeech(identity, aside ? { aside } : undefined));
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
    lineTracked = identity !== undefined;
    const shown = stripper.push(text);
    rawLine += shown;
    const stripped = links.push(shown);
    rawAt.push(...stripped.raw);
    spans.push(...stripped.links);
    spoken += stripped.text;
    for (const sentence of segmenter.push(stripped.text)) saySentence(sentence, false);
    reportAudioOwed();
  }

  function end(): void {
    // The rest of the line closes its last sentence, so nothing it held is left unspoken.
    if (open !== null) flushSpeech();
    muted = false;
    mutedReported = false;
    if (open === null) return;
    // Keep the bubble until playback ends — onPlaybackEnd releases it via finishSpeech.
    const display = open.displayIdentity;
    emit(() => surfaces.endSpeech({ defer: true }, display));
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
      cutBreakOff();
      // Read before the dispose below — a disposed pipeline reports nothing.
      const split = cutSplit();
      resetLine();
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
      cutBreakOff();
      const split = cutSplit();
      resetLine();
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
      return speechOwed();
    },
    breakOff() {
      if (onBreak) {
        // A released break-off is still live until its end completes; a new card resumes it.
        if (onBreak.state === "ending") {
          onBreak.state = "held";
          onBreak.end = null;
        }
        return onBreak.handle;
      }
      let settleHeld!: (result: "held" | "cut") => void;
      let settleCut!: () => void;
      const session: BreakSession = {
        state: "waiting",
        lineSaid: false,
        lineRun: null,
        end: null,
        resumed: false,
        held: new Promise<"held" | "cut">((resolve) => {
          settleHeld = resolve;
        }),
        cut: new Promise<void>((resolve) => {
          settleCut = resolve;
        }),
        settleHeld: (result) => settleHeld(result),
        settleCut: () => settleCut(),
        handle: undefined as unknown as SpeechBreakOff,
      };
      session.handle = {
        held: session.held,
        cut: session.cut,
        say: (line) => {
          if (session.state !== "held") return Promise.resolve("cut" as const);
          const parks = session.lineSaid ? "keep" : "new";
          session.lineSaid = true;
          session.resumed = false;
          const run = speakLine(line, parks);
          session.lineRun = run;
          return run.then((result) => (result === "cut" ? ("cut" as const) : ("spoken" as const)));
        },
        release: (resumeLine) => releaseBreakOff(session, resumeLine),
      };
      onBreak = session;
      breakLive = true;
      reportAudioOwed();
      void pipeline.hold().then((result) => {
        if (onBreak !== session) return;
        if (result === "cut") {
          cutBreakOff();
          return;
        }
        renderer.stopMouth();
        session.state = "held";
        parkedCalls = [];
        session.settleHeld("held");
      });
      return session.handle;
    },
    onQueueDrained(callback) {
      // Waits for the speech queued so far: the open utterance, else the last one queued.
      const last = open ?? queued.at(-1);
      if (last) (last.drained ??= []).push(callback);
      else drainedCallbacks.push(callback);
    },
    dispose() {
      cutBreakOff();
      pipeline.dispose();
      releaseSpeechFace();
      drainedCallbacks = [];
      settleAsides("cut");
    },
  };
}
