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

import type { FillerTier } from "../../../config/validators/filler";
import type {
  EmotionId,
  ExpressArgs,
  PlaybackOutcome,
  ReactionMarkId,
  SentencePlayback,
  UtteranceIdentity,
} from "../../../contract";
import type { FaceLease, MotionClaim } from "../../../renderer";
import type { RenderEmotionSignal } from "../../../renderer/expression/emotion-resolver";
import { pickSpeechReactionMark } from "./speech-reaction-mark";
import { createSpeechSentences, type SpeechSentence } from "./speech-sentences";
import { createEmojiStripper } from "./strip-emoji";
import { createLinkStripper } from "./strip-links";
import {
  createTtsPipeline,
  mergeCues,
  type SpokenSplit,
  type TtsPipeline,
  type TtsPipelineOptions,
} from "./tts-pipeline";

/** An unvoiced line keeps its reading time at the bubble's 15 characters a second, with this floor for short lines. */
const UNVOICED_LINE_MIN_MS = 1500;
const UNVOICED_CHARS_PER_SEC = 15;

export type StartAsideResult = "played" | "silent" | "failed" | "cut";

interface PlaybackRenderer {
  setMouthOpen(value: number): void;
  stopMouth(): void;
  showFace(signal: RenderEmotionSignal): FaceLease;
  showFaceIfResting(signal: RenderEmotionSignal): FaceLease | null;
  showReactionMark?(mark: ReactionMarkId): void;
  playMotion(motion: { id: string } | null): MotionClaim | null;
}

