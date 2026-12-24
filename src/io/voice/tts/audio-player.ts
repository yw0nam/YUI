/** Web Audio sink that plays a wav clip and calls back with mouth-open (0..1) amplitude. */

const audioGlobal = globalThis as unknown as {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
};

export interface AudioSink {
  /**
   * onAmplitude receives the normalized mouth-open value (0..1) every frame; onStart fires once
   * playback starts, with the clip's decoded length. A sink with no audio device never calls it,
   * nor does a clip stopped before it starts.
   */
  play(
    wav: ArrayBuffer,
    onAmplitude?: (mouthOpen: number) => void,
    onStart?: (durationMs: number) => void,
  ): Promise<void>;
  stop(): void;
}

interface AmplitudeEnvelopeOptions {
  /** Gain multiplied into raw RMS so even quiet audio opens the mouth. */
  gain?: number;
}

/** Pure stage that scales and clamps raw per-frame RMS (≈0..1) into a 0..1 mouth-open value. */
interface AmplitudeEnvelope {
  /** Feeds in one frame's RMS and returns the mouth-open value (0..1). */
  push(rms: number): number;
}

/**
 * Amplitude → mouth-open envelope: raw RMS times gain, clamped to 0..1. The renderer's
 * lip-sync is the one ease on this signal, so the value is the same at any frame rate.
 */
export function createAmplitudeEnvelope(options: AmplitudeEnvelopeOptions = {}): AmplitudeEnvelope {
  const gain = options.gain ?? 2.0;
  return {
    push(rms) {
      const raw = Number.isFinite(rms) ? rms : 0;
      return Math.min(1, Math.max(0, raw * gain));
    },
  };
}

function hasAudioContext(): boolean {
  return (
    typeof globalThis !== "undefined" &&
    (typeof audioGlobal.AudioContext !== "undefined" ||
      typeof audioGlobal.webkitAudioContext !== "undefined")
  );
}

export function createWebAudioSink(opts?: { getGain?: () => number }): AudioSink {
  if (!hasAudioContext()) {
    return { async play() {}, stop() {} };
  }

  const Ctor: typeof AudioContext = (audioGlobal.AudioContext ?? audioGlobal.webkitAudioContext)!;
  let ctx: AudioContext | null = null;
  let current: AudioBufferSourceNode | null = null;
  let currentAnalyser: AnalyserNode | null = null;
  let rafId: number | null = null;
  // Raised by stop(), so a clip still decoding knows it was cut.
  let stops = 0;

  function ensureCtx(): AudioContext {
    if (!ctx) ctx = new Ctor();
    return ctx;
  }

  function cancelRaf(): void {
    if (rafId != null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  return {
    async play(wav, onAmplitude, onStart) {
      const audioCtx = ensureCtx();
      const issuedAt = stops;
      // decodeAudioData detaches the ArrayBuffer, so pass a copy.
      const buffer = await audioCtx.decodeAudioData(wav.slice(0));
      if (issuedAt !== stops) return;

      return new Promise<void>((resolve) => {
        const source = audioCtx.createBufferSource();
        source.buffer = buffer;

        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        const data = new Uint8Array(analyser.fftSize);

        source.connect(analyser);
        analyser.connect(audioCtx.destination);

        current = source;
        currentAnalyser = analyser;

        const envelope = createAmplitudeEnvelope({ gain: opts?.getGain?.() });

        const sample = () => {
          if (current !== source) return;
          analyser.getByteTimeDomainData(data);
          if (onAmplitude) {
            let sum = 0;
            for (let i = 0; i < data.length; i++) {
              const v = (data[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / data.length);
            onAmplitude(envelope.push(rms));
          }
          rafId = requestAnimationFrame(sample);
        };

        source.onended = () => {
          source.disconnect();
          analyser.disconnect();
          if (current === source) {
            current = null;
            currentAnalyser = null;
            cancelRaf();
          }
          resolve();
        };

        source.start();
        onStart?.(buffer.duration * 1000);
        rafId = requestAnimationFrame(sample);
      });
    },

    stop() {
      stops++;
      cancelRaf();
      if (current) {
        const s = current;
        const a = currentAnalyser;
        current = null;
        currentAnalyser = null;
        try {
          s.stop();
        } catch {
          /* already stopped */
        }
        s.disconnect();
        a?.disconnect();
      }
    },
  };
}
