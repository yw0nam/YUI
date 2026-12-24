/**
 * audio-player.test.ts — amplitude → mouth-open envelope.
 *
 * Two things are pinned here:
 *
 * 1. createAmplitudeEnvelope — the pure scale/clamp stage that turns a raw
 *    per-frame RMS (≈0..1, but quiet speech sits well below 1) into a 0..1
 *    mouth-open value. This is what feeds the renderer's setMouthOpen; it must
 *    clamp, scale quiet audio up sensibly, and give the same value at any frame rate.
 *
 * 2. createWebAudioSink().play(wav, onAmplitude) — the amplitude callback fires
 *    with finite 0..1 values DURING playback, and the sink stops cleanly. Driven
 *    with a fake AudioContext/AnalyserNode (no real audio device).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAmplitudeEnvelope, createWebAudioSink } from "./audio-player";

// ─────────────────────────────────────────────────────────────────────────────
// 1. Pure envelope: raw RMS → 0..1 mouth value
// ─────────────────────────────────────────────────────────────────────────────

describe("createAmplitudeEnvelope — normalize + clamp", () => {
  it("silence (rms 0) yields 0", () => {
    const env = createAmplitudeEnvelope();
    expect(env.push(0)).toBe(0);
  });

  it("output is always within [0,1] even for an over-driven rms", () => {
    const env = createAmplitudeEnvelope();
    for (const rms of [0, 0.01, 0.2, 0.5, 1, 2, 50]) {
      const v = env.push(rms);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      expect(Number.isFinite(v)).toBe(true);
    }
  });

  it("loud audio maps near the top of the range", () => {
    const env = createAmplitudeEnvelope();
    let v = 0;
    for (let i = 0; i < 40; i++) v = env.push(1);
    expect(v).toBeGreaterThan(0.8);
  });

  it("is monotonic in the raw rms (louder in → not quieter out)", () => {
    const env = createAmplitudeEnvelope();
    // Each level is held until the eased value settles on its mapped target, so the
    // comparison is between mappings rather than between points on one rising ramp.
    const settled = (rms: number): number => {
      let v = 0;
      for (let i = 0; i < 40; i++) v = env.push(rms);
      return v;
    };
    const quiet = settled(0.1);
    const mid = settled(0.3);
    const loud = settled(0.6);
    expect(mid).toBeGreaterThanOrEqual(quiet);
    expect(loud).toBeGreaterThanOrEqual(mid);
  });

  it("default gain opens the mouth ~2x raw RMS (clamped)", () => {
    const env = createAmplitudeEnvelope();
    let v = 0;
    for (let i = 0; i < 40; i++) v = env.push(0.25);
    expect(v).toBeCloseTo(0.5, 5); // 0.25 * 2.0
  });
});

describe("createAmplitudeEnvelope — frame rate", () => {
  it("gives the same value after 100 ms of steady input at 60 Hz and at 120 Hz", () => {
    const at60 = createAmplitudeEnvelope();
    const at120 = createAmplitudeEnvelope();
    let v60 = 0;
    let v120 = 0;
    for (let i = 0; i < 6; i++) v60 = at60.push(0.3);
    for (let i = 0; i < 12; i++) v120 = at120.push(0.3);
    expect(v60).toBeCloseTo(0.6, 9);
    expect(v120).toBeCloseTo(0.6, 9);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Sink: amplitude callback fires during playback (fake Web Audio)
// ─────────────────────────────────────────────────────────────────────────────

/** Minimal AnalyserNode fake: getByteTimeDomainData fills a loud-ish waveform. */
class FakeAnalyser {
  fftSize = 256;
  connect = vi.fn();
  disconnect = vi.fn();
  getByteTimeDomainData(arr: Uint8Array): void {
    // a ±64 square around the 128 midpoint → non-zero RMS
    for (let i = 0; i < arr.length; i++) arr[i] = i % 2 === 0 ? 192 : 64;
  }
}

class FakeBufferSource {
  buffer: unknown = null;
  onended: (() => void) | null = null;
  connect = vi.fn();
  disconnect = vi.fn();
  start = vi.fn(() => {
    // emulate a clip that ends on the next macrotask
    setTimeout(() => this.onended?.(), 0);
  });
  stop = vi.fn(() => {
    this.onended?.();
  });
}

class FakeAudioContext {
  destination = {};
  createBufferSource() {
    return new FakeBufferSource();
  }
  createAnalyser() {
    return new FakeAnalyser();
  }
  async decodeAudioData(_buf: ArrayBuffer) {
    return { duration: 0.1 } as unknown;
  }
}

