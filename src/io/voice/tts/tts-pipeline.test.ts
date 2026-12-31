/**
 * tts-pipeline.test.ts — orchestration: synth (concurrent) → ordered playback of submitted sentences.
 *
 * Core guarantees:
 *  - synths run concurrently, but playback stays strictly in submission-index order even when responses arrive out of order.
 *  - a cue's voice is snapshotted at sentence-emit time and handed to synth beside the sentence (verbatim, never invented).
 *  - a synth error skips that index without deadlocking the queue.
 *
 * Verified with a fake synth (controllable promise) + fake AudioSink (records playback order) — no real audio/network.
 */

import { describe, expect, it, vi } from "vitest";
import type { ExpressArgs, SentencePlayback } from "../../../contract";
import type { Logger } from "../../../logger";
import type { TtsSynthCallOptions } from "../tts-providers/tts-provider-adapter";
import type { AudioSink } from "./audio-player";
import { createTtsPipeline, TTS_SKIP } from "./tts-pipeline";
import { createTtsProvider } from "./tts-synth";
import type { VoiceGate } from "./voice-gate";

/** A 1-byte ArrayBuffer identifiable by its index. */
function bufFor(n: number): ArrayBuffer {
  const b = new Uint8Array([n]);
  return b.buffer;
}
const bufId = (buf: ArrayBuffer): number => new Uint8Array(buf)[0];

/** A fake synth whose resolve/reject can be controlled at call time. */
function deferredSynth() {
  const resolvers: Array<{
    resolve: (b: ArrayBuffer) => void;
    reject: (e: unknown) => void;
    input: string;
  }> = [];
  const inputs: string[] = [];
  const signals: Array<AbortSignal | undefined> = [];
  const synthOpts: Array<TtsSynthCallOptions | undefined> = [];
  let inFlight = 0;
  let maxConcurrent = 0;
  const synth = (
    input: string,
    signal?: AbortSignal,
    opts?: TtsSynthCallOptions,
  ): Promise<ArrayBuffer> => {
    inputs.push(input);
    signals.push(signal);
    synthOpts.push(opts);
    inFlight++;
    if (inFlight > maxConcurrent) maxConcurrent = inFlight;
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const done = () => {
        inFlight--;
      };
      resolvers.push({
        resolve: (b) => {
          done();
          resolve(b);
        },
        reject: (e) => {
          done();
          reject(e);
        },
        input,
      });
    });
  };
  return { synth, resolvers, inputs, signals, synthOpts, peakConcurrency: () => maxConcurrent };
}

/** A fake sink that records playback order. play stays pending until finished externally. */
function recordingSink(durationMs = 1000) {
  const playedOrder: number[] = [];
  let finishCurrent: (() => void) | null = null;
  const sink: AudioSink = {
    play(wav: ArrayBuffer, _onAmplitude, onStart) {
      playedOrder.push(bufId(wav));
      onStart?.(durationMs);
      return new Promise<void>((resolve) => {
        finishCurrent = resolve;
      });
    },
    stop: vi.fn(),
  };
  const finish = () => {
    const f = finishCurrent;
    finishCurrent = null;
    f?.();
  };
  return { sink, playedOrder, finish, stopMock: sink.stop as ReturnType<typeof vi.fn> };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("createTtsPipeline — ordered playback", () => {
  it("plays in submission index order even when synths resolve out of order (maxInflight: 3)", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, playedOrder, finish } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink, maxInflight: 3 });

    pipe.pushSentence("First.", true);
    pipe.pushSentence("Second.", true);
    pipe.pushSentence("Third.", true);
    pipe.end();
    await tick();
    expect(resolvers).toHaveLength(3);

    // Resolve in reverse order: 2, then 1, then 0.
    resolvers[2].resolve(bufFor(2));
    resolvers[1].resolve(bufFor(1));
    await tick();
    // index 0 hasn't arrived yet, so nothing should play.
    expect(playedOrder).toEqual([]);

    resolvers[0].resolve(bufFor(0));
    await tick();
    expect(playedOrder).toEqual([0]); // 0 is playing, waiting for it to finish
    finish();
    await tick();
    finish();
    await tick();
    finish();
    await tick();
    expect(playedOrder).toEqual([0, 1, 2]);
  });
});

describe("createTtsPipeline — synth concurrency cap", () => {
  it("default cap is 1: the 2nd synth does not start until the 1st resolves", async () => {
    const { synth, resolvers, peakConcurrency } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink });

    pipe.pushSentence("First.", true);
    pipe.pushSentence("Second.", true);
    pipe.pushSentence("Third.", true);
    pipe.end();
    await tick();
    // Only synth #1 is dispatched; #2/#3 wait in the queue.
    expect(resolvers).toHaveLength(1);
    expect(peakConcurrency()).toBe(1);

    // Resolving #1 frees the slot → #2 dispatches.
    resolvers[0].resolve(bufFor(0));
    await tick();
    expect(resolvers).toHaveLength(2);
    expect(peakConcurrency()).toBe(1);

    resolvers[1].resolve(bufFor(1));
    await tick();
    expect(resolvers).toHaveLength(3);
    expect(peakConcurrency()).toBe(1);
    resolvers[2].resolve(bufFor(2));
  });

  it("cap > 1 overlaps: maxInflight 3 fires all 3 synths before any resolves", async () => {
    const { synth, resolvers, peakConcurrency } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink, maxInflight: 3 });

    pipe.pushSentence("First.", true);
    pipe.pushSentence("Second.", true);
    pipe.pushSentence("Third.", true);
    pipe.end();
    await tick();
    expect(resolvers).toHaveLength(3);
    expect(peakConcurrency()).toBe(3);
    resolvers[0].resolve(bufFor(0));
    resolvers[1].resolve(bufFor(1));
    resolvers[2].resolve(bufFor(2));
  });

  it("cap 1: playback order equals submission order", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, playedOrder, finish } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink });

    pipe.pushSentence("First.", true);
    pipe.pushSentence("Second.", true);
    pipe.pushSentence("Third.", true);
    pipe.end();
    await tick();
    expect(resolvers).toHaveLength(1);

    // Drain serially: each resolve frees the next synth, each finish plays the next chunk.
    resolvers[0].resolve(bufFor(0));
    await tick();
    expect(playedOrder).toEqual([0]);
    finish();
    await tick();
    resolvers[1].resolve(bufFor(1));
    await tick();
    expect(playedOrder).toEqual([0, 1]);
    finish();
    await tick();
    resolvers[2].resolve(bufFor(2));
    await tick();
    expect(playedOrder).toEqual([0, 1, 2]);
    finish();
    await tick();
  });

  it("non-positive / fractional maxInflight is floored to a serial minimum of 1", async () => {
    const { synth, resolvers, peakConcurrency } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink, maxInflight: 0 });

    pipe.pushSentence("First.", true);
    pipe.pushSentence("Second.", true);
    await tick();
    expect(resolvers).toHaveLength(1);
    expect(peakConcurrency()).toBe(1);
    resolvers[0].resolve(bufFor(0));
  });

  // Regression: a NaN cap (?? does not catch NaN) made `inFlight < NaN` always false →
  // no synth ever dispatched → pending sat forever → onPlaybackEnd never fired (silent hang).
  // This test never awaits the hang: dispatch must happen within a tick, else the length
  // assertion fails fast against the buggy impl.
  it("function-form maxInflight returning NaN falls back to serial cap 1 and does not hang", async () => {
    const { synth, resolvers, peakConcurrency } = deferredSynth();
    const { sink, finish } = recordingSink();
    const onPlaybackEnd = vi.fn();
    const pipe = createTtsPipeline({
      synth,
      sink,
      onPlaybackEnd,
      maxInflight: () => NaN,
    });

    pipe.pushSentence("First.", true);
    pipe.pushSentence("Second.", true);
    pipe.end();
    await tick();
    // Buggy impl dispatches nothing here → this fails fast (no hang).
    expect(resolvers).toHaveLength(1);
    expect(peakConcurrency()).toBe(1);

    resolvers[0].resolve(bufFor(0));
    await tick();
    finish();
    await tick();
    expect(resolvers).toHaveLength(2);
    resolvers[1].resolve(bufFor(1));
    await tick();
    finish();
    await tick();
    expect(peakConcurrency()).toBe(1);
    expect(onPlaybackEnd).toHaveBeenCalledTimes(1);
  });

  it("number-form NaN maxInflight also falls back to serial cap 1", async () => {
    const { synth, resolvers, peakConcurrency } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink, maxInflight: NaN });

    pipe.pushSentence("First.", true);
    pipe.pushSentence("Second.", true);
    await tick();
    expect(resolvers).toHaveLength(1);
    expect(peakConcurrency()).toBe(1);
    resolvers[0].resolve(bufFor(0));
  });

  // Math.floor(Infinity) is Infinity, which is not finite → guard clamps it to 1 (serial),
  // not an unbounded cap. Asserts the guard treats non-finite the same regardless of sign.
  it("function-form maxInflight returning Infinity clamps to serial cap 1", async () => {
    const { synth, resolvers, peakConcurrency } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink, maxInflight: () => Infinity });

    pipe.pushSentence("First.", true);
    pipe.pushSentence("Second.", true);
    await tick();
    expect(resolvers).toHaveLength(1);
    expect(peakConcurrency()).toBe(1);
    resolvers[0].resolve(bufFor(0));
  });

  it("function-form maxInflight (() => 3) overlaps like the number 3", async () => {
    const { synth, resolvers, peakConcurrency } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink, maxInflight: () => 3 });

    pipe.pushSentence("First.", true);
    pipe.pushSentence("Second.", true);
    pipe.pushSentence("Third.", true);
    pipe.end();
    await tick();
    expect(resolvers).toHaveLength(3);
    expect(peakConcurrency()).toBe(3);
    resolvers[0].resolve(bufFor(0));
    resolvers[1].resolve(bufFor(1));
    resolvers[2].resolve(bufFor(2));
  });

  it("function-form maxInflight is resolved per drain — a later drain honors the new value", async () => {
    const { synth, resolvers, peakConcurrency } = deferredSynth();
    const { sink, finish } = recordingSink();
    let cap = 1;
    const pipe = createTtsPipeline({ synth, sink, maxInflight: () => cap });

    // First batch with cap 1: only one synth dispatches.
    pipe.pushSentence("One.", true);
    pipe.pushSentence("Two.", true);
    pipe.end();
    await tick();
    expect(resolvers).toHaveLength(1);
    expect(peakConcurrency()).toBe(1);

    // Drain the first batch so a fresh drain runs against the new cap.
    resolvers[0].resolve(bufFor(0));
    await tick();
    expect(resolvers).toHaveLength(2); // freed slot dispatched the queued #2
    resolvers[1].resolve(bufFor(1));
    await tick();
    finish();
    await tick();
    finish();
    await tick();

    // Raise the cap, then submit a second batch — the new value is honored.
    cap = 3;
    pipe.pushSentence("Three.", true);
    pipe.pushSentence("Four.", true);
    pipe.pushSentence("Five.", true);
    pipe.end();
    await tick();
    expect(resolvers).toHaveLength(5); // 2 from batch one + 3 from batch two
    expect(peakConcurrency()).toBe(3);
    resolvers[2].resolve(bufFor(2));
    resolvers[3].resolve(bufFor(3));
    resolvers[4].resolve(bufFor(4));
  });
});