interface PlaybackSurfaces {
  beginSpeech(
    identity?: UtteranceIdentity,
    opts?: { aside?: boolean; parks?: "new" | "keep"; written?: boolean },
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
  say(line: string, tier?: FillerTier): Promise<"spoken" | "cut">;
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
  /** Called at each voiced sentence start, and once at a reply's first unvoiced sentence. */
  onSentenceStart?: () => void;
  /** A backend utterance opened. Client-side phrases (speakAside) never report. */
  onUtteranceStart?: (identity: UtteranceIdentity) => void;
  onUtteranceEnd?: (
    ended: "complete" | "interrupted",
    split: SpokenSplit | undefined,
    identity: UtteranceIdentity,
  ) => void;
  /** Whether a line is only written in the bubble, read once as it opens; a client-side phrase has no identity. */
  isWritten?: (identity?: UtteranceIdentity) => boolean;
  /** Reports whether her voice is speaking, on changes only: true at the first sentence whose audio starts, false once no line is open and no speech is owed, and on dispose. */
  onSpeaking?: (speaking: boolean) => void;
  /** Whether a co-speech gesture may play at a voiced sentence of a backend line with no motion cue, asked while the motion is not held. */
  canGesture?: () => boolean;
  /** Reports whether she is speaking (audio owed or a break-off live). Called after every state change that can flip it. */
  reportAudioOwed?: (owed: boolean) => void;
  /** The emotion a filler line shows on her face from its first sound; undefined shows none. */
  asideEmotion?: (tier: FillerTier) => EmotionId | undefined;
}

export interface SpeechPlayback {
  /** One speech-text unit (streaming token): accumulate into the bubble + drive TTS playback. Opens the bubble on the first token. */
  onSpeechDelta(delta: string, identity: UtteranceIdentity): void;
  /** Speech end: defer the bubble dwell + flush the pipeline. no-op if there were no deltas. */
  onSpeechEnd(): void;
  /** One speech-text unit (whole): sugar for onSpeechDelta + onSpeechEnd. */
  onSpeech(text: string, identity: UtteranceIdentity): void;
  /** One client-side phrase (thinking filler, failure): spoken like onSpeech, never tracked as backend speech. */
  speakAside(text: string, tier?: FillerTier): void;
  /** speakAside that resolves "spoken" at the first playback end after which no speech is owed, "cut" on interrupt, abort or dispose. */
  speakAsideAndWait(text: string, tier: FillerTier): Promise<"spoken" | "cut">;
  /** One client-side aside with its own voice and face; null while another line is open. done settles when the line leaves the pipeline, cut when cancelled; cancel returns nothing. */
  startAside(
    text: string,
    opts?: { voice?: Record<string, unknown>; face?: EmotionId; written?: boolean },
  ): { done: Promise<StartAsideResult>; cancel(): void } | null;
  /**
   * Forwards a per-beat cue to the pipeline. `withSpeech` marks a cue whose own sentence follows
   * it in the same stretch of work, so the motion hold has nothing to protect it from.
   */
  setCue(cue: ExpressArgs | null, options?: { withSpeech?: boolean }): void;
  /** Renders a cue that has no speech of its own, once nothing holds the motion. */
  silentCue(cue: ExpressArgs): void;
  /**
   * While held (true), a cue-less voiced sentence asks for no client gesture, so an externally
   * started looping motion (e.g. thinking) is not replaced. A parked cue still applies after the hold.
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
  /** Whether an utterance is open: between its first delta and its end. */
  hasOpenUtterance(): boolean;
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
  // Whether her voice is speaking, as the last change reported.
  let speaking = false;
  // The clip speech's own cue or client gesture started; a newer motion replaces it, and an interrupt or abort releases it.
  let cueMotionClaim: MotionClaim | null = null;
  // The face the current utterance took, and the pipeline index of the sentence that took it.
  let speechFace: { lease: FaceLease; index: number } | null = null;
  // The turn whose last spoken emotion decides reaction-mark dedup, and that emotion.
  let lastTurnId: string | null = null;
  let lastTurnEmotion: string | null = null;
  let muted = false;
  // An identity marks backend speech; client-side phrases carry none.
  // displayIdentity includes muted text; identity excludes it from playback records.
  // `drained` holds the onQueueDrained callbacks that wait for this utterance's own boundary.
  type Said = {
    face?: EmotionId;
    cancelled: boolean;
    settle: (result: StartAsideResult) => void;
  };
  type Utterance = {
    identity?: UtteranceIdentity;
    displayIdentity?: UtteranceIdentity;
    drained?: Array<() => void>;
    sentenceStartFired?: boolean;
    /** Decided as it opened: its sentences are shown and not synthesised. */
    written: boolean;
    /** The filler kind a client line opened with; a backend line and a joined aside carry none. */
    tier?: FillerTier;
    /** A said line's face and its done and cancel settlement, in place of a tier's. */
    said?: Said;
    /** The pipeline index of its last submitted sentence. */
    lastIndex?: number;
    /** Asked once at the first sound: undefined not asked yet; null refused, no emotion or given back. */
    face?: FaceLease | null;
  };
  let open: Utterance | null = null;
  // One entry per end() whose playback boundary has not fired yet — mirrors the pipeline's boundary queue.
  const queued: Utterance[] = [];
  // The utterance each submitted sentence belongs to, for the unvoiced sentence-start gate.
  const sentenceUtterances = new Map<number, Utterance>();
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

  function releaseLineFace(utterance: Utterance): void {
    const lease = utterance.face;
    if (!lease) return;
    utterance.face = null;
    lease.release();
  }

  function releaseLineFaces(): void {
    for (const utterance of queued) releaseLineFace(utterance);
  }

  function askFace(emotion: EmotionId | undefined): FaceLease | null {
    return emotion === undefined ? null : renderer.showFaceIfResting({ id: emotion });
  }

  function settleLineDones(result: StartAsideResult): void {
    for (const utterance of [...(open ? [open] : []), ...queued]) {
      const said = utterance.said;
      if (said !== undefined) said.settle(result);
    }
  }

  function releaseSpeechMotion(): void {
    cueMotionClaim?.release();
    cueMotionClaim = null;
  }

  function resetSpeechReactionMark(): void {
    lastTurnId = null;
    lastTurnEmotion = null;
  }