describe("createWebAudioSink — amplitude callback during playback", () => {
  let rafCbs: FrameRequestCallback[];

  beforeEach(() => {
    rafCbs = [];
    (globalThis as any).AudioContext = FakeAudioContext;
    // deterministic rAF: queue callbacks, drive them manually via flushFrames()
    (globalThis as any).requestAnimationFrame = (cb: FrameRequestCallback) => {
      rafCbs.push(cb);
      return rafCbs.length;
    };
    (globalThis as any).cancelAnimationFrame = vi.fn();
  });

  afterEach(() => {
    delete (globalThis as any).AudioContext;
    delete (globalThis as any).requestAnimationFrame;
    delete (globalThis as any).cancelAnimationFrame;
  });

  /** Run all currently-queued rAF callbacks once (one synthetic frame). */
  function flushFrames(n: number): void {
    for (let f = 0; f < n; f++) {
      const batch = rafCbs;
      rafCbs = [];
      for (const cb of batch) cb(performance.now?.() ?? 0);
    }
  }

  it("invokes onAmplitude with finite 0..1 values while a clip plays", async () => {
    const sink = createWebAudioSink();
    const samples: number[] = [];
    const wav = new Uint8Array([1, 2, 3, 4]).buffer;

    const playing = sink.play(wav, (v) => samples.push(v));

    // let decodeAudioData resolve + the first frames run
    await Promise.resolve();
    await Promise.resolve();
    flushFrames(5);

    await playing; // clip ends (onended via start's setTimeout) — but we already sampled

    expect(samples.length).toBeGreaterThan(0);
    for (const v of samples) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    // a loud waveform should drive the mouth open at least once
    expect(Math.max(...samples)).toBeGreaterThan(0);
  });

  it("stop() halts playback without throwing", async () => {
    const sources: FakeBufferSource[] = [];
    class TrackingAudioContext extends FakeAudioContext {
      createBufferSource() {
        const s = super.createBufferSource() as FakeBufferSource;
        sources.push(s);
        return s;
      }
    }
    (globalThis as any).AudioContext = TrackingAudioContext;
    const sink = createWebAudioSink();
    const wav = new Uint8Array([1, 2, 3, 4]).buffer;
    const playing = sink.play(wav);
    await Promise.resolve();
    await Promise.resolve();
    expect(() => sink.stop()).not.toThrow();
    await playing;
    expect(sources).toHaveLength(1);
    expect(sources[0].stop).toHaveBeenCalledOnce();
  });

  it("returns a no-throw no-op sink when AudioContext is unavailable", async () => {
    delete (globalThis as any).AudioContext;
    const sink = createWebAudioSink();
    await expect(sink.play(new Uint8Array([0]).buffer)).resolves.toBeUndefined();
    expect(() => sink.stop()).not.toThrow();
  });

  it("passes onStart the clip's decoded duration in milliseconds", async () => {
    const onStart = vi.fn();
    const sink = createWebAudioSink();
    await sink.play(new Uint8Array([1, 2, 3, 4]).buffer, undefined, onStart);

    expect(onStart).toHaveBeenCalledExactlyOnceWith(100);
  });

  it("invokes onStart only when playback actually starts on the sink", async () => {
    const onStart = vi.fn();
    const sink = createWebAudioSink();
    await sink.play(new Uint8Array([1, 2, 3, 4]).buffer, undefined, onStart);
    expect(onStart).toHaveBeenCalledTimes(1);

    // Decode failure rejects before source.start() — onStart must not fire.
    const failStart = vi.fn();
    class BadDecodeContext extends FakeAudioContext {
      async decodeAudioData(): Promise<never> {
        throw new Error("corrupt wav");
      }
    }
    (globalThis as any).AudioContext = BadDecodeContext;
    const badSink = createWebAudioSink();
    await expect(badSink.play(new Uint8Array([0]).buffer, undefined, failStart)).rejects.toThrow(
      "corrupt wav",
    );
    expect(failStart).not.toHaveBeenCalled();

    // Unavailable AudioContext is a no-op — onStart must not fire.
    const noopStart = vi.fn();
    delete (globalThis as any).AudioContext;
    const noopSink = createWebAudioSink();
    await noopSink.play(new Uint8Array([0]).buffer, undefined, noopStart);
    expect(noopStart).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Sink: optional getGain callback wires per-play gain into the envelope
// ─────────────────────────────────────────────────────────────────────────────
//
// createWebAudioSink accepts an optional opts.getGain getter:
//   createWebAudioSink(opts?: { getGain?: () => number }): AudioSink
// The getter is called at each play() and its return value is used as the
// gain passed to createAmplitudeEnvelope. Absent opts/getGain → default 2.0.

describe("createWebAudioSink — getGain option", () => {
  let rafCbs: FrameRequestCallback[];

  beforeEach(() => {
    rafCbs = [];
    (globalThis as any).AudioContext = FakeAudioContext;
    (globalThis as any).requestAnimationFrame = (cb: FrameRequestCallback) => {
      rafCbs.push(cb);
      return rafCbs.length;
    };
    (globalThis as any).cancelAnimationFrame = vi.fn();
  });

  afterEach(() => {
    delete (globalThis as any).AudioContext;
    delete (globalThis as any).requestAnimationFrame;
    delete (globalThis as any).cancelAnimationFrame;
  });

  function flushFrames(n: number): void {
    for (let f = 0; f < n; f++) {
      const batch = rafCbs;
      rafCbs = [];
      for (const cb of batch) cb(performance.now?.() ?? 0);
    }
  }

  it("getGain is invoked during play()", async () => {
    const getGain = vi.fn(() => 2);
    const sink = createWebAudioSink({ getGain });
    const wav = new Uint8Array([1, 2, 3, 4]).buffer;

    const playing = sink.play(wav);
    await Promise.resolve();
    await Promise.resolve();
    flushFrames(3);
    await playing;

    expect(getGain).toHaveBeenCalled();
  });

  it("higher gain produces larger amplitude samples than lower gain", async () => {
    const wav = new Uint8Array([1, 2, 3, 4]).buffer;

    // ── sink with gain 1 ──
    const samplesGain1: number[] = [];
    const sink1 = createWebAudioSink({ getGain: () => 1 });
    const playing1 = sink1.play(wav, (v) => samplesGain1.push(v));
    await Promise.resolve();
    await Promise.resolve();
    flushFrames(10);
    await playing1;

    // ── sink with gain 4 ──
    const samplesGain4: number[] = [];
    const sink2 = createWebAudioSink({ getGain: () => 4 });
    const playing2 = sink2.play(wav, (v) => samplesGain4.push(v));
    await Promise.resolve();
    await Promise.resolve();
    flushFrames(10);
    await playing2;

    const max1 = Math.max(...samplesGain1);
    const max4 = Math.max(...samplesGain4);

    // both must be finite and in range
    expect(Number.isFinite(max1)).toBe(true);
    expect(Number.isFinite(max4)).toBe(true);
    expect(max1).toBeGreaterThanOrEqual(0);
    expect(max1).toBeLessThanOrEqual(1);
    expect(max4).toBeGreaterThanOrEqual(0);
    expect(max4).toBeLessThanOrEqual(1);

    // higher gain → larger mouth opening
    expect(max4).toBeGreaterThan(max1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Sink: source + analyser nodes are disconnected after playback (no leak)
// ─────────────────────────────────────────────────────────────────────────────
//
// Each play() builds a fresh source → analyser → destination graph. Once the
// clip is done (either it ends naturally or stop() cuts it short), both nodes
// must be disconnected so the finished source and its decoded buffer aren't
// kept alive by a still-connected analyser.

describe("createWebAudioSink — node cleanup", () => {
  let rafCbs: FrameRequestCallback[];
  let sources: FakeBufferSource[];
  let analysers: FakeAnalyser[];

  class TrackingAudioContext extends FakeAudioContext {
    createBufferSource() {
      const s = super.createBufferSource() as FakeBufferSource;
      sources.push(s);
      return s;
    }
    createAnalyser() {
      const a = super.createAnalyser() as FakeAnalyser;
      analysers.push(a);
      return a;
    }
  }

  beforeEach(() => {
    rafCbs = [];
    sources = [];
    analysers = [];
    (globalThis as any).AudioContext = TrackingAudioContext;
    (globalThis as any).requestAnimationFrame = (cb: FrameRequestCallback) => {
      rafCbs.push(cb);
      return rafCbs.length;
    };
    (globalThis as any).cancelAnimationFrame = vi.fn();
  });

  afterEach(() => {
    delete (globalThis as any).AudioContext;
    delete (globalThis as any).requestAnimationFrame;
    delete (globalThis as any).cancelAnimationFrame;
  });

  it("disconnects source and analyser when playback ends naturally", async () => {
    const sink = createWebAudioSink();
    const wav = new Uint8Array([1, 2, 3, 4]).buffer;

    const playing = sink.play(wav);
    await Promise.resolve();
    await Promise.resolve();
    await playing; // onended fires via the fake's start()-scheduled setTimeout

    expect(sources[0].disconnect).toHaveBeenCalled();
    expect(analysers[0].disconnect).toHaveBeenCalled();
  });

  it("a clip stopped while it decodes never starts, and the next clip plays", async () => {
    const decodes: (() => void)[] = [];
    (globalThis as any).AudioContext = class extends TrackingAudioContext {
      decodeAudioData() {
        return new Promise<unknown>((resolve) => {
          decodes.push(() => resolve({ duration: 0.1 }));
        });
      }
    };
    const sink = createWebAudioSink();
    const wav = new Uint8Array([1, 2, 3, 4]).buffer;
    const started: string[] = [];

    const cut = sink.play(wav, undefined, () => started.push("cut"));
    sink.stop();
    const next = sink.play(wav, undefined, () => started.push("next"));
    decodes[1]();
    decodes[0]();
    await Promise.all([cut, next]);

    expect(started).toEqual(["next"]);
    expect(sources.length).toBe(1);
  });

  it("disconnects source and analyser when stop() cuts playback short", async () => {
    const sink = createWebAudioSink();
    const wav = new Uint8Array([1, 2, 3, 4]).buffer;

    const playing = sink.play(wav);
    await Promise.resolve();
    await Promise.resolve();
    sink.stop();
    await playing;

    expect(sources[0].disconnect).toHaveBeenCalled();
    expect(analysers[0].disconnect).toHaveBeenCalled();
  });
});