describe("createTtsPipeline — voice direction", () => {
  it("passes the cue's voice and its id to the next sentence's synth, leaving the sentence plain", async () => {
    const { synth, inputs, synthOpts, resolvers } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink });

    pipe.setCue({ voice: { caption: "落ち着いた低めの声で。" }, voice_spec_id: "3fa9c1" });
    pipe.pushSentence("Can you hear me?", true);
    await tick();
    expect(inputs).toEqual(["Can you hear me?"]);
    expect(synthOpts[0]).toEqual({
      voice: { caption: "落ち着いた低めの声で。" },
      voice_spec_id: "3fa9c1",
    });
    resolvers[0].resolve(bufFor(0));
  });

  it("is one-shot: the sentence after the cue gets no voice", async () => {
    const { synth, synthOpts } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink, maxInflight: 3 });

    pipe.setCue({ voice: { caption: "落ち着いた低めの声で。" } });
    pipe.pushSentence("One.", true);
    pipe.pushSentence("Two.", true);
    await tick();

    expect(synthOpts[0]?.voice).toEqual({ caption: "落ち着いた低めの声で。" });
    expect(synthOpts[1]).toBeUndefined();
  });

  it("gives each sentence its own voice when a second cue replaces the pending one", async () => {
    const { synth, synthOpts } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink, maxInflight: 3 });

    pipe.setCue({ voice: { caption: "明るく弾んだ声で。" } });
    pipe.pushSentence("One.", true);
    pipe.setCue({ voice: { tags: ["👂"] } });
    pipe.pushSentence("Two.", true);
    await tick();

    expect(synthOpts[0]?.voice).toEqual({ caption: "明るく弾んだ声で。" });
    expect(synthOpts[1]?.voice).toEqual({ tags: ["👂"] });
  });

  it("merges an untaken pending cue into the next cue, dropping the earlier voice", async () => {
    const { synth, resolvers, synthOpts } = deferredSynth();
    const { sink, finish } = recordingSink();
    const cuePlays: Array<ExpressArgs | null> = [];
    const pipe = createTtsPipeline({ synth, sink, onCuePlay: (cue) => cuePlays.push(cue) });

    pipe.setCue({ emotion_id: "happy", voice: { caption: "明るく弾んだ声で。" } });
    pipe.setCue({ motion_id: "wave" });
    pipe.pushSentence("Hello.", true);
    await tick();

    expect(synthOpts[0]).toBeUndefined();
    resolvers[0].resolve(bufFor(0));
    await tick();
    expect(cuePlays).toEqual([{ emotion_id: "happy", motion_id: "wave" }]);
    finish();
    await tick();
  });

  // setCue drops a cue with nothing renderable in it; a voice alone is renderable.
  it("keeps a voice-only cue instead of discarding it as empty", async () => {
    const { synth, resolvers, synthOpts } = deferredSynth();
    const { sink, finish } = recordingSink();
    const cuePlays: Array<import("../../../contract").ExpressArgs | null> = [];
    const pipe = createTtsPipeline({ synth, sink, onCuePlay: (cue) => cuePlays.push(cue) });

    pipe.setCue({ voice: { caption: "落ち着いた低めの声で。" } });
    pipe.pushSentence("Hello.", true);
    await tick();
    expect(synthOpts[0]?.voice).toEqual({ caption: "落ち着いた低めの声で。" });

    resolvers[0].resolve(bufFor(0));
    await tick();
    expect(cuePlays[0]).toMatchObject({ voice: { caption: "落ち着いた低めの声で。" } });
    finish();
    await tick();
  });
});

describe("createTtsPipeline — pushSentence", () => {
  it("submits one sentence per call and returns the index it gave it", async () => {
    const { synth, inputs } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink, maxInflight: 3 });

    expect(pipe.pushSentence("First.", true)).toBe(0);
    expect(pipe.pushSentence("Second.", true)).toBe(1);
    await tick();

    expect(inputs).toEqual(["First.", "Second."]);
  });
});