  // fires when a sentence begins playback or its synth fails — audio-timed expression seam.
  function applyCue(
    cue: ExpressArgs | null,
    voiced: boolean,
    tracked: boolean,
    index: number,
  ): void {
    if (tracked) {
      // Each reply dedups its own emotion transitions; sentences of one turn share the state.
      const turnId = sentenceUtterances.get(index)?.identity?.turn_id ?? null;
      const previous = turnId === lastTurnId ? lastTurnEmotion : null;
      const { mark, nextEmotion } = pickSpeechReactionMark(cue, previous);
      lastTurnId = turnId;
      lastTurnEmotion = nextEmotion;
      if (mark !== null) renderer.showReactionMark?.(mark);
    }
    if (cue?.emotion_id) {
      takeSpeechFace(
        renderer.showFace({ id: cue.emotion_id as EmotionId, strength: cue.strength }),
        index,
      );
    } else if (tracked) {
      releaseSpeechFace();
    }
    if (cue?.motion_id) {
      cueMotionClaim = renderer.playMotion({ id: cue.motion_id }) ?? cueMotionClaim;
    } else if (tracked && voiced && !motionHeld && options.canGesture?.()) {
      cueMotionClaim = renderer.playMotion({ id: "talk" }) ?? cueMotionClaim;
    }
  }

  /** Renders a cue that has no speech of its own: its face holds then gives back, its motion plays. */
  function applySilentCue(cue: ExpressArgs): void {
    if (cue.emotion_id) {
      renderer
        .showFace({ id: cue.emotion_id as EmotionId, strength: cue.strength })
        .releaseAfterHold();
    }
    if (cue.motion_id)
      cueMotionClaim = renderer.playMotion({ id: cue.motion_id }) ?? cueMotionClaim;
  }

