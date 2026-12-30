/**
 * Per-sentence TTS → plays the submitted sentences in submission-index order.
 * synths run concurrently, but playback stays in submission order even if responses arrive out of order.
 */

import type { FillerTier } from "../../../config/validators/filler";
import type { ExpressArgs, PlaybackOutcome, SentencePlayback } from "../../../contract";
import { createLogger, type Logger } from "../../../logger";
import { type AudioSink, createWebAudioSink } from "./audio-player";
import type { TtsSynth, TtsSynthOptions } from "./tts-synth";
import type { VoiceGate } from "./voice-gate";

/** When synth rejects with this value it's a silent skip — takes the failed-skip path with no error log. */
export const TTS_SKIP: unique symbol = Symbol("TTS_SKIP");

/** Carries `from`'s emotion onto `into`; a new emotion without a strength clears the earlier strength. */
export function carryEmotion(into: ExpressArgs, from: ExpressArgs | null): void {
  if (!from?.emotion_id) return;
  into.emotion_id = from.emotion_id;
  if (from.strength !== undefined) into.strength = from.strength;
  else delete into.strength;
}

/** Two cues as one: the later value wins the field it carries; a voice comes from the later cue only. */
export function mergeCues(base: ExpressArgs | null, next: ExpressArgs): ExpressArgs {
  const merged: ExpressArgs = {};
  carryEmotion(merged, base);
  if (base?.motion_id) merged.motion_id = base.motion_id;
  carryEmotion(merged, next);
  if (next.motion_id) merged.motion_id = next.motion_id;
  if (next.voice !== undefined) merged.voice = next.voice;
  if (next.voice_spec_id !== undefined) merged.voice_spec_id = next.voice_spec_id;
  return merged;
}

export interface TtsPipelineOptions {
  synth: TtsSynth;
  sink?: AudioSink;
  onAmplitude?: (rms: number) => void;
  // Fires once after end() when the last chunk finishes playing (or when there are no chunks to play).
  onPlaybackEnd?: (outcome?: PlaybackOutcome & { boundary: number }) => void;
  // The pump went idle: every sentence submitted so far has played or failed.
  onIdle?: () => void;
  // Fires once when each sentence starts playing (or on synth-failure skip). null = no cue for this sentence.
  // `voiced` is true once the sentence reaches its sink playback attempt, false when its synth failed or was skipped.
  // `tracked` marks backend speech; `index` is the sentence's submission index.
  onCuePlay?: (cue: ExpressArgs | null, voiced: boolean, tracked: boolean, index: number) => void;
  // Fires when a sentence's synth rejects for real (TTS_SKIP does not count) — the synth request failed.
  // `tracked` is the sentence's tracked flag: backend speech, not a client-side phrase.
  onSynthFailure?: (tracked: boolean, error: unknown) => void;
  // Fires when a sentence's clip starts playing, ends, or is never heard; `sentence` is its submission index.
  onSentencePlayback?: (event: SentencePlayback) => void;
  // Fires once when an interjected line's playback attempt ends: whether its clip reached the sink, and whether it failed.
  onInterjectEnd?: (outcome: PlaybackOutcome) => void;
  // Concurrent-synth cap. Default 1 = serial. The function form is evaluated per drain, reading config lazily.
  maxInflight?: number | (() => number);
  // Held from an utterance's first played sentence to its completion boundary.
  gate?: VoiceGate;
  logger?: Logger;
}

/** What the listener heard of the tracked text, and what was still owed when it was cut. */
export interface SpokenSplit {
  spoken: string;
  unspoken: string;
}