describe("createTtsPipeline — sentence playback", () => {
  it("reports a sentence's start with its clip's duration, then its end, in order", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink(1200);
    const events: SentencePlayback[] = [];
    const pipe = createTtsPipeline({
      synth,
      sink,
      maxInflight: 2,
      onSentencePlayback: (event) => events.push(event),
    });

    pipe.pushSentence("One.", true);
    pipe.pushSentence("Two.", true);
    await tick();
    resolvers[0].resolve(bufFor(0));
    resolvers[1].resolve(bufFor(1));
    await tick();
    finish();
    await tick();
    finish();
    await tick();

    expect(events).toEqual([
      { sentence: 0, type: "start", durationMs: 1200 },
      { sentence: 0, type: "end" },
      { sentence: 1, type: "start", durationMs: 1200 },
      { sentence: 1, type: "end" },
    ]);
  });

  it("reports skip, and no start, for a sentence whose synthesis failed", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink } = recordingSink();
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const events: SentencePlayback[] = [];
    const pipe = createTtsPipeline({
      synth,
      sink,
      onSentencePlayback: (event) => events.push(event),
    });

    pipe.pushSentence("Will fail.", true);
    await tick();
    resolvers[0].reject(new Error("synth down"));
    await tick();

    expect(events).toEqual([{ sentence: 0, type: "skip" }]);
    errSpy.mockRestore();
  });

  it("reports skip when the sink returns without starting the clip", async () => {
    const { synth, resolvers } = deferredSynth();
    const sink: AudioSink = { async play() {}, stop: vi.fn() };
    const events: SentencePlayback[] = [];
    const pipe = createTtsPipeline({
      synth,
      sink,
      onSentencePlayback: (event) => events.push(event),
    });

    pipe.pushSentence("Silent.", true);
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();

    expect(events).toEqual([{ sentence: 0, type: "skip" }]);
  });

  it("reports end for a clip that started and then threw", async () => {
    const { synth, resolvers } = deferredSynth();
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const sink: AudioSink = {
      async play(_wav, _onAmplitude, onStart) {
        onStart?.(800);
        throw new Error("decode failed");
      },
      stop: vi.fn(),
    };
    const events: SentencePlayback[] = [];
    const pipe = createTtsPipeline({
      synth,
      sink,
      onSentencePlayback: (event) => events.push(event),
    });

    pipe.pushSentence("Broken.", true);
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();

    expect(events).toEqual([
      { sentence: 0, type: "start", durationMs: 800 },
      { sentence: 0, type: "end" },
    ]);
    errSpy.mockRestore();
  });
});

describe("createTtsPipeline — error resilience", () => {
  it("a synth rejection on one index does not block later indices (maxInflight: 3)", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, playedOrder, finish } = recordingSink();
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const pipe = createTtsPipeline({ synth, sink, maxInflight: 3 });

    pipe.pushSentence("A.", true);
    pipe.pushSentence("B.", true);
    pipe.pushSentence("C.", true);
    pipe.end();
    await tick();

    resolvers[0].reject(new Error("synth boom"));
    resolvers[1].resolve(bufFor(1));
    resolvers[2].resolve(bufFor(2));
    await tick();
    // index 0 failed → skip, play from 1.
    expect(playedOrder).toEqual([1]);
    finish();
    await tick();
    expect(playedOrder).toEqual([1, 2]);
    finish();
    await tick();
    errSpy.mockRestore();
  });
});

describe("createTtsPipeline — empty input", () => {
  it("does not call synth for whitespace-only / empty input", async () => {
    const { synth, inputs } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink });
    expect(pipe.pushSentence("   \n  ", true)).toBe(-1);
    pipe.end();
    await tick();
    expect(inputs).toEqual([]);
  });
});

describe("createTtsPipeline — onPlaybackEnd signal", () => {
  it("fires exactly once after end() and the last queued chunk finishes (maxInflight: 3)", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink();
    const onPlaybackEnd = vi.fn();
    const pipe = createTtsPipeline({ synth, sink, onPlaybackEnd, maxInflight: 3 });

    pipe.pushSentence("First.", true);
    pipe.pushSentence("Second.", true);
    pipe.end();
    await tick();
    // synths resolved, chunks queued → still playing, not done yet.
    resolvers[0].resolve(bufFor(0));
    resolvers[1].resolve(bufFor(1));
    await tick();
    expect(onPlaybackEnd).not.toHaveBeenCalled();

    finish(); // chunk 0 done
    await tick();
    expect(onPlaybackEnd).not.toHaveBeenCalled(); // chunk 1 still playing

    finish(); // chunk 1 (last) done
    await tick();
    expect(onPlaybackEnd).toHaveBeenCalledTimes(1);
  });

  it("does not fire before end() even if the queue has momentarily drained", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink();
    const onPlaybackEnd = vi.fn();
    const pipe = createTtsPipeline({ synth, sink, onPlaybackEnd });

    pipe.pushSentence("Only one.", true);
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();
    finish(); // chunk 0 done, but end() not yet called — more may come.
    await tick();
    expect(onPlaybackEnd).not.toHaveBeenCalled();

    pipe.end();
    await tick();
    // end() with a fully-drained queue → completion fires now.
    expect(onPlaybackEnd).toHaveBeenCalledTimes(1);
  });

  it("fires for empty / whitespace-only input where no audio ever plays", async () => {
    const { synth } = deferredSynth();
    const { sink } = recordingSink();
    const onPlaybackEnd = vi.fn();
    const pipe = createTtsPipeline({ synth, sink, onPlaybackEnd });

    pipe.pushSentence("   \n", true);
    pipe.end();
    await tick();
    expect(onPlaybackEnd).toHaveBeenCalledTimes(1);
  });

  it("fires when every synth fails so no chunk plays (maxInflight: 3)", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, playedOrder } = recordingSink();
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onPlaybackEnd = vi.fn();
    const pipe = createTtsPipeline({ synth, sink, onPlaybackEnd, maxInflight: 3 });

    pipe.pushSentence("A.", true);
    pipe.pushSentence("B.", true);
    pipe.end();
    await tick();
    resolvers[0].reject(new Error("boom 0"));
    resolvers[1].reject(new Error("boom 1"));
    await tick();
    expect(playedOrder).toEqual([]);
    expect(onPlaybackEnd).toHaveBeenCalledTimes(1);
    errSpy.mockRestore();
  });

  it("fires after a mix of failed and played chunks drains (maxInflight: 3)", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, playedOrder, finish } = recordingSink();
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onPlaybackEnd = vi.fn();
    const pipe = createTtsPipeline({ synth, sink, onPlaybackEnd, maxInflight: 3 });

    pipe.pushSentence("A.", true);
    pipe.pushSentence("B.", true);
    pipe.pushSentence("C.", true);
    pipe.end();
    await tick();
    resolvers[0].reject(new Error("boom 0"));
    resolvers[1].resolve(bufFor(1));
    resolvers[2].resolve(bufFor(2));
    await tick();
    expect(playedOrder).toEqual([1]);
    expect(onPlaybackEnd).not.toHaveBeenCalled();
    finish(); // chunk 1 done → chunk 2 plays
    await tick();
    expect(playedOrder).toEqual([1, 2]);
    expect(onPlaybackEnd).not.toHaveBeenCalled();
    finish(); // chunk 2 (last) done
    await tick();
    expect(onPlaybackEnd).toHaveBeenCalledTimes(1);
    errSpy.mockRestore();
  });

  it("completes a queued utterance when its own audio ends, before the next one's first cue", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink();
    const events: string[] = [];
    const pipe = createTtsPipeline({
      synth,
      sink,
      maxInflight: 2,
      onCuePlay: (cue) => events.push(`cue ${cue?.emotion_id}`),
      onPlaybackEnd: (outcome) => events.push(`end ${outcome?.boundary}`),
    });

    pipe.setCue({ emotion_id: "happy" });
    pipe.pushSentence("First.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();
    expect(events).toEqual(["cue happy"]);

    // The second utterance is synthesized while the first one still plays.
    pipe.setCue({ emotion_id: "angry" });
    pipe.pushSentence("Second.", true);
    pipe.end();
    await tick();
    resolvers[1].resolve(bufFor(1));
    await tick();
    expect(events).toEqual(["cue happy"]);

    finish(); // the first utterance's audio ends
    await tick();
    expect(events).toEqual(["cue happy", "end 1", "cue angry"]);

    finish(); // the second utterance's audio ends
    await tick();
    expect(events).toEqual(["cue happy", "end 1", "cue angry", "end 2"]);
  });

  it("fires turn N's onPlaybackEnd exactly once when turn N+1's first delta arrives while N's last chunk is still playing", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, playedOrder, finish } = recordingSink();
    const onPlaybackEnd = vi.fn();
    const pipe = createTtsPipeline({ synth, sink, onPlaybackEnd });

    // Turn N: one sentence, end() called while its only chunk is still playing.
    pipe.pushSentence("First.", true);
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();
    expect(playedOrder).toEqual([0]); // chunk 0 is playing now
    pipe.end();
    await tick();
    expect(onPlaybackEnd).not.toHaveBeenCalled();

    // Turn N+1's first delta arrives before turn N's chunk finishes playing.
    pipe.pushSentence("Second.", true);
    await tick();

    // Turn N's chunk finishes — its onPlaybackEnd must fire now, not be dropped.
    finish();
    await tick();
    expect(onPlaybackEnd).toHaveBeenCalledTimes(1);

    // Turn N+1 proceeds and completes its own cycle independently.
    expect(resolvers).toHaveLength(2);
    resolvers[1].resolve(bufFor(1));
    await tick();
    expect(playedOrder).toEqual([0, 1]);
    pipe.end();
    finish();
    await tick();
    expect(onPlaybackEnd).toHaveBeenCalledTimes(2);
  });

  it.each<
    [
      string,
      {
        sentences: string[];
        results: Array<"ok" | "skip" | "synth-error">;
        sinkMode: "play" | "noop" | "throw";
      },
      { played: boolean; failed: boolean; boundary: number },
    ]
  >([
    [
      "clip played on sink",
      { sentences: ["Hello."], results: ["ok"], sinkMode: "play" },
      { played: true, failed: false, boundary: 1 },
    ],
    [
      "all sentences skipped silently",
      { sentences: ["Hello."], results: ["skip"], sinkMode: "play" },
      { played: false, failed: false, boundary: 1 },
    ],
    [
      "all sentences failed synth",
      { sentences: ["Hello."], results: ["synth-error"], sinkMode: "play" },
      { played: false, failed: true, boundary: 1 },
    ],
    [
      "one sentence failed synth and another played",
      { sentences: ["First.", "Second."], results: ["synth-error", "ok"], sinkMode: "play" },
      { played: true, failed: true, boundary: 2 },
    ],
    [
      "sink threw during playback",
      { sentences: ["Hello."], results: ["ok"], sinkMode: "throw" },
      { played: false, failed: true, boundary: 1 },
    ],
    [
      "no-op sink never started audio",
      { sentences: ["Hello."], results: ["ok"], sinkMode: "noop" },
      { played: false, failed: false, boundary: 1 },
    ],
  ])("reports playback outcome on onPlaybackEnd when %s", async (_label, scenario, expected) => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { synth, resolvers } = deferredSynth();
    const sink: AudioSink = {
      async play(_wav, _onAmp, onStart) {
        if (scenario.sinkMode === "throw") throw new Error("decode failed");
        if (scenario.sinkMode === "play") onStart?.(500);
      },
      stop: vi.fn(),
    };
    const onPlaybackEnd = vi.fn();
    const pipe = createTtsPipeline({ synth, sink, onPlaybackEnd, maxInflight: 3 });

    for (const sentence of scenario.sentences) pipe.pushSentence(sentence, true);
    pipe.end();
    await tick();
    scenario.results.forEach((outcome, i) => {
      if (outcome === "ok") resolvers[i]!.resolve(bufFor(i));
      else if (outcome === "skip") resolvers[i]!.reject(TTS_SKIP);
      else resolvers[i]!.reject(new Error("synth error"));
    });
    await tick();
    await tick();

    expect(onPlaybackEnd).toHaveBeenCalledExactlyOnceWith(expected);
    errSpy.mockRestore();
  });
});