  /** Applies a cue with no speech behind it, parking it while a motion is held. */
  function queueSilentCue(cue: ExpressArgs): void {
    // Segments of one frame park together, the way a segment's own cues merge before they arrive.
    if (motionHeld) heldSilentCue = mergeCues(heldSilentCue, cue);
    else applySilentCue(cue);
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
  async function speakLine(
    line: string,
    parks: "new" | "keep",
    tier?: FillerTier,
  ): Promise<PlaybackOutcome | "cut"> {
    const began = Date.now();
    surfaces.beginSpeech(undefined, { aside: true, parks });
    const shown = createEmojiStripper().push(line);
    const aside = createLinkStripper();
    const spoken = aside.push(shown).text + aside.flush().text;
    surfaces.pushSpeech(shown);
    surfaces.endSpeech({ defer: true });
    let lineFace: FaceLease | null | undefined;
    const pending = pipeline.interject(spoken, options.isWritten?.(), tier, () => {
      lineFace = tier === undefined ? null : askFace(options.asideEmotion?.(tier));
    });
    reportAudioOwed();
    const result = await pending;
    lineFace?.release();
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
    const run = speakLine(resumeLine, "keep", "resume");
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
      onSentencePlayback: (event) => {
        emit(() => surfaces.speechPlayback(event));
        if (event.type === "start") reportSpeaking(true);
        const utterance = sentenceUtterances.get(event.sentence);
        if (event.type === "start") {
          if (utterance) {
            utterance.sentenceStartFired = true;
            if (
              utterance.face === undefined &&
              (utterance.tier !== undefined || utterance.said !== undefined)
            ) {
              const emotion =
                utterance.said !== undefined
                  ? utterance.said.face
                  : utterance.tier === undefined
                    ? undefined
                    : options.asideEmotion?.(utterance.tier);
              utterance.face = askFace(emotion);
            }
          }
          options.onSentenceStart?.();
          return;
        }
        if (utterance && event.sentence === utterance.lastIndex) releaseLineFace(utterance);
        if (event.type === "end") return;
        if (!utterance?.sentenceStartFired) {
          if (utterance) utterance.sentenceStartFired = true;
          options.onSentenceStart?.();
        }
      },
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
        const said = ended?.said;
        if (said !== undefined) {
          said.settle(
            said.cancelled
              ? "cut"
              : outcome?.failed
                ? "failed"
                : outcome?.played
                  ? "played"
                  : "silent",
          );
        }
        if (outcome !== undefined) {
          for (const index of sentenceUtterances.keys()) {
            if (index < outcome.boundary) sentenceUtterances.delete(index);
          }
        }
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
  // The line's one sentence cutting: slices for the bubble, spoken text for the voice.
  let sentences = createSpeechSentences();
  // Whether the sentence now being cut is backend speech; a client line's delta marks its own.
  let lineTracked = false;
  // The filler kind a client line opened with; a backend line and a joined aside carry none.
  let lineTier: FillerTier | undefined;
  // The voice direction a startAside was given, handed to each sentence's synth.
  let lineVoice: Record<string, unknown> | undefined;

  function resetLine(): void {
    sentences = createSpeechSentences();
    lineTracked = false;
    lineTier = undefined;
    lineVoice = undefined;
  }

  // Hands the bubble one sentence's raw slice and the voice its spoken text, with the index it gave it.
  function pushSentence(sentence: SpeechSentence): void {
    const display = open?.displayIdentity;
    const index = muted
      ? -1
      : pipeline.pushSentence(sentence.spoken, lineTracked, open?.written, lineTier, lineVoice);
    if (index !== -1 && open) {
      sentenceUtterances.set(index, open);
      open.lastIndex = index;
    }
    emit(() => surfaces.pushSpeech(sentence.slice, display, index === -1 ? undefined : index));
  }

  // The unspoken half of a cut: the sentences the pipeline never played, then the text a tracked
  // line still holds; a client line's text belongs to no report, even a queued reply's.
  function cutSplit(): SpokenSplit {
    const split = pipeline.spokenSplit();
    const tail = open?.identity === undefined ? "" : sentences.held();
    return tail === ""
      ? split
      : { ...split, unspoken: split.unspoken === "" ? tail : `${split.unspoken} ${tail}` };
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
    if (open === null && !speechOwed()) reportSpeaking(false);
  }

  // Reports the speaking state only when it flips.
  function reportSpeaking(next: boolean): void {
    if (speaking === next) return;
    speaking = next;
    options.onSpeaking?.(next);
  }

  type StartAsideSubmission = {
    voice?: Record<string, unknown>;
    written?: boolean;
    said: Said;
  };

  function delta(
    text: string,
    identity?: UtteranceIdentity,
    tier?: FillerTier,
    startAside?: StartAsideSubmission,
  ): void {
    if (open === null) {
      resetLine();
      const aside = identity === undefined;
      lineTier = tier;
      lineVoice = startAside?.voice;
      const written =
        startAside !== undefined
          ? (startAside.written ?? false)
          : (options.isWritten?.(identity) ?? false);
      const opts =
        aside || written ? { ...(aside && { aside }), ...(written && { written }) } : undefined;
      emit(() => surfaces.beginSpeech(identity, opts));
      // A muted remainder still shows in the bubble, and stays out of the record.
      open = {
        identity: !muted && identity ? { ...identity } : undefined,
        displayIdentity: identity ? { ...identity } : undefined,
        written,
        tier: lineTier,
        ...(startAside === undefined ? {} : { said: startAside.said }),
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
    for (const sentence of sentences.push(text)) pushSentence(sentence);
    reportAudioOwed();
  }

  function end(): void {
    // The rest of the line closes its last sentence, so nothing it held is left unspoken.
    if (open !== null) for (const sentence of sentences.flush()) pushSentence(sentence);
    muted = false;
    mutedReported = false;
    if (open === null) return;
    // A backend utterance's untaken cue plays as a silent cue once its playback ends.
    if (open.identity !== undefined) {
      const cue = pipeline.takeCue();
      if (cue && (cue.emotion_id || cue.motion_id)) {
        (open.drained ??= []).push(() => queueSilentCue(cue));
      }
    }
    // Keep the bubble until playback ends — onPlaybackEnd releases it via finishSpeech.
    const display = open.displayIdentity;
    emit(() => surfaces.endSpeech({ defer: true }, display));
    // Queued before end(), which fires the boundary inline when nothing was submitted.
    queued.push(open);
    open = null;
    pipeline.end();
    reportAudioOwed();
  }

  function speakAside(text: string, tier?: FillerTier): void {
    if (tier === undefined && open !== null) return;
    delta(text, undefined, tier);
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
    speakAsideAndWait(text, tier) {
      // Registered first: an empty line ends inside end().
      const done = new Promise<"spoken" | "cut">((resolve) => asideWaiters.push(resolve));
      speakAside(text, tier);
      return done;
    },
    startAside(text, opts = {}) {
      if (open !== null) return null;
      let resolveDone!: (result: StartAsideResult) => void;
      const done = new Promise<StartAsideResult>((resolve) => {
        resolveDone = resolve;
      });
      let finished = false;
      const settle = (result: StartAsideResult): void => {
        if (finished) return;
        finished = true;
        resolveDone(result);
      };
      const said: Said = { face: opts.face, cancelled: false, settle };
      delta(text, undefined, undefined, {
        voice: opts.voice,
        written: opts.written,
        said,
      });
      const utterance = open;
      if (utterance === null) return null;
      end();
      return {
        done,
        cancel() {
          if (finished || said.cancelled) return;
          said.cancelled = true;
          const indices: number[] = [];
          for (const [index, owner] of sentenceUtterances) {
            if (owner === utterance) indices.push(index);
          }
          pipeline.cancelSentences(indices);
          releaseLineFace(utterance);
        },
      };
    },
    setCue(cue, options) {
      if (muted) return;
      if (cue && !cue.emotion_id && !cue.motion_id && !cue.voice && cue.strength !== undefined) {
        return;
      }
      if (motionHeld && !options?.withSpeech) {
        heldCue = cue;
      } else {
        pipeline.setCue(cue);
      }
    },
    silentCue(cue) {
      queueSilentCue(cue);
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
      settleLineDones("cut");
      resetLine();
      pipeline.dispose();
      pipeline = buildPipeline();
      sentenceUtterances.clear();
      // The disposed pipeline never fires its boundary — a callback still waiting on it would
      // otherwise fire on whatever drains next, applying a now-superseded turn's cue.
      drainedCallbacks = [];
      settleAsides("cut");
      heldSilentCue = null;
      // Release the held bubble immediately (not deferred).
      surfaces.endSpeech(undefined, open?.displayIdentity);
      releaseLineFaces();
      const reported = closeTracked(split);
      // The pipeline is rebuilt, so its indices restart; speech's face goes with the cut.
      releaseSpeechFace();
      releaseSpeechMotion();
      resetSpeechReactionMark();
      muted = opts?.muteCurrentTurn === true;
      mutedReported = muted && reported;
      reportAudioOwed();
    },
    abort() {
      cutBreakOff();
      const split = cutSplit();
      settleLineDones("cut");
      resetLine();
      sentenceUtterances.clear();
      // Abnormal end: dispose the pipeline + release the held bubble immediately. No rebuild, as there's no next turn.
      pipeline.dispose();
      // No next turn to drain them, and nothing here should still speak.
      drainedCallbacks = [];
      settleAsides("cut");
      heldSilentCue = null;
      surfaces.endSpeech(undefined, open?.displayIdentity);
      releaseLineFaces();
      closeTracked(split);
      // Terminal like onPlaybackEnd — no next turn to re-assert a face, so give speech's own back.
      releaseSpeechFace();
      releaseSpeechMotion();
      resetSpeechReactionMark();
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
    hasOpenUtterance() {
      return open !== null;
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
        say: (line, tier) => {
          if (session.state !== "held") return Promise.resolve("cut" as const);
          const parks = session.lineSaid ? "keep" : "new";
          session.lineSaid = true;
          session.resumed = false;
          const run = speakLine(line, parks, tier);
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
        releaseLineFaces();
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
      settleLineDones("cut");
      pipeline.dispose();
      sentenceUtterances.clear();
      releaseLineFaces();
      releaseSpeechFace();
      resetSpeechReactionMark();
      drainedCallbacks = [];
      settleAsides("cut");
      reportSpeaking(false);
    },
  };
}