export interface TtsPipeline {
  /** Submits one closed sentence and returns its index; blank text submits nothing and returns -1. `tracked` marks backend speech; a `written` one is skipped like an unvoiced sentence. */
  pushSentence(
    text: string,
    tracked: boolean,
    written?: boolean,
    tier?: FillerTier,
    voice?: Record<string, unknown>,
  ): number;
  setCue(cue: ExpressArgs | null): void;
  /** Returns the untaken pending cue and clears it. */
  takeCue(): ExpressArgs | null;
  end(): void;
  dispose(): void;
  /** True while a clip plays, submitted sentences wait to play, or an interjected line is owed. */
  hasOutstandingWork(): boolean;
  /** True while submitted sentences wait to play. */
  hasQueuedSpeech(): boolean;
  /** Starts a hold at the next sentence boundary, keeping the voice gate; at most one at a time. */
  hold(): Promise<"held" | "cut">;
  /** Speaks one line outside the sentence queue while held, or skips a `written` one; "cut" when not held or disposed. `onStart` fires when its clip starts sounding. */
  interject(
    text: string,
    written?: boolean,
    tier?: FillerTier,
    onStart?: () => void,
  ): Promise<"spoken" | "cut">;
  /** Ends the hold and resumes the pump. */
  release(): void;
  /** Cancels those sentences: never played, with boundaries firing as always. */
  cancelSentences(indices: readonly number[]): void;
  /** The tracked text split at what playback reached. Read it before dispose(); after, both halves are empty. */
  spokenSplit(): SpokenSplit;
}