describe("createTtsPipeline — setCue / onCuePlay", () => {
  it("onCuePlay fires with the cue for each sentence in submission order", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink();
    const cuePlays: Array<import("../../../contract").ExpressArgs | null> = [];
    const pipe = createTtsPipeline({
      synth,
      sink,
      maxInflight: 3,
      onCuePlay: (cue) => cuePlays.push(cue),
    });

    pipe.setCue({ emotion_id: "happy", motion_id: "dance", voice: { tags: ["😆"] } });
    pipe.pushSentence("Hello.", true);
    pipe.setCue({ emotion_id: "curious", voice: { caption: "wondering" } });
    pipe.pushSentence("World.", true);
    await tick();
    expect(resolvers).toHaveLength(2);

    resolvers[0].resolve(bufFor(0));
    resolvers[1].resolve(bufFor(1));
    await tick();
    // index 0 starts playing — onCuePlay fires for happy cue
    expect(cuePlays).toHaveLength(1);
    expect(cuePlays[0]).toMatchObject({
      emotion_id: "happy",
      motion_id: "dance",
      voice: { tags: ["😆"] },
    });
    finish(); // finish index 0
    await tick();
    // index 1 starts playing — onCuePlay fires for curious cue
    expect(cuePlays).toHaveLength(2);
    expect(cuePlays[1]).toMatchObject({
      emotion_id: "curious",
      voice: { caption: "wondering" },
    });
    finish();
    await tick();
  });

  it("onCuePlay fires null for a sentence submitted with no preceding setCue", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink();
    const cuePlays: Array<import("../../../contract").ExpressArgs | null> = [];
    const pipe = createTtsPipeline({
      synth,
      sink,
      onCuePlay: (cue) => cuePlays.push(cue),
    });

    pipe.pushSentence("No cue here.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();
    expect(cuePlays).toHaveLength(1);
    expect(cuePlays[0]).toBeNull();
    finish();
    await tick();
  });

  it("cue is one-shot: a second sentence with no new setCue gets null", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink();
    const cuePlays: Array<import("../../../contract").ExpressArgs | null> = [];
    const pipe = createTtsPipeline({
      synth,
      sink,
      maxInflight: 2,
      onCuePlay: (cue) => cuePlays.push(cue),
    });

    pipe.setCue({ emotion_id: "happy", voice: { tags: ["😊"] } });
    pipe.pushSentence("First.", true);
    pipe.pushSentence("Second.", true);
    await tick();
    expect(resolvers).toHaveLength(2);

    resolvers[0].resolve(bufFor(0));
    resolvers[1].resolve(bufFor(1));
    await tick();
    expect(cuePlays).toHaveLength(1);
    expect(cuePlays[0]).toMatchObject({ emotion_id: "happy" });
    finish();
    await tick();
    expect(cuePlays).toHaveLength(2);
    expect(cuePlays[1]).toBeNull(); // cue NOT reused
    finish();
    await tick();
  });

  it("synth gets the voice only for the cued sentence; the uncued sentence has none", async () => {
    const { synth, synthOpts, resolvers } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink, maxInflight: 2 });

    pipe.setCue({ voice: { tags: ["😆"] } });
    pipe.pushSentence("Cued.", true);
    pipe.pushSentence("Uncued.", true);
    await tick();
    expect(synthOpts[0]?.voice).toEqual({ tags: ["😆"] });
    expect(synthOpts[1]).toBeUndefined();
    resolvers[0].resolve(bufFor(0));
    resolvers[1].resolve(bufFor(1));
  });

  it("carries a pending cue's strength beside its emotion when a later cue adds a motion", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink();
    const cuePlays: Array<ExpressArgs | null> = [];
    const pipe = createTtsPipeline({ synth, sink, onCuePlay: (cue) => cuePlays.push(cue) });

    pipe.setCue({ emotion_id: "happy", strength: "low" });
    pipe.setCue({ motion_id: "wave" });
    pipe.pushSentence("Hello.", true);
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();

    expect(cuePlays).toEqual([{ emotion_id: "happy", strength: "low", motion_id: "wave" }]);
    finish();
    await tick();
  });

  it("drops an earlier strength when a later cue sets a new emotion without one", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink();
    const cuePlays: Array<ExpressArgs | null> = [];
    const pipe = createTtsPipeline({ synth, sink, onCuePlay: (cue) => cuePlays.push(cue) });

    pipe.setCue({ emotion_id: "happy", strength: "low" });
    pipe.setCue({ emotion_id: "sad" });
    pipe.pushSentence("Hello.", true);
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();

    expect(cuePlays).toEqual([{ emotion_id: "sad" }]);
    finish();
    await tick();
  });

  it("failed synth still triggers onCuePlay for its index (failed-skip path)", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink();
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const cuePlays: Array<import("../../../contract").ExpressArgs | null> = [];
    const pipe = createTtsPipeline({
      synth,
      sink,
      maxInflight: 2,
      onCuePlay: (cue) => cuePlays.push(cue),
    });

    pipe.setCue({ emotion_id: "happy", voice: { tags: ["😊"] } });
    pipe.pushSentence("Will fail.", true);
    pipe.pushSentence("Will play.", true);
    await tick();

    resolvers[0].reject(new Error("synth boom"));
    resolvers[1].resolve(bufFor(1));
    await tick();
    // index 0 failed — onCuePlay fires for its cue; pump immediately continues to index 1
    // and fires onCuePlay for index 1 too (both fire before sink.play awaits).
    expect(cuePlays).toHaveLength(2);
    expect(cuePlays[0]).toMatchObject({ emotion_id: "happy" });
    expect(cuePlays[1]).toBeNull();
    finish();
    await tick();
    errSpy.mockRestore();
  });
});

describe("createTtsPipeline — dispose()", () => {
  it("stops the sink, aborts in-flight synths, and makes no further play calls (maxInflight: 3)", async () => {
    const { synth, resolvers, signals } = deferredSynth();
    const { sink, playedOrder, stopMock } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink, maxInflight: 3 });

    pipe.pushSentence("One.", true);
    pipe.pushSentence("Two.", true);
    pipe.end();
    await tick();
    expect(signals[0]).toBeInstanceOf(AbortSignal);

    pipe.dispose();
    expect(stopMock).toHaveBeenCalled();
    expect(signals[0]?.aborted).toBe(true);

    // synth results arriving late after dispose are not played.
    resolvers[0].resolve(bufFor(0));
    resolvers[1].resolve(bufFor(1));
    await tick();
    expect(playedOrder).toEqual([]);
  });
});

/** A gate whose acquire stays pending until grant() resolves the oldest call. */
function stubGate() {
  const waiting: Array<() => void> = [];
  const acquire = vi.fn(
    (signal: AbortSignal) =>
      new Promise<void>((resolve) => {
        if (signal.aborted) {
          resolve();
          return;
        }
        const onAbort = () => {
          const at = waiting.indexOf(grant);
          if (at >= 0) waiting.splice(at, 1);
          resolve();
        };
        const grant = () => {
          signal.removeEventListener("abort", onAbort);
          resolve();
        };
        signal.addEventListener("abort", onAbort, { once: true });
        waiting.push(grant);
      }),
  );
  const release = vi.fn();
  const gate: VoiceGate = { acquire, release };
  return { gate, acquire, release, grant: () => waiting.shift()?.() };
}