export function createTtsPipeline(options: TtsPipelineOptions): TtsPipeline {
  const log: Logger = options.logger ?? createLogger("tts-pipeline");
  const synth: TtsSynth = options.synth;
  const skipSynth: TtsSynth = () => Promise.reject(TTS_SKIP);
  const sink: AudioSink = options.sink ?? createWebAudioSink();
  const gate = options.gate;
  // Evaluated at drain time — the function form reads the hot-reload config value each time.
  const resolveMaxInflight = (): number => {
    const v =
      typeof options.maxInflight === "function" ? options.maxInflight() : options.maxInflight;
    // ?? 1 does not catch NaN; non-finite (NaN/±Infinity) would hang or unbound the drain.
    const n = Math.floor(v ?? 1);
    return Number.isFinite(n) ? Math.max(1, n) : 1;
  };

  const abort = new AbortController();

  let pendingCue: ExpressArgs | null = null;
  let disposed = false;

  const results = new Map<number, ArrayBuffer>();
  // One abort controller per synth in flight, so skipping a sentence can cancel only its request.
  const synths = new Map<number, AbortController>();
  // One entry per submitted sentence, in index order, until its completion boundary fires.
  const entries = new Map<
    number,
    { text: string; tracked: boolean; played: boolean; started: boolean; failed: boolean }
  >();
  const failed = new Set<number>();
  const cues = new Map<number, ExpressArgs | null>();
  const pending: Array<{
    index: number;
    input: string;
    written: boolean;
    opts?: TtsSynthOptions;
  }> = [];
  let inFlight = 0;
  let submitted = 0;
  let nextToPlay = 0;
  let pumping = false;
  let held = false;
  // A hold parks the pump at the next sentence boundary, so the rest of her speech waits.
  let holdFlag = false;
  let holdReached = false;
  let holdAbort: AbortController | null = null;
  let holdWait: (() => void) | null = null;
  let holdResolve: ((result: "held" | "cut") => void) | null = null;
  let holdPromise: Promise<"held" | "cut"> | null = null;
  // The controller of the sentence's wait for the voice gate, aborted when that sentence is skipped.
  let gateAbort: AbortController | null = null;
  let playingIndex: number | null = null;
  let interjecting = 0;
  // Interjected lines play one after another, each outside the sentence queue.
  let interjectChain: Promise<unknown> = Promise.resolve();
  const interjectCancels = new Set<() => void>();
  // Submitted-count boundaries queued by end() calls not yet fully played. A new turn's
  // pushSentence can submit more sentences before an earlier turn's boundary is reached,
  // so boundaries are tracked independently — each fires onPlaybackEnd once, in order, as reached.
  const pendingCompletions: number[] = [];

  // Fires every boundary the playhead has reached; the gate goes back only on the asking call.
  function fireBoundaries(releaseGate: boolean): void {
    while (pendingCompletions.length > 0 && nextToPlay >= pendingCompletions[0]) {
      const boundary = pendingCompletions.shift()!;
      // A held voice keeps the lock: a boundary reached during a break-off never gives the gate back.
      if (releaseGate && held && !holdFlag) {
        gate?.release();
        held = false;
      }
      // A finished utterance is reported complete, so it is no longer what a later interrupt cut.
      let played = false;
      let anyFailed = false;
      for (const [index, entry] of entries) {
        if (index < boundary) {
          if (entry.started) played = true;
          if (entry.failed) anyFailed = true;
          entries.delete(index);
        }
      }
      log.info("playback", { state: "complete", segments: nextToPlay });
      options.onPlaybackEnd?.({ played, failed: anyFailed, boundary });
    }
  }

  // Idle pump: a boundary reached now has nothing left to play before it, so the gate goes back.
  function maybeFireComplete(): void {
    if (disposed || pumping) return;
    fireBoundaries(true);
  }

  // Once at the boundary, the hold takes the voice gate if the pipeline does not hold it yet.
  async function reachHold(): Promise<void> {
    if (holdReached || disposed) return;
    holdReached = true;
    if (gate && !held) {
      const controller = new AbortController();
      holdAbort = controller;
      await gate.acquire(controller.signal);
      if (holdAbort === controller) holdAbort = null;
      // A wait release() or dispose() cancelled never took the gate: only a grant this call took goes back.
      if (controller.signal.aborted) return;
      if (disposed) {
        gate.release();
        return;
      }
      held = true;
    }
    const resolve = holdResolve;
    holdResolve = null;
    resolve?.("held");
  }

  // Waits at the hold: her speech stops at this sentence boundary until release().
  async function park(): Promise<void> {
    await reachHold();
    if (disposed || !holdFlag) return;
    await new Promise<void>((resolve) => {
      holdWait = resolve;
    });
  }

  async function pump(): Promise<void> {
    if (pumping) return;
    pumping = true;
    try {
      while (!disposed) {
        if (holdFlag) {
          await park();
          if (disposed) break;
          continue;
        }
        if (failed.has(nextToPlay)) {
          // A finished utterance's boundary is reached: fire it before this sentence's cue.
          fireBoundaries(false);
          if (disposed) break;
          const idx = nextToPlay;
          failed.delete(idx);
          options.onCuePlay?.(
            cues.get(idx) ?? null,
            false,
            entries.get(idx)?.tracked === true,
            idx,
          );
          cues.delete(idx);
          if (!disposed) options.onSentencePlayback?.({ sentence: idx, type: "skip" });
          nextToPlay++;
          continue;
        }
        const wav = results.get(nextToPlay);
        if (wav === undefined) break;
        // Same boundary rule on the playback path; the gate stays held across the two utterances.
        fireBoundaries(false);
        if (disposed) break;
        if (gate && !held) {
          const controller = new AbortController();
          gateAbort = controller;
          await gate.acquire(AbortSignal.any([abort.signal, controller.signal]));
          if (gateAbort === controller) gateAbort = null;
          if (disposed) break;
          if (controller.signal.aborted) gate.release();
          else held = true;
        }
        // A hold that landed while the gate was opening waits before this sentence starts.
        if (holdFlag) {
          await park();
          if (disposed) break;
        }
        if (failed.has(nextToPlay)) continue;
        const idx = nextToPlay;
        results.delete(idx);
        nextToPlay++;
        const entry = entries.get(idx);
        if (entry) entry.played = true;
        options.onCuePlay?.(cues.get(idx) ?? null, true, entry?.tracked === true, idx);
        cues.delete(idx);
        playingIndex = idx;
        try {
          log.debug("playback", { index: idx, state: "start" });
          let peak = 0;
          const onAmp = (v: number) => {
            if (v > peak) peak = v;
            options.onAmplitude?.(v);
          };
          await sink.play(wav, onAmp, (durationMs) => {
            // A disposed pipeline's clip no longer belongs to the line on screen.
            if (disposed) return;
            if (entry) entry.started = true;
            options.onSentencePlayback?.({ sentence: idx, type: "start", durationMs });
          });
          log.debug("playback", { index: idx, state: "end", peak_mouth: peak });
        } catch (err) {
          if (disposed) break;
          if (entry) entry.failed = true;
          log.error("playback", { index: idx, error: String(err) });
        } finally {
          playingIndex = null;
        }
        // A clip the sink never started made no sound to end; a cut clip reports nothing.
        if (!disposed) {
          options.onSentencePlayback?.({
            sentence: idx,
            type: entry?.started === true ? "end" : "skip",
          });
        }
      }
    } finally {
      pumping = false;
      if (!disposed) options.onIdle?.();
    }
    maybeFireComplete();
  }

  // Dispatch queued items to synth, but only up to the cap.
  function drainSynth(): void {
    while (inFlight < resolveMaxInflight() && pending.length > 0) {
      const { index, input, written, opts } = pending.shift()!;
      const controller = new AbortController();
      synths.set(index, controller);
      inFlight++;
      (written ? skipSynth : synth)(
        input,
        AbortSignal.any([abort.signal, controller.signal]),
        opts,
      ).then(
        (wav) => {
          if (!synths.delete(index)) return;
          inFlight--;
          if (disposed) return;
          log.debug("synth", { index, ok: true, bytes: wav.byteLength });
          results.set(index, wav);
          drainSynth();
          void pump();
        },
        (err) => {
          if (!synths.delete(index)) return;
          inFlight--;
          if (disposed || abort.signal.aborted) return;
          if (err === TTS_SKIP) {
            log.debug("synth", { index, skip: true });
          } else {
            log.error("synth", { index, error: String(err) });
            const entry = entries.get(index);
            if (entry) entry.failed = true;
            // Before pump, so a listener that suppresses rescheduling wins over this index's onPlaybackEnd.
            options.onSynthFailure?.(entry?.tracked === true, err);
          }
          failed.add(index);
          drainSynth();
          void pump();
        },
      );
    }
  }

  // One sentence into the queue; -1 for text with nothing to say.
  function submit(
    sentence: string,
    tracked: boolean,
    written: boolean,
    tier?: FillerTier,
    voice?: Record<string, unknown>,
  ): number {
    const trimmed = sentence.trim();
    if (!trimmed) return -1;
    // An aside never takes the backend's pending cue; it waits for the next tracked sentence.
    const cue = tracked ? pendingCue : null;
    if (tracked) pendingCue = null;
    // The voice directs the speech, not words to speak — it rides beside the input.
    const opts: TtsSynthOptions | undefined =
      cue?.voice !== undefined
        ? { voice: cue.voice, voice_spec_id: cue.voice_spec_id }
        : !tracked && voice !== undefined
          ? { voice }
          : !tracked && tier !== undefined
            ? { tier }
            : undefined;
    const index = submitted++;
    cues.set(index, cue);
    entries.set(index, { text: trimmed, tracked, played: false, started: false, failed: false });
    log.debug("synth", { index, chars: trimmed.length });
    pending.push({ index, input: trimmed, written, opts });
    drainSynth();
    return index;
  }

  // One interjected line: synthesized and played beside the sentence queue, never part of it.
  async function playInterject(
    text: string,
    written: boolean,
    tier?: FillerTier,
    onStart?: () => void,
  ): Promise<"spoken" | "cut"> {
    if (disposed) return "cut";
    let wav: ArrayBuffer;
    try {
      wav = await (written ? skipSynth : synth)(
        text,
        abort.signal,
        tier === undefined ? undefined : { tier },
      );
    } catch (err) {
      if (disposed) return "cut";
      if (err === TTS_SKIP) log.debug("synth", { interject: true, skip: true });
      else log.error("synth", { interject: true, error: String(err) });
      options.onInterjectEnd?.({ played: false, failed: err !== TTS_SKIP });
      return "spoken";
    }
    if (disposed) return "cut";
    let played = false;
    try {
      await sink.play(
        wav,
        (v) => options.onAmplitude?.(v),
        () => {
          played = true;
          onStart?.();
        },
      );
    } catch (err) {
      if (disposed) return "cut";
      log.error("playback", { interject: true, error: String(err) });
      options.onInterjectEnd?.({ played: false, failed: true });
      return "spoken";
    }
    if (disposed) return "cut";
    options.onInterjectEnd?.({ played, failed: false });
    return "spoken";
  }

  return {
    hasOutstandingWork() {
      return !disposed && (submitted > nextToPlay || playingIndex !== null || interjecting > 0);
    },

    hasQueuedSpeech() {
      return !disposed && submitted > nextToPlay;
    },

    hold() {
      if (disposed) return Promise.resolve("cut" as const);
      if (holdPromise) return holdPromise;
      holdFlag = true;
      holdReached = false;
      holdPromise = new Promise<"held" | "cut">((resolve) => {
        holdResolve = resolve;
      });
      // With the pump idle the hold is reached now; otherwise it parks at the next sentence boundary.
      if (!pumping) void reachHold();
      return holdPromise;
    },

    interject(text, written = false, tier, onStart) {
      if (disposed || !holdReached) return Promise.resolve("cut" as const);
      interjecting++;
      let cancel!: () => void;
      const cancelled = new Promise<"cut">((resolve) => {
        cancel = () => resolve("cut");
      });
      interjectCancels.add(cancel);
      const line = interjectChain
        .catch(() => {})
        .then(() => playInterject(text, written, tier, onStart));
      const settled = Promise.race([line, cancelled]).finally(() => {
        interjecting--;
        interjectCancels.delete(cancel);
      });
      interjectChain = settled;
      return settled;
    },

    release() {
      if (disposed) return;
      holdFlag = false;
      holdReached = false;
      holdAbort?.abort();
      holdAbort = null;
      const cancelled = holdResolve;
      holdResolve = null;
      holdPromise = null;
      cancelled?.("cut");
      const resume = holdWait;
      holdWait = null;
      resume?.();
      // Nothing left to play and no boundary to fire: the idle path below has nothing, so the gate goes back here.
      if (
        held &&
        playingIndex === null &&
        interjecting === 0 &&
        submitted <= nextToPlay &&
        pendingCompletions.length === 0
      ) {
        gate?.release();
        held = false;
      }
      void pump();
    },

    cancelSentences(indices) {
      if (disposed) return;
      const targets = new Set(
        indices.filter(
          (index) => index === playingIndex || (index >= nextToPlay && index < submitted),
        ),
      );
      if (targets.size === 0) return;
      if (targets.has(nextToPlay)) gateAbort?.abort();
      for (let i = pending.length - 1; i >= 0; i--) {
        if (targets.has(pending[i].index)) pending.splice(i, 1);
      }
      for (const index of targets) {
        if (index === playingIndex) {
          sink.stop();
          continue;
        }
        const controller = synths.get(index);
        if (controller) {
          controller.abort();
          synths.delete(index);
          inFlight--;
        } else {
          results.delete(index);
        }
        failed.add(index);
      }
      drainSynth();
      void pump();
    },

    pushSentence(text, tracked, written = false, tier, voice) {
      if (disposed) return -1;
      return submit(text, tracked, written, tier, voice);
    },

    spokenSplit() {
      if (disposed) return { spoken: "", unspoken: "" };
      const spoken: string[] = [];
      const unspoken: string[] = [];
      // What is still owed starts after the last sentence playback began: a sentence the listener
      // heard past — one whose synth failed — was no longer owed, whether or not it made a sound.
      let lastPlayed = -1;
      for (const [index, entry] of entries) if (entry.played) lastPlayed = index;
      for (const [index, entry] of entries) {
        if (!entry.tracked) continue;
        if (entry.played) spoken.push(entry.text);
        else if (index > lastPlayed) unspoken.push(entry.text);
      }
      return { spoken: spoken.join(" "), unspoken: unspoken.join(" ") };
    },

    setCue(cue) {
      const next = cue && (cue.emotion_id || cue.motion_id || cue.voice) ? cue : null;
      if (next === null) pendingCue = null;
      else pendingCue = pendingCue === null ? next : mergeCues(pendingCue, next);
    },

    takeCue() {
      const cue = pendingCue;
      pendingCue = null;
      return cue;
    },

    end() {
      if (disposed) return;
      pendingCompletions.push(submitted);
      // If there are no chunks to play at all (empty input / all failed), fire completion immediately here.
      maybeFireComplete();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      holdFlag = false;
      holdReached = false;
      holdAbort?.abort();
      holdAbort = null;
      const cancelled = holdResolve;
      holdResolve = null;
      holdPromise = null;
      cancelled?.("cut");
      const resume = holdWait;
      holdWait = null;
      resume?.();
      for (const cancel of interjectCancels) cancel();
      interjectCancels.clear();
      gateAbort = null;
      abort.abort();
      if (held) gate?.release();
      sink.stop();
      results.clear();
      failed.clear();
      cues.clear();
      entries.clear();
      pending.length = 0;
      pendingCompletions.length = 0;
    },
  };
}