describe("createTtsPipeline — one voice gate", () => {
  it("does not play until the gate opens, then plays in order", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, playedOrder, finish } = recordingSink();
    const { gate, grant } = stubGate();
    const pipe = createTtsPipeline({ synth, sink, gate, maxInflight: 2 });

    pipe.pushSentence("One.", true);
    pipe.pushSentence("Two.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    resolvers[1].resolve(bufFor(1));
    await tick();
    expect(playedOrder).toEqual([]);

    grant();
    await tick();
    expect(playedOrder).toEqual([0]);
    finish();
    await tick();
    expect(playedOrder).toEqual([0, 1]);
  });

  it("acquires once per utterance and releases once at its completion boundary", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink();
    const { gate, acquire, release, grant } = stubGate();
    const releasedBeforeEnd: number[] = [];
    const onPlaybackEnd = vi.fn(() => releasedBeforeEnd.push(release.mock.calls.length));
    const pipe = createTtsPipeline({ synth, sink, gate, onPlaybackEnd, maxInflight: 2 });

    pipe.pushSentence("One.", true);
    pipe.pushSentence("Two.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    resolvers[1].resolve(bufFor(1));
    await tick();
    grant();
    await tick();
    finish();
    await tick();
    expect(acquire).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();

    finish();
    await tick();
    expect(acquire).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
    expect(releasedBeforeEnd).toEqual([1]);
  });

  it("holds one acquisition across back-to-back utterances and releases it after the second completion", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink();
    const { gate, acquire, release, grant } = stubGate();
    const events: string[] = [];
    const releasesAtEnd: number[] = [];
    const pipe = createTtsPipeline({
      synth,
      sink,
      gate,
      maxInflight: 2,
      onCuePlay: (cue) => events.push(`cue ${cue?.emotion_id}`),
      onPlaybackEnd: (outcome) => {
        events.push(`end ${outcome?.boundary}`);
        releasesAtEnd.push(release.mock.calls.length);
      },
    });

    pipe.setCue({ emotion_id: "happy" });
    pipe.pushSentence("First.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();
    grant(); // the gate opens for the first utterance
    await tick();

    pipe.setCue({ emotion_id: "angry" });
    pipe.pushSentence("Second.", true);
    pipe.end();
    await tick();
    resolvers[1].resolve(bufFor(1));
    await tick();

    finish(); // the first utterance completes and the second starts on the same hold
    await tick();
    expect(events).toEqual(["cue happy", "end 1", "cue angry"]);
    expect(acquire).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();

    finish();
    await tick();
    expect(events).toEqual(["cue happy", "end 1", "cue angry", "end 2"]);
    expect(acquire).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
    expect(releasesAtEnd).toEqual([0, 1]);
  });

  it("dispose while waiting never plays and calls no release", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, playedOrder } = recordingSink();
    const { gate, acquire, release, grant } = stubGate();
    const pipe = createTtsPipeline({ synth, sink, gate });

    pipe.pushSentence("One.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();
    pipe.dispose();
    expect(acquire.mock.calls[0][0].aborted).toBe(true);

    // The aborted signal settles a real gate's pending acquire without a hold.
    grant();
    await tick();
    expect(playedOrder).toEqual([]);
    expect(release).not.toHaveBeenCalled();
  });

  it("dispose while the lock is held releases it once", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, playedOrder } = recordingSink();
    const { gate, release, grant } = stubGate();
    const pipe = createTtsPipeline({ synth, sink, gate, maxInflight: 2 });

    pipe.pushSentence("One.", true);
    pipe.pushSentence("Two.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    resolvers[1].resolve(bufFor(1));
    await tick();
    grant();
    await tick();
    expect(playedOrder).toEqual([0]);

    pipe.dispose();
    await tick();
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe("createTtsPipeline — a hold at a sentence boundary", () => {
  it("keeps the voice gate while held, and gives it back once the queue idles after the release", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, playedOrder, finish } = recordingSink();
    const { gate, acquire, release, grant } = stubGate();
    const pipe = createTtsPipeline({ synth, sink, gate, maxInflight: 2 });

    pipe.pushSentence("First.", true);
    pipe.pushSentence("Second.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    resolvers[1].resolve(bufFor(1));
    await tick();
    grant();
    await tick();
    expect(playedOrder).toEqual([0]);

    const hold = pipe.hold();
    finish();
    expect(await hold).toBe("held");
    await tick();
    expect(playedOrder).toEqual([0]);
    expect(release).not.toHaveBeenCalled();

    pipe.release();
    await tick();
    expect(playedOrder).toEqual([0, 1]);
    finish();
    await tick();
    expect(acquire).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("never gives the gate back on a boundary reached while held, and returns it at once when nothing is left", async () => {
    const { synth } = deferredSynth();
    const { sink } = recordingSink();
    const { gate, acquire, release, grant } = stubGate();
    const pipe = createTtsPipeline({ synth, sink, gate });

    const hold = pipe.hold();
    await tick();
    expect(acquire).toHaveBeenCalledTimes(1);
    grant();
    expect(await hold).toBe("held");

    pipe.end();
    await tick();
    expect(release).not.toHaveBeenCalled();

    pipe.release();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("gives nothing back for a hold whose gate wait was cancelled", async () => {
    const { synth } = deferredSynth();
    const { sink } = recordingSink();
    const { gate, acquire, release, grant } = stubGate();
    const pipe = createTtsPipeline({ synth, sink, gate });

    const hold = pipe.hold();
    await tick();
    expect(acquire).toHaveBeenCalledTimes(1);

    pipe.release();
    expect(await hold).toBe("cut");
    grant();
    await tick();

    expect(release).not.toHaveBeenCalled();
  });
});

// ── #observability: structured logging via injectable logger seam ──────────────

function makeLogger(): Logger {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

/**
 * Sink that calls onAmplitude with a fixed sequence of values then resolves.
 * Exposes a finish() so tests can resolve the play() promise manually.
 */
function amplitudeSink(amplitudeValues: number[]) {
  let finishCurrent: (() => void) | null = null;
  const playedOrder: number[] = [];
  const sink: AudioSink = {
    play(wav: ArrayBuffer, onAmplitude?: (v: number) => void) {
      playedOrder.push(bufId(wav));
      return new Promise<void>((resolve) => {
        finishCurrent = () => {
          resolve();
        };
        // Emit amplitude values synchronously before the promise resolves.
        for (const v of amplitudeValues) {
          onAmplitude?.(v);
        }
      });
    },
    stop: vi.fn(),
  };
  const finish = () => {
    const f = finishCurrent;
    finishCurrent = null;
    f?.();
  };
  return { sink, playedOrder, finish };
}

describe("createTtsPipeline — observability logging seam", () => {
  it("emits debug('synth', {index, chars}) when a sentence is submitted", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink } = recordingSink();
    const logger = makeLogger();
    const pipe = createTtsPipeline({ synth, sink, logger });

    pipe.pushSentence("Hello world.", true);
    pipe.end();
    await tick();

    expect(logger.debug).toHaveBeenCalledWith(
      "synth",
      expect.objectContaining({ index: 0, chars: expect.any(Number) }),
    );
    resolvers[0].resolve(bufFor(0));
  });

  it("emits debug('synth', {index, ok:true, bytes}) when synth resolves", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink } = recordingSink();
    const logger = makeLogger();
    const pipe = createTtsPipeline({ synth, sink, logger });

    pipe.pushSentence("Sentence one.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();

    expect(logger.debug).toHaveBeenCalledWith(
      "synth",
      expect.objectContaining({ index: 0, ok: true, bytes: expect.any(Number) }),
    );
  });

  it("emits error('synth', {index, error}) when synth rejects", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink } = recordingSink();
    const logger = makeLogger();
    const pipe = createTtsPipeline({ synth, sink, logger });

    pipe.pushSentence("Will fail.", true);
    pipe.end();
    await tick();
    resolvers[0].reject(new Error("network error"));
    await tick();

    expect(logger.error).toHaveBeenCalledWith(
      "synth",
      expect.objectContaining({ index: 0, error: expect.any(String) }),
    );
  });

  it("does NOT emit error('synth') when synth rejects after dispose", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink } = recordingSink();
    const logger = makeLogger();
    const pipe = createTtsPipeline({ synth, sink, logger });

    pipe.pushSentence("Will be disposed.", true);
    pipe.end();
    await tick();
    pipe.dispose();
    resolvers[0].reject(new Error("aborted"));
    await tick();

    expect(logger.error).not.toHaveBeenCalledWith("synth", expect.anything());
  });

  it("emits debug('playback', {index, state:'start'}) before sink.play", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink();
    const logger = makeLogger();
    const pipe = createTtsPipeline({ synth, sink, logger });

    pipe.pushSentence("Play me.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();

    expect(logger.debug).toHaveBeenCalledWith(
      "playback",
      expect.objectContaining({ index: 0, state: "start" }),
    );
    finish();
  });

  it("emits debug('playback', {index, state:'end', peak_mouth}) with max amplitude after play resolves", async () => {
    const { synth, resolvers } = deferredSynth();
    const logger = makeLogger();
    // sink calls onAmplitude with [0.1, 0.5, 0.2]; peak should be 0.5
    const { sink, finish } = amplitudeSink([0.1, 0.5, 0.2]);
    const pipe = createTtsPipeline({ synth, sink, logger });

    pipe.pushSentence("Amplitude test.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();
    finish();
    await tick();

    expect(logger.debug).toHaveBeenCalledWith(
      "playback",
      expect.objectContaining({ index: 0, state: "end", peak_mouth: 0.5 }),
    );
  });

  it("peak_mouth is 0 when no amplitude values are emitted", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink();
    const logger = makeLogger();
    const pipe = createTtsPipeline({ synth, sink, logger });

    pipe.pushSentence("Silent clip.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();
    finish();
    await tick();

    expect(logger.debug).toHaveBeenCalledWith(
      "playback",
      expect.objectContaining({ index: 0, state: "end", peak_mouth: 0 }),
    );
  });

  it("emits info('playback', {state:'complete', segments}) right before onPlaybackEnd fires", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink();
    const logger = makeLogger();
    const onPlaybackEnd = vi.fn();
    const pipe = createTtsPipeline({
      synth,
      sink,
      logger,
      onPlaybackEnd,
      maxInflight: 3,
    });

    pipe.pushSentence("First.", true);
    pipe.pushSentence("Second.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    resolvers[1].resolve(bufFor(1));
    await tick();
    finish();
    await tick();
    finish();
    await tick();

    // complete log must have been emitted before onPlaybackEnd
    expect(logger.info).toHaveBeenCalledWith(
      "playback",
      expect.objectContaining({ state: "complete", segments: expect.any(Number) }),
    );
    expect(onPlaybackEnd).toHaveBeenCalledTimes(1);
    // Order: info("playback", complete) fires strictly before onPlaybackEnd
    const infoOrder = (logger.info as ReturnType<typeof vi.fn>).mock.invocationCallOrder;
    const endOrder = (onPlaybackEnd as ReturnType<typeof vi.fn>).mock.invocationCallOrder;
    expect(infoOrder[infoOrder.length - 1]).toBeLessThan(endOrder[0]);
  });
});

// ── #tts-skip: when synth rejects with the TTS_SKIP sentinel, it's a clean skip with no error log ──

describe("createTtsPipeline — TTS_SKIP sentinel (silent skip)", () => {
  it("a synth that rejects with TTS_SKIP fires onCuePlay, fires onPlaybackEnd, does NOT call logger.error", async () => {
    // skip synth: always rejects with TTS_SKIP.
    const skipSynth = (_input: string, _signal?: AbortSignal): Promise<ArrayBuffer> =>
      Promise.reject(TTS_SKIP);

    const { sink } = recordingSink();
    const logger = makeLogger();
    const onPlaybackEnd = vi.fn();
    const cuePlays: Array<import("../../../contract").ExpressArgs | null> = [];

    const pipe = createTtsPipeline({
      synth: skipSynth,
      sink,
      logger,
      onPlaybackEnd,
      onCuePlay: (cue) => cuePlays.push(cue),
    });

    pipe.setCue({ emotion_id: "happy", voice: { tags: ["😊"] } });
    pipe.pushSentence("Skip me.", true);
    pipe.end();
    await tick();

    // the cue still fires (the skip path must run onCuePlay).
    expect(cuePlays).toHaveLength(1);
    expect(cuePlays[0]).toMatchObject({ emotion_id: "happy" });

    // the completion signal fires too.
    expect(onPlaybackEnd).toHaveBeenCalledTimes(1);

    // no error log — TTS_SKIP is a silent skip.
    expect(logger.error).not.toHaveBeenCalledWith("synth", expect.anything());
  });

  it("skip does NOT call logger.error even when pipeline has a mix of skip + real synth (maxInflight:2)", async () => {
    let callCount = 0;
    const mixedSynth = (_input: string, _signal?: AbortSignal): Promise<ArrayBuffer> => {
      callCount++;
      // first call skips, second is real.
      if (callCount === 1) return Promise.reject(TTS_SKIP);
      return Promise.resolve(bufFor(1));
    };

    const { sink, playedOrder, finish } = recordingSink();
    const logger = makeLogger();
    const onPlaybackEnd = vi.fn();

    const pipe = createTtsPipeline({
      synth: mixedSynth,
      sink,
      logger,
      onPlaybackEnd,
      maxInflight: 2,
    });

    pipe.pushSentence("Skip.", true);
    pipe.pushSentence("Play.", true);
    pipe.end();
    await tick();

    // index 0 (skip) doesn't play → only index 1 plays.
    expect(playedOrder).toEqual([1]);
    finish();
    await tick();

    expect(onPlaybackEnd).toHaveBeenCalledTimes(1);
    expect(logger.error).not.toHaveBeenCalledWith("synth", expect.anything());
  });
});

describe("createTtsPipeline — hasOutstandingWork (audio still owed)", () => {
  it("stays true from end() until the last chunk finishes, including before the first audio frame", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, playedOrder, finish } = recordingSink();
    const onPlaybackEnd = vi.fn();
    const pipe = createTtsPipeline({ synth, sink, onPlaybackEnd });

    expect(pipe.hasOutstandingWork()).toBe(false);

    pipe.pushSentence("Hello.", true);
    pipe.end();
    await tick();
    // Stream done, synth in flight — no audio frame has fired yet.
    expect(pipe.hasOutstandingWork()).toBe(true);

    resolvers[0].resolve(bufFor(0));
    await tick();
    expect(playedOrder).toEqual([0]);
    expect(pipe.hasOutstandingWork()).toBe(true);

    finish();
    await tick();
    expect(onPlaybackEnd).toHaveBeenCalledTimes(1);
    expect(pipe.hasOutstandingWork()).toBe(false);
  });

  it("is false for a turn that submits no sentence", () => {
    const { synth } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink });

    pipe.end();
    expect(pipe.hasOutstandingWork()).toBe(false);
  });

  it("is false after dispose() drops the queue", async () => {
    const { synth } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink });

    pipe.pushSentence("Hello.", true);
    pipe.end();
    await tick();
    expect(pipe.hasOutstandingWork()).toBe(true);

    pipe.dispose();
    expect(pipe.hasOutstandingWork()).toBe(false);
  });
});

// ── spokenSplit: which sentences reached the speakers and which never did ──────

describe("createTtsPipeline — spokenSplit", () => {
  it("a sentence whose playback started is spoken, one still queued is unspoken", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink });

    pipe.pushSentence("First.", true);
    pipe.pushSentence("Second.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();

    expect(pipe.spokenSplit()).toEqual({ spoken: "First.", unspoken: "Second." });
  });

  it("a sentence whose synth failed under what playback reached is in neither half", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink, maxInflight: 2, logger: makeLogger() });

    pipe.pushSentence("Will fail.", true);
    pipe.pushSentence("Will play.", true);
    pipe.end();
    await tick();
    resolvers[0].reject(new Error("synth down"));
    resolvers[1].resolve(bufFor(1));
    await tick();

    expect(pipe.spokenSplit()).toEqual({ spoken: "Will play.", unspoken: "" });
  });

  it("a sentence whose synth failed over what playback reached is still owed", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink, maxInflight: 2, logger: makeLogger() });

    pipe.pushSentence("Will play.", true);
    pipe.pushSentence("Will fail.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    resolvers[1].reject(new Error("synth down"));
    await tick();

    expect(pipe.spokenSplit()).toEqual({ spoken: "Will play.", unspoken: "Will fail." });
  });

  it("a mid-reply synth failure the listener heard past is in neither half", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink, maxInflight: 4, logger: makeLogger() });

    pipe.pushSentence("One.", true);
    pipe.pushSentence("Two.", true);
    pipe.pushSentence("Three.", true);
    pipe.pushSentence("Four.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    resolvers[1].reject(new Error("synth down"));
    resolvers[2].resolve(bufFor(2));
    resolvers[3].resolve(bufFor(3));
    await tick();
    // "One." plays, the failed "Two." is skipped, "Three." plays, and the listener cuts in on "Four.".
    finish();
    await tick();
    finish();
    await tick();

    expect(pipe.spokenSplit()).toEqual({ spoken: "One. Three. Four.", unspoken: "" });
  });

  it("a submitted sentence that never played is unspoken", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink });

    pipe.pushSentence("Complete.", true);
    pipe.pushSentence("Trailing remainder", true);
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();

    expect(pipe.spokenSplit()).toEqual({ spoken: "Complete.", unspoken: "Trailing remainder" });
  });

  it("unspoken sentences join with one space", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink });

    pipe.pushSentence("One.", true);
    pipe.pushSentence("Two.", true);
    pipe.pushSentence("Three.", true);
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();

    expect(pipe.spokenSplit()).toEqual({ spoken: "One.", unspoken: "Two. Three." });
  });

  it("an untracked tail is reported nowhere", () => {
    const { synth } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink });

    pipe.pushSentence("잠깐만", false);

    expect(pipe.spokenSplit()).toEqual({ spoken: "", unspoken: "" });
  });

  it("an untracked sentence is in neither half", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink });

    pipe.pushSentence("Filler sentence.", false);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();

    expect(pipe.spokenSplit()).toEqual({ spoken: "", unspoken: "" });
  });

  it("entries below a fired completion boundary are in neither half", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink, finish } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink });

    pipe.pushSentence("Done.", true);
    pipe.end();
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();
    finish();
    await tick();

    expect(pipe.spokenSplit()).toEqual({ spoken: "", unspoken: "" });

    pipe.pushSentence("Next one.", true);
    expect(pipe.spokenSplit()).toEqual({ spoken: "", unspoken: "Next one." });
  });

  it("after dispose it reports two empty strings", async () => {
    const { synth, resolvers } = deferredSynth();
    const { sink } = recordingSink();
    const pipe = createTtsPipeline({ synth, sink });

    pipe.pushSentence("Heard this.", true);
    pipe.pushSentence("Not this.", true);
    await tick();
    resolvers[0].resolve(bufFor(0));
    await tick();
    pipe.dispose();

    expect(pipe.spokenSplit()).toEqual({ spoken: "", unspoken: "" });
  });
});

// The Irodori wire format is fixed: every cue combination must serialize byte-for-byte as below.
describe("createTtsPipeline — Irodori request bodies", () => {
  it("serializes each voice combination unchanged", async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init: RequestInit) =>
        ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(1) }) as Response,
    );
    const provider = createTtsProvider({
      getEndpoints: () => ({
        chat_base_url: "",
        stt_base_url: "",
        tts_base_url: "http://tts.test",
        tts_model: "irodori-tts",
      }),
      getActiveSpeaker: () => ({ id: "ナツメ" }),
      getServerVoiceSchema: () => undefined,
      selectFetch: async () => fetchMock as unknown as typeof fetch,
    });
    const sink: AudioSink = { play: async () => {}, stop: vi.fn() };
    const pipe = createTtsPipeline({ synth: provider.synth, sink, maxInflight: 4 });

    pipe.setCue(null);
    pipe.pushSentence("おはよう。", true);
    pipe.end();
    pipe.setCue({ voice: { tags: "cheerful, playful" } });
    pipe.pushSentence("やったー！", true);
    pipe.end();
    pipe.setCue({ voice: { style_caption: "囁くような小さな声で。" } });
    pipe.pushSentence("おやすみ。", true);
    pipe.end();
    pipe.setCue({
      voice: {
        tags: "calm, gentle",
        scope: "whisper",
        style_caption: "落ち着いた低めの声で、丁寧に。",
      },
    });
    pipe.pushSentence("ここにいるよ。", true);
    pipe.end();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));

    expect(fetchMock.mock.calls.map(([, init]) => init.body)).toEqual([
      '{"input":"おはよう。","response_format":"wav","model":"irodori-tts","voice":"ナツメ","speed":1,"irodori":{"num_steps":40}}',
      '{"input":"[cheerful, playful]やったー！","response_format":"wav","model":"irodori-tts","voice":"ナツメ","speed":1,"irodori":{"num_steps":40}}',
      '{"input":"おやすみ。","response_format":"wav","model":"irodori-tts","voice":"ナツメ","speed":1,"irodori":{"num_steps":40,"style_caption":"囁くような小さな声で。"}}',
      '{"input":"<whisper>[calm, gentle]ここにいるよ。</whisper>","response_format":"wav","model":"irodori-tts","voice":"ナツメ","speed":1,"irodori":{"num_steps":40,"style_caption":"落ち着いた低めの声で、丁寧に。"}}',
    ]);
  });
});

describe("createTtsPipeline — cancelSentences", () => {
  function cancelHarness(opts: { maxInflight?: number; gate?: boolean } = {}) {
    const base = deferredSynth();
    const events: string[] = [];
    const gate = opts.gate === true ? stubGate() : undefined;
    const synth = (
      input: string,
      signal?: AbortSignal,
      synthOpts?: Parameters<typeof base.synth>[2],
    ) => {
      events.push(`synth:${input}`);
      return base.synth(input, signal, synthOpts);
    };
    let finishCurrent: (() => void) | null = null;
    const sink: AudioSink = {
      play(_wav, _onAmplitude, onStart) {
        onStart?.(1000);
        return new Promise<void>((resolve) => {
          finishCurrent = resolve;
        });
      },
      stop: () => {
        events.push("stop");
        const finish = finishCurrent;
        finishCurrent = null;
        finish?.();
      },
    };
    const pipe = createTtsPipeline({
      synth,
      sink,
      maxInflight: opts.maxInflight,
      gate: gate?.gate,
      onSentencePlayback: (event) => events.push(`${event.type}:${event.sentence}`),
      onPlaybackEnd: (outcome) =>
        events.push(`boundary:${outcome?.boundary}:${outcome?.played}:${outcome?.failed}`),
    });
    return {
      pipe,
      base,
      events,
      gate,
      finish: () => {
        const finish = finishCurrent;
        finishCurrent = null;
        finish?.();
      },
    };
  }

  it.each<{
    name: string;
    maxInflight: number;
    gate?: true;
    expected: string[];
    run: (h: ReturnType<typeof cancelHarness>) => Promise<void>;
  }>([
    {
      name: "waiting",
      maxInflight: 1,
      expected: [
        "synth:Earlier.",
        "synth:Next.",
        "start:0",
        "end:0",
        "boundary:1:true:false",
        "skip:1",
        "boundary:2:false:false",
        "start:2",
        "end:2",
        "boundary:3:true:false",
      ],
      run: async (h) => {
        h.pipe.pushSentence("Earlier.", true);
        h.pipe.end();
        h.pipe.pushSentence("Skip.", true);
        h.pipe.end();
        h.pipe.pushSentence("Next.", true);
        h.pipe.end();
        await tick();

        h.pipe.cancelSentences([1]);
        await tick();
        expect(h.base.inputs).toEqual(["Earlier."]);

        h.base.resolvers[0].resolve(bufFor(0));
        await tick();
        h.finish();
        await tick();
        h.base.resolvers[1].resolve(bufFor(2));
        await tick();
        h.finish();
        await tick();
      },
    },
    {
      name: "synth in flight, so the next line's synth starts at once",
      maxInflight: 1,
      expected: [
        "synth:Skip.",
        "synth:Next.",
        "skip:0",
        "boundary:1:false:false",
        "start:1",
        "end:1",
        "boundary:2:true:false",
      ],
      run: async (h) => {
        h.pipe.pushSentence("Skip.", true);
        h.pipe.end();
        h.pipe.pushSentence("Next.", true);
        h.pipe.end();
        await tick();

        h.pipe.cancelSentences([0]);
        await tick();
        expect(h.base.inputs).toEqual(["Skip.", "Next."]);
        expect(h.base.signals[0]?.aborted).toBe(true);

        h.base.resolvers[0].resolve(bufFor(0));
        await tick();
        h.base.resolvers[1].resolve(bufFor(1));
        await tick();
        h.finish();
        await tick();
      },
    },
    {
      name: "a clip already made",
      maxInflight: 2,
      expected: [
        "synth:Earlier.",
        "synth:Skip.",
        "synth:Next.",
        "start:0",
        "end:0",
        "boundary:1:true:false",
        "skip:1",
        "boundary:2:false:false",
        "start:2",
        "end:2",
        "boundary:3:true:false",
      ],
      run: async (h) => {
        h.pipe.pushSentence("Earlier.", true);
        h.pipe.end();
        h.pipe.pushSentence("Skip.", true);
        h.pipe.end();
        h.pipe.pushSentence("Next.", true);
        h.pipe.end();
        await tick();

        h.base.resolvers[0].resolve(bufFor(0));
        await tick();
        h.base.resolvers[1].resolve(bufFor(1));
        h.base.resolvers[2].resolve(bufFor(2));
        await tick();

        h.pipe.cancelSentences([1]);
        await tick();
        h.finish();
        await tick();
        h.finish();
        await tick();
      },
    },
    {
      name: "the one playing",
      maxInflight: 2,
      expected: [
        "synth:Skip.",
        "synth:Next.",
        "start:0",
        "stop",
        "end:0",
        "boundary:1:true:false",
        "start:1",
        "end:1",
        "boundary:2:true:false",
      ],
      run: async (h) => {
        h.pipe.pushSentence("Skip.", true);
        h.pipe.end();
        h.pipe.pushSentence("Next.", true);
        h.pipe.end();
        await tick();

        h.base.resolvers[0].resolve(bufFor(0));
        await tick();
        h.base.resolvers[1].resolve(bufFor(1));
        await tick();

        h.pipe.cancelSentences([0]);
        await tick();
        h.finish();
        await tick();
      },
    },
    {
      name: "waiting for the voice gate",
      maxInflight: 2,
      gate: true,
      expected: [
        "synth:Skip.",
        "synth:Next.",
        "skip:0",
        "boundary:1:false:false",
        "start:1",
        "end:1",
        "boundary:2:true:false",
      ],
      run: async (h) => {
        h.pipe.pushSentence("Skip.", true);
        h.pipe.end();
        h.pipe.pushSentence("Next.", true);
        h.pipe.end();
        await tick();
        h.base.resolvers[0].resolve(bufFor(0));
        h.base.resolvers[1].resolve(bufFor(1));
        await tick();

        h.pipe.cancelSentences([0]);
        await tick();
        expect(h.events).toEqual([
          "synth:Skip.",
          "synth:Next.",
          "skip:0",
          "boundary:1:false:false",
        ]);
        expect(h.gate!.acquire).toHaveBeenCalledTimes(2);

        h.gate!.grant();
        await tick();
        h.finish();
        await tick();
      },
    },
  ])("cancels a sentence $name, and the next line is said whole", async ({
    expected,
    maxInflight,
    gate,
    run,
  }) => {
    const h = cancelHarness({ maxInflight, gate });
    await run(h);
    expect(h.events).toEqual(expected);
  });
});
